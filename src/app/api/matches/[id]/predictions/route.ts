import { createPredictionSchema, matchIdSchema } from "@/lib/validation/match";
import { requireAuth } from "@/server/auth/guard";
import type { EngineState } from "@/server/cricket/engine";
import { getDb } from "@/server/db";
import { AppError, errorResponse } from "@/server/errors";
import {
  evaluatePredictionWindow,
  fromPrismaBucket,
  toPrismaBucket,
} from "@/server/predictions/service";

export const dynamic = "force-dynamic";

/**
 * POST /api/matches/:id/predictions
 * Body: { innings: 1 | 2, over: number, bucket: "0-5" | "6-10" | "11+" }
 * Unique constraint: (userId, matchId, cycleId, innings, over)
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
    const input = createPredictionSchema.parse(body);

    const db = getDb();
    const sim = await db.simulatorState.findUnique({ where: { matchId } });
    if (!sim) {
      throw new AppError(404, "MATCH_NOT_FOUND", `Match '${matchId}' not found`);
    }

    const engine = sim.engineState as unknown as EngineState;
    const windowCheck = evaluatePredictionWindow(engine, input.innings, input.over);
    if (!windowCheck.open) {
      throw new AppError(409, "PREDICTION_LOCKED", windowCheck.reason ?? "Prediction window closed");
    }

    try {
      const prediction = await db.prediction.create({
        data: {
          userId: user.sub,
          matchId,
          cycleId: sim.cycleId,
          innings: input.innings,
          over: input.over,
          bucket: toPrismaBucket(input.bucket),
        },
        select: {
          id: true,
          matchId: true,
          cycleId: true,
          innings: true,
          over: true,
          bucket: true,
          createdAt: true,
        },
      });

      return Response.json(
        {
          prediction: {
            ...prediction,
            bucket: fromPrismaBucket(prediction.bucket),
          },
        },
        { status: 201 },
      );
    } catch (e: unknown) {
      const code = (e as { code?: string })?.code;
      if (code === "P2002") {
        throw new AppError(
          409,
          "DUPLICATE_PREDICTION",
          "You have already submitted a prediction for this over in the current cycle.",
        );
      }
      throw e;
    }
  } catch (err) {
    return errorResponse(err);
  }
}
