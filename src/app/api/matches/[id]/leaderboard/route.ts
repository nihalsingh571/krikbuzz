import { matchIdSchema } from "@/lib/validation/match";
import { getDb } from "@/server/db";
import { errorResponse } from "@/server/errors";

export const dynamic = "force-dynamic";

/**
 * GET /api/matches/:id/leaderboard
 * Computes rankings strictly from persisted PredictionResult rows (never client scores).
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: rawId } = await context.params;
    const matchId = matchIdSchema.parse(rawId);

    const db = getDb();
    const results = await db.predictionResult.findMany({
      where: {
        prediction: { matchId },
      },
      select: {
        points: true,
        prediction: {
          select: {
            userId: true,
            user: { select: { name: true } },
          },
        },
      },
    });

    const totals = new Map<
      string,
      { userId: string; name: string; points: number; predictions: number; exactHits: number }
    >();

    for (const row of results) {
      const uid = row.prediction.userId;
      const entry = totals.get(uid) ?? {
        userId: uid,
        name: row.prediction.user.name,
        points: 0,
        predictions: 0,
        exactHits: 0,
      };
      entry.points += row.points;
      entry.predictions += 1;
      if (row.points === 10) entry.exactHits += 1;
      totals.set(uid, entry);
    }

    const leaderboard = [...totals.values()]
      .sort((a, b) => b.points - a.points || b.exactHits - a.exactHits || a.name.localeCompare(b.name))
      .map((entry, idx) => ({ rank: idx + 1, ...entry }));

    return Response.json(
      { matchId, leaderboard },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return errorResponse(err);
  }
}
