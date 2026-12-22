import webpush from "web-push";
import { getDb } from "@/server/db";
import type { StoredSubscription, WicketNotifierDeps, WicketPushPayload } from "./wicket";

let vapidConfigured: boolean | null = null;

/** True only when all VAPID env vars are present; push is silently disabled otherwise. */
export function isPushConfigured(): boolean {
  if (vapidConfigured !== null) return vapidConfigured;
  const pub = process.env.VAPID_PUBLIC_KEY ?? process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT ?? "mailto:admin@example.com";
  if (!pub || !priv) {
    vapidConfigured = false;
    return false;
  }
  webpush.setVapidDetails(subject, pub, priv);
  vapidConfigured = true;
  return true;
}

/** Production dependencies: Postgres dedupe + subscription store + web-push sender. */
export function createPrismaWicketNotifierDeps(): WicketNotifierDeps {
  const db = getDb();
  return {
    async claimBall(matchId, seq) {
      const ball = await db.ball.findUnique({
        where: { matchId_seq: { matchId, seq } },
        select: { id: true },
      });
      if (!ball) return false;
      try {
        await db.wicketNotification.create({ data: { ballId: ball.id } });
        return true;
      } catch (err) {
        if ((err as { code?: string })?.code === "P2002") return false; // already notified
        throw err;
      }
    },
    async listSubscriptions(): Promise<StoredSubscription[]> {
      return db.notificationSubscription.findMany({
        select: { id: true, endpoint: true, p256dh: true, auth: true },
      });
    },
    async send(sub: StoredSubscription, payload: WicketPushPayload) {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(payload),
        { TTL: 120, urgency: "high", topic: payload.tag.slice(0, 32) },
      );
    },
    async removeSubscription(id) {
      await db.notificationSubscription.delete({ where: { id } });
    },
  };
}
