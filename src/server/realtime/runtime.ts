import type { BallEvent } from "@/lib/realtime/protocol";
import { MatchHub } from "./hub";
import { createEventBus, type MatchEventBus } from "./pubsub";
import type { BallHistory, SessionDeps } from "./socket-session";

/**
 * Per-instance realtime singletons (hub, event bus, history source).
 *
 * When REDIS_URL is configured, the event bus bridges events across Vercel
 * function instances via Upstash Redis Pub/Sub (G1). Otherwise it falls back
 * gracefully to the local in-process MatchHub.
 *
 * Note: `MemoryBallLog` remains the fallback history store until DATABASE_URL
 * is configured and the Postgres repository is wired in.
 */
export interface RealtimeRuntime {
  hub: MatchHub;
  bus: MatchEventBus;
  history: BallHistory;
  sessionDeps: SessionDeps;
}

const g = globalThis as unknown as { __krikbuzzRealtime?: RealtimeRuntime };

export function getRealtimeRuntime(): RealtimeRuntime {
  if (!g.__krikbuzzRealtime) {
    const hub = new MatchHub();
    const bus = createEventBus(hub);
    const history = new MemoryBallLog();
    g.__krikbuzzRealtime = { hub, bus, history, sessionDeps: { hub, history } };
  }
  return g.__krikbuzzRealtime;
}

/** In-memory history store used before Supabase DATABASE_URL is connected. */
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
