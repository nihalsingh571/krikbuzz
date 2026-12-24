import { sendNotification, setVapidDetails } from "web-push";
import { getDb } from "@/server/db";
import type { StoredSubscription, WicketNotifierDeps, WicketPushPayload } from "./wicket";

let vapidConfigured: boolean | null = null;
let cachedPublicKey: string | null = null;

/** Resets cached VAPID state (used in unit tests). */
export function resetPushConfigForTests(): void {
  vapidConfigured = null;
  cachedPublicKey = null;
}

/**
 * Returns the trimmed VAPID public key if Web Push is validly configured on the
 * server, or `null` otherwise. Uses the same validation as `isPushConfigured()`.
 */
export function getVapidPublicKey(): string | null {
  return isPushConfigured() ? cachedPublicKey : null;
}

/**
 * True only when valid VAPID keys are present and accepted by `web-push`.
 * Trims accidental whitespace/newlines from env vars and catches malformed keys
 * safely without logging secrets.
 */
export function isPushConfigured(): boolean {
  if (vapidConfigured !== null) return vapidConfigured;
  const pub = (process.env.VAPID_PUBLIC_KEY ?? process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "").trim();
  const priv = (process.env.VAPID_PRIVATE_KEY ?? "").trim();
  const rawSubject = (process.env.VAPID_SUBJECT ?? "").trim();
  const subject =
    rawSubject && (rawSubject.startsWith("mailto:") || rawSubject.startsWith("https://"))
      ? rawSubject
      : "mailto:admin@example.com";

  if (!pub || !priv) {
    vapidConfigured = false;
    cachedPublicKey = null;
    return false;
  }

  try {
    setVapidDetails(subject, pub, priv);
    vapidConfigured = true;
    cachedPublicKey = pub;
    return true;
  } catch {
    console.error("[push] Invalid VAPID configuration; wicket push notifications disabled.");
    vapidConfigured = false;
    cachedPublicKey = null;
    return false;
  }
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
      await sendNotification(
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
