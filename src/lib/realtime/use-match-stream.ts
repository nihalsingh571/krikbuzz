"use client";

import { useEffect, useState } from "react";
import { MatchStreamClient, type ConnectionState } from "./client";
import type { BallEvent, ChatEvent } from "./protocol";

const MAX_RECENT_BALLS = 240;
const MAX_RECENT_CHAT = 100;

export interface MatchStreamState {
  connection: ConnectionState;
  lastSeq: number;
  balls: BallEvent[];
  latestBall: BallEvent | null;
  chat: ChatEvent[];
  lastUpdatedAt: string | null;
}

function readPersistedSeq(matchId: string): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(`krikbuzz:lastSeq:${matchId}`);
    const n = raw ? Number(raw) : 0;
    return Number.isInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

/** Merges incoming balls into an ascending, deduplicated window of at most `MAX_RECENT_BALLS`. */
function mergeBalls(prev: BallEvent[], incoming: BallEvent[]): BallEvent[] {
  if (incoming.length === 0) return prev;
  const bySeq = new Map<number, BallEvent>();
  for (const b of prev) bySeq.set(b.seq, b);
  for (const b of incoming) bySeq.set(b.seq, b);
  const sorted = [...bySeq.values()].sort((a, b) => a.seq - b.seq);
  return sorted.length > MAX_RECENT_BALLS
    ? sorted.slice(sorted.length - MAX_RECENT_BALLS)
    : sorted;
}

/**
 * React hook subscribing to `/ws?matchId=<id>&since=<seq>` with automatic
 * replay, deduplication, and reconnect handling.
 *
 * Mount behaviour:
 * - Hydrates the recent ball window (up to 240 balls) immediately via REST
 *   `/api/matches/:id/balls` so returning visitors and cold-start loads see
 *   the live scorecard, ball-by-ball commentary, over summaries, and Match
 *   Insights right away instead of an empty list.
 * - Opens the native WebSocket from a windowed `initialSeq`
 *   (`Math.max(0, storedSeq - 240)`) so refreshes never receive 0 balls,
 *   and batches replay frames to avoid 1,000+ synchronous React renders.
 * - After initial load, `MatchStreamClient` tracks `lastSeq` monotonically
 *   in memory so reconnects replay strictly missed balls (`since=<lastSeq>`).
 */
export function useMatchStream(matchId: string): MatchStreamState {
  const [connection, setConnection] = useState<ConnectionState>("idle");
  const [lastSeq, setLastSeq] = useState(0);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [chat, setChat] = useState<ChatEvent[]>([]);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const storedSeq = readPersistedSeq(matchId);
    const windowSince = storedSeq > MAX_RECENT_BALLS ? storedSeq - MAX_RECENT_BALLS : 0;
    let replayBuffer: BallEvent[] = [];

    // Fast parallel REST seed so live score & commentary appear immediately
    // even while the WebSocket handshake or large replay is in flight.
    void fetch(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${windowSince}`, {
      cache: "no-store",
    })
      .then((res) => (res.ok ? (res.json() as Promise<{ balls?: BallEvent[] }>) : null))
      .then((data) => {
        if (cancelled || !data?.balls?.length) return;
        const recent = data.balls.slice(-MAX_RECENT_BALLS);
        const latest = recent[recent.length - 1];
        setBalls((prev) => mergeBalls(prev, recent));
        setLastSeq((prev) => Math.max(prev, latest.seq));
        setLastUpdatedAt((prev) => prev ?? latest.persistedAt);
      })
      .catch(() => {
        /* WebSocket stream remains primary; offline snapshot handles offline mode */
      });

    const flushReplayBuffer = () => {
      if (replayBuffer.length === 0) return;
      const batch = replayBuffer.slice(-MAX_RECENT_BALLS);
      replayBuffer = [];
      const latest = batch[batch.length - 1];
      setBalls((prev) => mergeBalls(prev, batch));
      setLastSeq((prev) => Math.max(prev, latest.seq));
      setLastUpdatedAt(latest.persistedAt);
    };

    const client = new MatchStreamClient(
      { matchId, initialSeq: windowSince },
      {
        onStateChange: setConnection,
        onBall: (ball, meta) => {
          if (meta.isReplay) {
            replayBuffer.push(ball);
            if (replayBuffer.length > MAX_RECENT_BALLS * 2) {
              replayBuffer = replayBuffer.slice(-MAX_RECENT_BALLS);
            }
            return;
          }
          setLastSeq((prev) => Math.max(prev, ball.seq));
          setLastUpdatedAt(ball.persistedAt);
          setBalls((prev) => mergeBalls(prev, [ball]));
        },
        onChat: (msg) => {
          setChat((prev) => {
            if (prev.some((m) => m.id === msg.id)) return prev;
            const next = [...prev, msg];
            return next.length > MAX_RECENT_CHAT
              ? next.slice(next.length - MAX_RECENT_CHAT)
              : next;
          });
        },
        onCommentary: (update) => {
          setBalls((prev) =>
            prev.map((b) =>
              b.seq === update.seq
                ? { ...b, delivery: { ...b.delivery, commentary: update.commentary } }
                : b,
            ),
          );
        },
        onReplayComplete: ({ lastSeq: replayedSeq }) => {
          flushReplayBuffer();
          if (replayedSeq > 0) setLastSeq((prev) => Math.max(prev, replayedSeq));
        },
      },
    );

    client.start();
    return () => {
      cancelled = true;
      client.stop();
    };
  }, [matchId]);

  return {
    connection,
    lastSeq,
    balls,
    latestBall: balls.length > 0 ? balls[balls.length - 1] : null,
    chat,
    lastUpdatedAt,
  };
}
