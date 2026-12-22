import { randomUUID } from "node:crypto";
import type { BallEvent } from "@/lib/realtime/protocol";
import {
  PrismaBallHistory,
  PrismaSimulatorStore,
} from "@/server/cricket/prisma-simulator-store";
import { advanceMatchOnce, type SimulatorStore } from "@/server/cricket/simulator";
import { createPrismaWicketNotifierDeps, isPushConfigured } from "@/server/push/web-push";
import { notifyWicket } from "@/server/push/wicket";
import { MatchHub } from "./hub";
import { createEventBus, type MatchEventBus } from "./pubsub";
import type { BallHistory, SessionDeps } from "./socket-session";

/**
 * Per-instance realtime singletons (hub, event bus, history source, and
 * active-socket simulator ticker).
 *
 * Serverless-safe lifecycle:
 * - No permanent background worker is assumed.
 * - While >= 1 WebSocket is connected to a match on this instance, we subscribe
 *   the instance's hub to the MatchEventBus (Redis Pub/Sub when REDIS_URL is set)
 *   and run a lightweight 2.5s tick loop guarded by a Redis lease + Postgres row lock.
 * - When the last WebSocket for a match disconnects, both the Pub/Sub subscription
 *   and the tick timer stop immediately so idle instances consume zero resources.
 */
export interface RealtimeRuntime {
  instanceId: string;
  hub: MatchHub;
  bus: MatchEventBus;
  history: BallHistory;
  store: SimulatorStore | null;
  sessionDeps: SessionDeps;
}

const g = globalThis as unknown as { __krikbuzzRealtime?: RealtimeRuntime };

export function getRealtimeRuntime(): RealtimeRuntime {
  if (!g.__krikbuzzRealtime) {
    const instanceId = randomUUID();
    const hub = new MatchHub();
    const bus = createEventBus(hub);
    const hasDb = Boolean(process.env.DATABASE_URL);
    const history: BallHistory = hasDb ? new PrismaBallHistory() : new MemoryBallLog();
    const store: SimulatorStore | null = hasDb ? new PrismaSimulatorStore() : null;

    const busUnsubs = new Map<string, () => Promise<void>>();
    const tickers = new Map<string, ReturnType<typeof setInterval>>();

    const onOpen = (matchId: string) => {
      // Subscribe to cross-instance bus once per active match on this instance.
      if (!busUnsubs.has(matchId) && bus.kind !== "local") {
        void bus
          .subscribe(matchId, (event) => hub.publish(event))
          .then((unsub) => {
            if (hub.connectionCount(matchId) > 0) busUnsubs.set(matchId, unsub);
            else void unsub();
          })
          .catch((err) => console.error("[runtime] bus subscribe failed", err));
      }

      // Start active-socket ticker only when Postgres is configured.
      if (store && !tickers.has(matchId)) {
        const tick = () => {
          if (hub.connectionCount(matchId) === 0) return;
          void advanceMatchOnce({
            matchId,
            store,
            bus,
            holderId: instanceId,
            onBallCommitted: (ball) => {
              if (ball.delivery.isWicket && isPushConfigured()) {
                return notifyWicket(ball, createPrismaWicketNotifierDeps());
              }
            },
          }).catch((err) => console.error("[runtime] simulator tick failed", err));
        };
        const timer = setInterval(tick, 2500);
        tickers.set(matchId, timer);
      }
    };

    const onClose = (matchId: string) => {
      if (hub.connectionCount(matchId) > 0) return;
      const timer = tickers.get(matchId);
      if (timer) {
        clearInterval(timer);
        tickers.delete(matchId);
      }
      const unsub = busUnsubs.get(matchId);
      if (unsub) {
        busUnsubs.delete(matchId);
        void unsub();
      }
    };

    g.__krikbuzzRealtime = {
      instanceId,
      hub,
      bus,
      history,
      store,
      sessionDeps: { hub, history, onOpen, onClose },
    };
  }
  return g.__krikbuzzRealtime;
}

/** In-memory history store used only when DATABASE_URL is not configured. */
export class MemoryBallLog implements BallHistory {
  private balls = new Map<string, BallEvent[]>();

  append(ball: BallEvent) {
    const list = this.balls.get(ball.matchId) ?? [];
    list.push(ball);
    this.balls.set(ball.matchId, list);
  }

  async ballsSince(matchId: string, since: number): Promise<BallEvent[]> {
    return (this.balls.get(matchId) ?? [])
      .filter((b) => b.seq > since)
      .sort((a, b) => a.seq - b.seq);
  }
}
