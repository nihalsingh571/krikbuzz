import { pushSubscriptionSchema, pushUnsubscribeSchema } from "@/lib/validation/push";
import { extractBearerToken } from "@/server/auth/guard";
import { verifyAuthToken } from "@/server/auth/jwt";
import { getDb } from "@/server/db";
import { AppError, errorResponse } from "@/server/errors";
import { isPushConfigured } from "@/server/push/web-push";

export const dynamic = "force-dynamic";

/** Optional auth: a subscription can be linked to a signed-in fan, but anonymous viewers may opt in too. */
async function optionalUserId(request: Request): Promise<string | null> {
  const token = extractBearerToken(request);
  if (!token) return null;
  try {
    return (await verifyAuthToken(token)).sub;
  } catch {
    return null;
  }
}

/**
 * POST /api/push/subscribe — store a browser PushSubscription (B1).
 * Body: the JSON-serialised PushSubscription from `pushManager.subscribe()`.
 */
export async function POST(request: Request) {
  try {
    if (!isPushConfigured()) {
      throw new AppError(
        503,
        "PUSH_NOT_CONFIGURED",
        "Wicket push notifications are not configured on this server.",
      );
    }
    const input = pushSubscriptionSchema.parse(await request.json());
    const userId = await optionalUserId(request);
    const db = getDb();
    await db.notificationSubscription.upsert({
      where: { endpoint: input.endpoint },
      update: { p256dh: input.keys.p256dh, auth: input.keys.auth, userId },
      create: { endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, userId },
    });
    return Response.json({ subscribed: true }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}

/** DELETE /api/push/subscribe — remove a subscription by endpoint. */
export async function DELETE(request: Request) {
  try {
    const { endpoint } = pushUnsubscribeSchema.parse(await request.json());
    const db = getDb();
    await db.notificationSubscription.deleteMany({ where: { endpoint } });
    return Response.json({ subscribed: false });
  } catch (err) {
    return errorResponse(err);
  }
}
