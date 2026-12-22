import { getDb } from "@/server/db";
import { errorResponse } from "@/server/errors";
import { calculateRunRate, formatOvers } from "@/server/cricket/scorecard";
import type { EngineState } from "@/server/cricket/engine";
import { DEMO_TEAMS } from "@/server/cricket/teams";

export const dynamic = "force-dynamic";

/**
 * GET /api/matches
 * Returns all matches with their current derived scoreboard summary.
 */
export async function GET() {
  try {
    const db = getDb();
    const matches = await db.match.findMany({
      include: { simulatorState: true },
      orderBy: { createdAt: "asc" },
    });

    const data = matches.map((m) => {
      const sim = m.simulatorState;
      const engine = sim?.engineState as EngineState | undefined;
      return {
        id: m.id,
        title: m.title,
        venue: m.venue,
        teamA: m.teamA,
        teamACode: m.teamACode,
        teamB: m.teamB,
        teamBCode: m.teamBCode,
        oversLimit: m.overs,
        status: m.status,
        lastSeq: sim?.lastSeq ?? 0,
        cycleId: sim?.cycleId ?? 1,
        simulatorStatus: sim?.status ?? "paused",
        score: engine
          ? {
              innings: engine.innings,
              battingTeam: DEMO_TEAMS[engine.battingTeamIdx].code,
              bowlingTeam: DEMO_TEAMS[engine.bowlingTeamIdx].code,
              runs: engine.totalRuns,
              wickets: engine.totalWickets,
              legalBalls: engine.legalBalls,
              overs: formatOvers(engine.legalBalls),
              runRate: calculateRunRate(engine.totalRuns, engine.legalBalls),
              target: engine.target,
              phase: engine.phase,
              result: engine.result,
            }
          : null,
      };
    });

    return Response.json({ matches: data }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
