import { createChatSchema, matchIdSchema } from "@/lib/validation/match";
import { moderateChatMessage } from "@/server/ai/moderation";
import { requireAuth } from "@/server/auth/guard";
import { getChatRateLimiter } from "@/server/chat/rate-limit";
import { getDb } from "@/server/db";
import { AppError, errorResponse } from "@/server/errors";
import { getRealtimeRuntime } from "@/server/realtime/runtime";

export const dynamic = "force-dynamic";

/**
 * POST /api/matches/:id/chat
 * Body: { text: string }
 * - Enforces max 5 messages per user per 10s -> HTTP 429
 * - Moderates abusive/spam content (local deterministic fallback) -> HTTP 422
 * - Persists to Postgres and fans out via MatchEventBus (Redis Pub/Sub / local hub)
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireAuth(request);
    const { id: rawId } = await context.params;
    const matchId = matchIdSchema.parse(rawId);

    const body = await request.json();
    const input = createChatSchema.parse(body);

    // Rate limit per authenticated user + match (5 msgs / 10s).
    const rate = getChatRateLimiter().check(`${matchId}:${user.sub}`);
    if (!rate.allowed) {
      return Response.json(
        {
          error: {
            code: "RATE_LIMITED",
            message: "Too many messages. Maximum 5 messages per 10 seconds.",
            retryAfterMs: rate.retryAfterMs,
          },
        },
        {
          status: 429,
          headers: { "Retry-After": String(Math.ceil(rate.retryAfterMs / 1000)) },
        },
      );
    }

    // Content moderation before persisting.
    const moderation = await moderateChatMessage(input.text);
    if (!moderation.allowed) {
      throw new AppError(422, "CONTENT_BLOCKED", moderation.reason ?? "Message blocked by moderation");
    }

    const db = getDb();
    const saved = await db.chatMessage.create({
      data: {
        matchId,
        userId: user.sub,
        text: input.text,
      },
      select: {
        id: true,
        matchId: true,
        text: true,
        createdAt: true,
        user: { select: { name: true } },
      },
    });

    const event = {
      type: "chat" as const,
      matchId: saved.matchId,
      id: saved.id,
      userName: saved.user.name,
      text: saved.text,
      createdAt: saved.createdAt.toISOString(),
    };

    // Broadcast non-blocking after DB commit.
    await getRealtimeRuntime().bus.publish(event);

    return Response.json({ message: event }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
