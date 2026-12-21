import type { MatchEvent } from "@/lib/realtime/protocol";

type Listener = (event: MatchEvent) => void;

/**
 * In-process fan-out for one server instance.
 *
 * The hub holds *no match state* — it only forwards events to the sockets that
 * live on this instance. Events enter the hub from Redis Pub/Sub (cross-instance)
 * or, when Redis is unavailable, from a Postgres poller. Postgres is always the
 * source of truth; the hub is just plumbing.
 */
export class MatchHub {
  private listeners = new Map<string, Set<Listener>>();

  subscribe(matchId: string, listener: Listener): () => void {
    let set = this.listeners.get(matchId);
    if (!set) {
      set = new Set();
      this.listeners.set(matchId, set);
    }
    set.add(listener);
    return () => {
      set!.delete(listener);
      if (set!.size === 0) this.listeners.delete(matchId);
    };
  }

  publish(event: MatchEvent): void {
    const set = this.listeners.get(event.matchId);
    if (!set) return;
    for (const listener of [...set]) {
      try {
        listener(event);
      } catch (err) {
        // One broken socket must never stop fan-out to the others.
        console.error("[hub] listener failed", err);
      }
    }
  }

  connectionCount(matchId?: string): number {
    if (matchId) return this.listeners.get(matchId)?.size ?? 0;
    let n = 0;
    for (const set of this.listeners.values()) n += set.size;
    return n;
  }

  activeMatches(): string[] {
    return [...this.listeners.keys()];
  }
}
