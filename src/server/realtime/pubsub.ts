import Redis from "ioredis";
import type { MatchEvent } from "@/lib/realtime/protocol";
import type { MatchHub } from "./hub";

/**
 * Cross-instance Pub/Sub contract (G1).
 * PostgreSQL remains the single source of truth; Redis is strictly for
 * low-latency distribution between serverless instances and lease coordination.
 */
export interface MatchEventBus {
  readonly kind: "redis" | "local" | "custom";
  publish(event: MatchEvent): Promise<void>;
  subscribe(matchId: string, onEvent: (event: MatchEvent) => void): Promise<() => Promise<void>>;
  tryAcquireLease(key: string, holderId: string, ttlMs: number): Promise<boolean>;
  close(): Promise<void>;
}

const channelFor = (matchId: string) => `krikbuzz:match:${matchId}`;

/**
 * Local fallback bus when REDIS_URL is not configured or Redis is temporarily down.
 * Never throws, never blocks persistence, and keeps single-instance dev working.
 */
export class LocalEventBus implements MatchEventBus {
  readonly kind = "local" as const;
  private leases = new Map<string, { holderId: string; expiresAt: number }>();

  constructor(private readonly hub: MatchHub) {}

  async publish(event: MatchEvent): Promise<void> {
    this.hub.publish(event);
  }

  async subscribe(
    matchId: string,
    onEvent: (event: MatchEvent) => void,
  ): Promise<() => Promise<void>> {
    const unsub = this.hub.subscribe(matchId, onEvent);
    return async () => unsub();
  }

  async tryAcquireLease(key: string, holderId: string, ttlMs: number): Promise<boolean> {
    const now = Date.now();
    const existing = this.leases.get(key);
    if (!existing || existing.expiresAt <= now || existing.holderId === holderId) {
      this.leases.set(key, { holderId, expiresAt: now + ttlMs });
      return true;
    }
    return false;
  }

  async close(): Promise<void> {
    this.leases.clear();
  }
}

/**
 * Upstash Redis Pub/Sub bridge (G1).
 * Uses two dedicated `ioredis` connections (Redis requires a separate connection
 * once SUBSCRIBE is issued). If publish or lease commands fail, errors are logged
 * and the caller falls back to the local hub — Postgres history is never affected.
 */
export class RedisEventBus implements MatchEventBus {
  readonly kind = "redis" as const;
  private pub: Redis;
  private sub: Redis;
  private handlers = new Map<string, Set<(event: MatchEvent) => void>>();

  constructor(
    redisUrl: string,
    private readonly fallbackHub: MatchHub,
  ) {
    const opts = {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
    };
    this.pub = new Redis(redisUrl, opts);
    this.sub = new Redis(redisUrl, opts);

    this.pub.on("error", (err) => console.error("[redis:pub] error", err.message));
    this.sub.on("error", (err) => console.error("[redis:sub] error", err.message));

    this.sub.on("message", (channel, raw) => {
      const set = this.handlers.get(channel);
      if (!set || set.size === 0) return;
      try {
        const event = JSON.parse(raw) as MatchEvent;
        for (const handler of [...set]) {
          handler(event);
        }
      } catch (err) {
        console.error("[redis:sub] malformed payload", err);
      }
    });
  }

  async publish(event: MatchEvent): Promise<void> {
    try {
      if (this.pub.status === "wait") await this.pub.connect();
      await this.pub.publish(channelFor(event.matchId), JSON.stringify(event));
    } catch (err) {
      console.error("[redis:pub] publish failed, falling back to local hub", err);
      this.fallbackHub.publish(event);
    }
  }

  async subscribe(
    matchId: string,
    onEvent: (event: MatchEvent) => void,
  ): Promise<() => Promise<void>> {
    const channel = channelFor(matchId);
    let set = this.handlers.get(channel);
    const isFirst = !set || set.size === 0;
    if (!set) {
      set = new Set();
      this.handlers.set(channel, set);
    }
    set.add(onEvent);

    if (isFirst) {
      try {
        if (this.sub.status === "wait") await this.sub.connect();
        await this.sub.subscribe(channel);
      } catch (err) {
        console.error("[redis:sub] subscribe failed; relying on replay/poll fallback", err);
      }
    }

    return async () => {
      const current = this.handlers.get(channel);
      if (!current) return;
      current.delete(onEvent);
      if (current.size === 0) {
        this.handlers.delete(channel);
        try {
          await this.sub.unsubscribe(channel);
        } catch {
          /* connection may already be closing */
        }
      }
    };
  }

  async tryAcquireLease(key: string, holderId: string, ttlMs: number): Promise<boolean> {
    try {
      if (this.pub.status === "wait") await this.pub.connect();
      // Atomic acquire-or-renew: allows the same instance (`holderId`) to renew its
      // own lease on consecutive 2.5s ticks without blocking itself, while still
      // preventing other instances from racing during the TTL window.
      const res = await this.pub.eval(
        "local cur = redis.call('GET', KEYS[1]); if (not cur) or (cur == ARGV[1]) then redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2]); return 1; else return 0; end",
        1,
        key,
        holderId,
        String(ttlMs),
      );
      return Number(res) === 1;
    } catch (err) {
      console.error("[redis] lease check failed; falling back to Postgres row lock", err);
      // Fail open to Postgres `SELECT ... FOR UPDATE` + `nextBallAt` guard so a
      // transient Redis hiccup never halts the live simulator.
      return true;
    }
  }

  async close(): Promise<void> {
    await Promise.allSettled([this.pub.quit(), this.sub.quit()]);
    this.handlers.clear();
  }
}

export function createEventBus(hub: MatchHub, redisUrl = process.env.REDIS_URL): MatchEventBus {
  if (redisUrl && redisUrl.startsWith("redis")) {
    return new RedisEventBus(redisUrl, hub);
  }
  return new LocalEventBus(hub);
}
