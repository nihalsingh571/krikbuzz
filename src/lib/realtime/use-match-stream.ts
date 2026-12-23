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

/**
 * React hook subscribing to `/ws?matchId=<id>&since=<seq>` with automatic
 * replay, deduplication, and reconnect handling.
 */
export function useMatchStream(matchId: string): MatchStreamState {
  const [connection, setConnection] = useState<ConnectionState>("idle");
  const [lastSeq, setLastSeq] = useState(0);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [chat, setChat] = useState<ChatEvent[]>([]);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);

  useEffect(() => {
    const client = new MatchStreamClient(
      { matchId },
      {
        onStateChange: setConnection,
        onBall: (ball) => {
          setLastSeq(ball.seq);
          setLastUpdatedAt(ball.persistedAt);
          setBalls((prev) => {
            if (prev.length > 0 && prev[prev.length - 1].seq >= ball.seq) return prev;
            const next = [...prev, ball];
            return next.length > MAX_RECENT_BALLS
              ? next.slice(next.length - MAX_RECENT_BALLS)
              : next;
          });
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
          if (replayedSeq > 0) setLastSeq((prev) => Math.max(prev, replayedSeq));
        },
      },
    );

    client.start();
    return () => client.stop();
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
