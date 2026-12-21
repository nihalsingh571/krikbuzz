import type { BallEvent } from "@/lib/realtime/protocol";
import { MatchHub } from "./hub";
import type { BallHistory, SessionDeps } from "./socket-session";

/**
 * Per-instance realtime singletons (hub, history source, Redis bridge).
 *
 * PHASE 0 NOTE: the history source is an in-memory stub so the WebSocket
 * transport can be proven before the database exists. It is replaced by the
 * Postgres repository in Phase 2 — see TASKS.md T2.x.
 */
export interface RealtimeRuntime {
  hub: MatchHub;
  history: BallHistory;
  sessionDeps: SessionDeps;
}

const g = globalThis as unknown as { __krikbuzzRealtime?: RealtimeRuntime };

export function getRealtimeRuntime(): RealtimeRuntime {
  if (!g.__krikbuzzRealtime) {
    const hub = new MatchHub();
    const history = new MemoryBallLog();
    g.__krikbuzzRealtime = { hub, history, sessionDeps: { hub, history } };
  }
  return g.__krikbuzzRealtime;
}

/** Test/PoC history store. Not used once Postgres is wired in. */
export class MemoryBallLog implements BallHistory {
  private balls = new Map<string, BallEvent[]>();

  append(ball: BallEvent) {
    const list = this.balls.get(ball.matchId) ?? [];
    list.push(ball);
    this.balls.set(ball.matchId, list);
  }

  async ballsSince(matchId: string, since: number): Promise<BallEvent[]> {
    return (this.balls.get(matchId) ?? []).filter((b) => b.seq > since).sort((a, b) => a.seq - b.seq);
  }
}
