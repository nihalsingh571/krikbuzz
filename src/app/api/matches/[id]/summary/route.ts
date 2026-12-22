import { matchIdSchema } from "@/lib/validation/match";
import { computeInningsFacts } from "@/server/ai/facts";
import { buildDeterministicInningsSummary } from "@/server/ai/innings-summary";
import type { EngineState } from "@/server/cricket/engine";
import { DEMO_TEAMS } from "@/server/cricket/teams";
import { getDb } from "@/server/db";
import { AppError, errorResponse } from "@/server/errors";

export const dynamic = "force-dynamic";

/**
 * GET /api/matches/:id/summary?innings=<1|2>&cycleId=<n>
 * Returns the cached 3-highlight innings summary (G2), computing and caching
 * a deterministic grounded summary when not yet stored.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: rawId } = await context.params;
    const matchId = matchIdSchema.parse(rawId);

    const url = new URL(request.url);
    const db = getDb();
    const sim = await db.simulatorState.findUnique({ where: { matchId } });
    if (!sim) {
      throw new AppError(404, "MATCH_NOT_FOUND", `Match '${matchId}' not found`);
    }

    const engine = sim.engineState as unknown as EngineState;
    const inningsRaw = Number(url.searchParams.get("innings") ?? engine.innings);
    const cycleIdRaw = Number(url.searchParams.get("cycleId") ?? sim.cycleId);
    if (inningsRaw !== 1 && inningsRaw !== 2) {
      throw new AppError(400, "INVALID_INNINGS", "innings must be 1 or 2");
    }
    if (!Number.isInteger(cycleIdRaw) || cycleIdRaw < 1) {
      throw new AppError(400, "INVALID_CYCLE", "cycleId must be a positive integer");
    }

    const cached = await db.matchSummary.findUnique({
      where: {
        matchId_cycleId_innings: {
          matchId,
          cycleId: cycleIdRaw,
          innings: inningsRaw,
        },
      },
    });

    if (cached) {
      return Response.json({
        matchId,
        cycleId: cycleIdRaw,
        innings: inningsRaw,
        highlights: cached.highlights,
        source: cached.source,
        cached: true,
      });
    }

    const balls = await db.ball.findMany({
      where: { matchId, cycleId: cycleIdRaw, innings: inningsRaw },
      orderBy: { seq: "asc" },
    });

    if (balls.length === 0) {
      throw new AppError(404, "NO_INNINGS_DATA", "No deliveries recorded for the requested innings");
    }

    const facts = computeInningsFacts(balls, {
      target: inningsRaw === 2 ? engine.target : null,
      totalOvers: 20,
    });
    const battingTeam =
      inningsRaw === engine.innings ? DEMO_TEAMS[engine.battingTeamIdx].name : "The batting side";
    const summary = buildDeterministicInningsSummary(facts, battingTeam);

    const saved = await db.matchSummary.upsert({
      where: {
        matchId_cycleId_innings: { matchId, cycleId: cycleIdRaw, innings: inningsRaw },
      },
      update: {},
      create: {
        matchId,
        cycleId: cycleIdRaw,
        innings: inningsRaw,
        highlights: summary.highlights,
        source: summary.source,
      },
    });

    return Response.json({
      matchId,
      cycleId: cycleIdRaw,
      innings: inningsRaw,
      highlights: saved.highlights,
      source: saved.source,
      cached: false,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
