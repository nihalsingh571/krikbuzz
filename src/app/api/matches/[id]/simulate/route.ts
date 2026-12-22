import { matchIdSchema, simulateActionSchema } from "@/lib/validation/match";
import { requireAdmin } from "@/server/auth/guard";
import { createInitialEngineState } from "@/server/cricket/engine";
import { getDb } from "@/server/db";
import { AppError, errorResponse } from "@/server/errors";

export const dynamic = "force-dynamic";

/**
 * POST /api/matches/:id/simulate
 * ADMIN only (401 unauthenticated, 403 non-admin).
 * Body: { action: "start" | "pause" | "reset-cycle" | "step" }
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireAdmin(request);
    const { id: rawId } = await context.params;
    const matchId = matchIdSchema.parse(rawId);

    const rawBody = await request.text();
    const body = rawBody ? JSON.parse(rawBody) : {};
    const { action } = simulateActionSchema.parse(body);

    const db = getDb();
    const sim = await db.simulatorState.findUnique({ where: { matchId } });
    if (!sim) {
      throw new AppError(404, "MATCH_NOT_FOUND", `Simulator state for '${matchId}' not found`);
    }

    if (action === "start" || action === "pause") {
      const nextStatus = action === "start" ? "running" : "paused";
      const updated = await db.simulatorState.update({
        where: { matchId },
        data: { status: nextStatus, nextBallAt: new Date() },
      });
      await db.match.update({
        where: { id: matchId },
        data: { status: nextStatus === "running" ? "LIVE" : "PAUSED" },
      });
      return Response.json({
        matchId,
        action,
        status: updated.status,
        cycleId: updated.cycleId,
        lastSeq: updated.lastSeq,
      });
    }

    if (action === "reset-cycle") {
      const nextCycleId = sim.cycleId + 1;
      const nextCycleSeed = sim.cycleSeed + 7919;
      const freshEngine = createInitialEngineState(nextCycleId, nextCycleSeed);
      // Note: lastSeq is intentionally NEVER reset across cycles.
      const updated = await db.simulatorState.update({
        where: { matchId },
        data: {
          cycleId: nextCycleId,
          cycleSeed: nextCycleSeed,
          status: "running",
          nextBallAt: new Date(),
          engineState: freshEngine as unknown as object,
        },
      });
      return Response.json({
        matchId,
        action,
        status: updated.status,
        cycleId: updated.cycleId,
        lastSeq: updated.lastSeq,
      });
    }

    // "step" queues immediate eligibility for the next tick without blocking on a background worker.
    const updated = await db.simulatorState.update({
      where: { matchId },
      data: { nextBallAt: new Date() },
    });
    return Response.json({
      matchId,
      action,
      status: updated.status,
      cycleId: updated.cycleId,
      lastSeq: updated.lastSeq,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
