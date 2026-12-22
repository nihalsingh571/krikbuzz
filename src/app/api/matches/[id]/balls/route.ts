import { matchIdSchema, sinceQuerySchema } from "@/lib/validation/match";
import { getDb } from "@/server/db";
import { AppError, errorResponse } from "@/server/errors";

export const dynamic = "force-dynamic";

/**
 * GET /api/matches/:id/balls?since=<seq>
 * Response: { balls: [...] } — every ball with seq > since, in ascending order.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: rawId } = await context.params;
    const matchId = matchIdSchema.parse(rawId);

    const url = new URL(request.url);
    const parsedSince = sinceQuerySchema.safeParse(url.searchParams.get("since") ?? "0");
    if (!parsedSince.success) {
      throw new AppError(400, "INVALID_SINCE", "Query parameter 'since' must be a non-negative integer");
    }
    const since = parsedSince.data;

    const db = getDb();
    const rows = await db.ball.findMany({
      where: {
        matchId,
        seq: { gt: since },
      },
      orderBy: { seq: "asc" },
    });

    const balls = rows.map((b) => ({
      type: "ball" as const,
      seq: b.seq,
      matchId: b.matchId,
      cycleId: b.cycleId,
      delivery: {
        innings: b.innings as 1 | 2,
        over: b.over,
        ballInOver: b.ballInOver,
        batter: b.batter,
        nonStriker: b.nonStriker,
        bowler: b.bowler,
        runsBat: b.runsBat,
        runsExtra: b.runsExtra,
        extraType: b.extraType,
        isLegal: b.isLegal,
        isWicket: b.isWicket,
        wicketKind: b.wicketKind,
        dismissedBatter: b.dismissedBatter,
        totalRuns: b.totalRuns,
        totalWickets: b.totalWickets,
        legalBalls: b.legalBalls,
        commentary: b.commentary,
      },
      persistedAt: b.createdAt.toISOString(),
    }));

    return Response.json({ balls }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
