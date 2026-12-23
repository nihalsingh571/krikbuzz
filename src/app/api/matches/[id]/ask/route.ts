import { askMatchSchema, matchIdSchema } from "@/lib/validation/match";
import { answerMatchQuestionWithAi } from "@/server/ai/ask";
import { computeInningsFacts } from "@/server/ai/facts";
import type { EngineState } from "@/server/cricket/engine";
import { getDb } from "@/server/db";
import { AppError, errorResponse } from "@/server/errors";

export const dynamic = "force-dynamic";

/**
 * POST /api/matches/:id/ask
 * Body: { question: string }
 * Response: { answer: string, intent: string, grounded: true, source: string }
 *
 * Strictly grounded in persisted Ball records from PostgreSQL.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: rawId } = await context.params;
    const matchId = matchIdSchema.parse(rawId);

    const body = await request.json();
    const { question } = askMatchSchema.parse(body);

    const db = getDb();
    const sim = await db.simulatorState.findUnique({ where: { matchId } });
    if (!sim) {
      throw new AppError(404, "MATCH_NOT_FOUND", `Match '${matchId}' not found`);
    }

    const engine = sim.engineState as unknown as EngineState;
    const balls = await db.ball.findMany({
      where: {
        matchId,
        cycleId: sim.cycleId,
        innings: engine.innings,
      },
      orderBy: { seq: "asc" },
    });

    const facts = computeInningsFacts(balls, {
      target: engine.target,
      totalOvers: 20,
    });
    const result = await answerMatchQuestionWithAi(question, facts);

    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
