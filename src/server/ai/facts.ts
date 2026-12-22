import { calculateRequiredRunRate, calculateRunRate, formatOvers } from "@/server/cricket/scorecard";

/** Minimal ball record shape shared by Postgres queries and unit tests. */
export interface FactBall {
  seq: number;
  innings: number;
  over: number;
  ballInOver: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  runsBat: number;
  runsExtra: number;
  extraType: string | null;
  isLegal: boolean;
  isWicket: boolean;
  wicketKind: string | null;
  dismissedBatter: string | null;
  totalRuns: number;
  totalWickets: number;
  legalBalls: number;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
}

export interface BowlerStats {
  name: string;
  wickets: number;
  runsConceded: number;
  legalBalls: number;
}

export interface MatchFacts {
  innings: number;
  totalBallsRecorded: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  currentRunRate: number;
  target: number | null;
  requiredRunRate: number | null;
  extras: number;
  fours: number;
  sixes: number;
  topScorer: BatterStats | null;
  topWicketTaker: BowlerStats | null;
  lastOverRuns: { over: number; runs: number; wickets: number } | null;
  currentPartnership: { runs: number; balls: number; batters: [string, string] } | null;
  batters: BatterStats[];
  bowlers: BowlerStats[];
}

/**
 * Pure deterministic analytics computed strictly from persisted ball events.
 * The AI layer may ONLY phrase numbers returned here — never invent them.
 */
export function computeInningsFacts(
  balls: FactBall[],
  options: { target?: number | null; totalOvers?: number } = {},
): MatchFacts {
  const ordered = [...balls].sort((a, b) => a.seq - b.seq);
  const totalOvers = options.totalOvers ?? 20;
  const target = options.target ?? null;

  if (ordered.length === 0) {
    return {
      innings: 1,
      totalBallsRecorded: 0,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      overs: "0.0",
      currentRunRate: 0,
      target,
      requiredRunRate: target ? calculateRequiredRunRate(target, 0, 0, totalOvers) : null,
      extras: 0,
      fours: 0,
      sixes: 0,
      topScorer: null,
      topWicketTaker: null,
      lastOverRuns: null,
      currentPartnership: null,
      batters: [],
      bowlers: [],
    };
  }

  const last = ordered[ordered.length - 1];
  const batterMap = new Map<string, BatterStats>();
  const bowlerMap = new Map<string, BowlerStats>();
  const overMap = new Map<number, { runs: number; wickets: number; legalBalls: number }>();

  let extras = 0;
  let fours = 0;
  let sixes = 0;
  let partnershipRuns = 0;
  let partnershipBalls = 0;

  for (const b of ordered) {
    const bat = batterMap.get(b.batter) ?? { name: b.batter, runs: 0, balls: 0, fours: 0, sixes: 0 };
    bat.runs += b.runsBat;
    if (b.isLegal) bat.balls += 1;
    if (b.runsBat === 4) {
      bat.fours += 1;
      fours += 1;
    }
    if (b.runsBat === 6) {
      bat.sixes += 1;
      sixes += 1;
    }
    batterMap.set(b.batter, bat);

    const bowl = bowlerMap.get(b.bowler) ?? {
      name: b.bowler,
      wickets: 0,
      runsConceded: 0,
      legalBalls: 0,
    };
    // Byes and leg-byes do not count against the bowler's runs conceded.
    if (b.extraType !== "bye" && b.extraType !== "legbye") {
      bowl.runsConceded += b.runsBat + b.runsExtra;
    }
    if (b.isLegal) bowl.legalBalls += 1;
    if (b.isWicket && b.wicketKind !== "runout") bowl.wickets += 1;
    bowlerMap.set(b.bowler, bowl);

    extras += b.runsExtra;

    const overEntry = overMap.get(b.over) ?? { runs: 0, wickets: 0, legalBalls: 0 };
    overEntry.runs += b.runsBat + b.runsExtra;
    if (b.isWicket) overEntry.wickets += 1;
    if (b.isLegal) overEntry.legalBalls += 1;
    overMap.set(b.over, overEntry);

    if (b.isWicket) {
      partnershipRuns = 0;
      partnershipBalls = 0;
    } else {
      partnershipRuns += b.runsBat + b.runsExtra;
      if (b.isLegal) partnershipBalls += 1;
    }
  }

  const batters = [...batterMap.values()].sort(
    (a, b) => b.runs - a.runs || a.balls - b.balls || a.name.localeCompare(b.name),
  );
  const bowlers = [...bowlerMap.values()].sort(
    (a, b) =>
      b.wickets - a.wickets ||
      a.runsConceded - b.runsConceded ||
      a.name.localeCompare(b.name),
  );

  // Pick the most recent completed over if one exists; otherwise the current in-progress over.
  const overNumbers = [...overMap.keys()].sort((a, b) => a - b);
  let lastOverRuns: MatchFacts["lastOverRuns"] = null;
  for (let i = overNumbers.length - 1; i >= 0; i--) {
    const overNo = overNumbers[i];
    const stats = overMap.get(overNo)!;
    if (stats.legalBalls >= 6 || i === overNumbers.length - 1) {
      if (stats.legalBalls >= 6 || overNumbers.length === 1) {
        lastOverRuns = {
          over: overNo + 1, // 1-based for display
          runs: stats.runs,
          wickets: stats.wickets,
        };
        break;
      }
    }
  }

  const currentRunRate = calculateRunRate(last.totalRuns, last.legalBalls);
  const requiredRunRate =
    target !== null ? calculateRequiredRunRate(target, last.totalRuns, last.legalBalls, totalOvers) : null;

  return {
    innings: last.innings,
    totalBallsRecorded: ordered.length,
    runs: last.totalRuns,
    wickets: last.totalWickets,
    legalBalls: last.legalBalls,
    overs: formatOvers(last.legalBalls),
    currentRunRate,
    target,
    requiredRunRate,
    extras,
    fours,
    sixes,
    topScorer: batters[0] ?? null,
    topWicketTaker: bowlers.some((b) => b.wickets > 0) ? bowlers[0] : null,
    lastOverRuns,
    currentPartnership: {
      runs: partnershipRuns,
      balls: partnershipBalls,
      batters: [last.batter, last.nonStriker],
    },
    batters,
    bowlers,
  };
}
