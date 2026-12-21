import type { BallEvent, MatchEvent, ServerMessage } from "@/lib/realtime/protocol";
import type { MatchHub } from "./hub";

/** Minimal surface shared by the `ws` library socket and Vercel's upgraded socket. */
export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(event: "close", cb: () => void): unknown;
  on(event: "error", cb: (err: unknown) => void): unknown;
  on(event: "message", cb: (data: unknown) => void): unknown;
}

export interface BallHistory {
  /** All balls with seq > since, ascending. */
  ballsSince(matchId: string, since: number): Promise<BallEvent[]>;
}

export interface SessionDeps {
  hub: MatchHub;
  history: BallHistory;
  /** Called once per session start/end so the instance can run the simulator ticker while it has viewers. */
  onOpen?: (matchId: string) => void;
  onClose?: (matchId: string) => void;
  pingIntervalMs?: number;
}

const OPEN = 1;

/**
 * Runs one client's WebSocket session for a match.
 *
 * Replay/live race prevention — the order matters:
 *   1. subscribe to live events FIRST and buffer them,
 *   2. read history (seq > since) from Postgres,
 *   3. send history in ascending order,
 *   4. flush the buffer, dropping anything already sent,
 *   5. switch to direct live mode (still de-duplicated by seq).
 * Any ball committed while step 2 runs is therefore either in the history
 * result, in the buffer, or both — never neither. Duplicates are removed by
 * the monotonic `lastSent` cursor. If a live event arrives with a gap
 * (seq > lastSent + 1, e.g. a dropped Redis message) we re-read the gap from
 * Postgres before sending it, so ordering is preserved.
 */
export async function runMatchSession(
  socket: SocketLike,
  params: { matchId: string; since: number },
  deps: SessionDeps,
): Promise<void> {
  const { matchId } = params;
  let lastSent = params.since;
  let mode: "buffering" | "live" | "closed" = "buffering";
  const buffer: MatchEvent[] = [];
  // `mode` is mutated from socket callbacks, so read it through a function
  // (TypeScript would otherwise narrow it at the await points).
  const isClosed = () => mode === "closed";
  // Serialises gap-repair reads so events are always emitted in order.
  let chain: Promise<void> = Promise.resolve();

  const send = (msg: ServerMessage) => {
    if (socket.readyState === OPEN) socket.send(JSON.stringify(msg));
  };

  const emitBall = (ball: BallEvent) => {
    if (ball.seq <= lastSent) return; // duplicate or already replayed
    send(ball);
    lastSent = ball.seq;
  };

  const handleLive = (event: MatchEvent) => {
    if (event.type !== "ball") {
      send(event); // chat etc. are not sequence-tracked
      return;
    }
    if (event.seq <= lastSent) return;
    if (event.seq === lastSent + 1) {
      emitBall(event);
      return;
    }
    // Gap detected: fetch missing balls from the source of truth, then this one.
    chain = chain
      .then(async () => {
        if (mode === "closed") return;
        const missing = await deps.history.ballsSince(matchId, lastSent);
        for (const b of missing) if (b.seq < event.seq) emitBall(b);
        emitBall(event);
      })
      .catch((err) => console.error("[session] gap repair failed", err));
  };

  // (1) subscribe first
  const unsubscribe = deps.hub.subscribe(matchId, (event) => {
    if (mode === "buffering") buffer.push(event);
    else if (mode === "live") chain = chain.then(() => handleLive(event));
  });

  const pingTimer = setInterval(() => send({ type: "ping", t: Date.now() }), deps.pingIntervalMs ?? 25_000);

  const cleanup = () => {
    if (mode === "closed") return;
    mode = "closed";
    clearInterval(pingTimer);
    unsubscribe();
    deps.onClose?.(matchId);
  };
  socket.on("close", cleanup);
  socket.on("error", cleanup);
  socket.on("message", () => {
    /* clients only send keep-alive pongs; nothing to do */
  });

  deps.onOpen?.(matchId);
  send({ type: "hello", matchId, since: params.since, serverTime: new Date().toISOString() });

  try {
    // (2) + (3) replay
    const history = await deps.history.ballsSince(matchId, params.since);
    for (const ball of history) emitBall(ball);
    send({ type: "replay-complete", lastSeq: lastSent, replayed: history.length });

    // (4) flush buffer in seq order, then (5) go live
    if (isClosed()) return;
    const pending = buffer.splice(0);
    mode = "live";
    pending.sort((a, b) => (a.type === "ball" ? a.seq : 0) - (b.type === "ball" ? b.seq : 0));
    for (const event of pending) chain = chain.then(() => handleLive(event));
    await chain;
  } catch (err) {
    console.error("[session] replay failed", err);
    send({ type: "error", code: "REPLAY_FAILED", message: "Could not load match history" });
    socket.close(1011, "replay failed");
    cleanup();
  }
}

/** Parses and validates `/ws?matchId=<id>&since=<seq>`. */
export function parseSessionParams(url: string): { matchId: string; since: number } | { error: string } {
  const u = new URL(url, "http://localhost");
  const matchId = u.searchParams.get("matchId") ?? "";
  const sinceRaw = u.searchParams.get("since") ?? "0";
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(matchId)) return { error: "invalid matchId" };
  if (!/^\d{1,15}$/.test(sinceRaw)) return { error: "invalid since" };
  return { matchId, since: Number(sinceRaw) };
}
