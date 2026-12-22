import type { BallEvent } from "@/lib/realtime/protocol";

export interface StoredSubscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface WicketPushPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
  matchId: string;
  seq: number;
}

/**
 * Dependencies are injected so the dedupe + fan-out logic is unit-testable
 * without a database or a real push service.
 */
export interface WicketNotifierDeps {
  /**
   * Atomically claims the right to notify for a ball. Returns false if another
   * instance already claimed it (Postgres: INSERT into wicket_notifications with
   * UNIQUE(ballId) -> P2002 means "already sent").
   */
  claimBall(matchId: string, seq: number): Promise<boolean>;
  listSubscriptions(): Promise<StoredSubscription[]>;
  send(sub: StoredSubscription, payload: WicketPushPayload): Promise<void>;
  /** Called for 404/410 responses so dead endpoints are pruned. */
  removeSubscription(id: string): Promise<void>;
}

export function buildWicketPayload(ball: BallEvent): WicketPushPayload {
  const d = ball.delivery;
  const who = d.dismissedBatter ?? d.batter;
  const how = d.wicketKind ?? "out";
  const overStr = `${d.over}.${d.ballInOver}`;
  return {
    title: `WICKET! ${who} ${how}`,
    body: `${d.totalRuns}/${d.totalWickets} after ${overStr} overs (innings ${d.innings}) · bowler ${d.bowler}`,
    // Same tag => the browser replaces rather than stacks duplicates for one ball.
    tag: `wicket-${ball.matchId}-${ball.seq}`,
    url: `/live?matchId=${encodeURIComponent(ball.matchId)}`,
    matchId: ball.matchId,
    seq: ball.seq,
  };
}

export interface NotifyResult {
  status: "skipped-not-wicket" | "skipped-duplicate" | "sent";
  sent: number;
  failed: number;
  pruned: number;
}

/**
 * Sends one Web Push per subscriber for a wicket ball, exactly once per ball
 * across all server instances. Never throws: push is a side-channel and must
 * never affect ball persistence or WebSocket fan-out.
 */
export async function notifyWicket(ball: BallEvent, deps: WicketNotifierDeps): Promise<NotifyResult> {
  if (!ball.delivery.isWicket) return { status: "skipped-not-wicket", sent: 0, failed: 0, pruned: 0 };

  let claimed = false;
  try {
    claimed = await deps.claimBall(ball.matchId, ball.seq);
  } catch (err) {
    console.error("[push] claim failed", err);
    return { status: "skipped-duplicate", sent: 0, failed: 0, pruned: 0 };
  }
  if (!claimed) return { status: "skipped-duplicate", sent: 0, failed: 0, pruned: 0 };

  const payload = buildWicketPayload(ball);
  let subs: StoredSubscription[] = [];
  try {
    subs = await deps.listSubscriptions();
  } catch (err) {
    console.error("[push] list subscriptions failed", err);
  }

  let sent = 0;
  let failed = 0;
  let pruned = 0;
  await Promise.all(
    subs.map(async (sub) => {
      try {
        await deps.send(sub, payload);
        sent += 1;
      } catch (err) {
        failed += 1;
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await deps.removeSubscription(sub.id).catch(() => {});
          pruned += 1;
        }
      }
    }),
  );

  return { status: "sent", sent, failed, pruned };
}
