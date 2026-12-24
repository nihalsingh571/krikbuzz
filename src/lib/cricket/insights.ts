import type { BallEvent } from "@/lib/realtime/protocol";
import { DEMO_TEAMS, MAX_WICKETS, T20_OVERS_PER_INNINGS, type TeamRoster } from "@/server/cricket/teams";

export interface TeamProbability {
  code: string;
  name: string;
  probability: number;
  isBatting: boolean;
}

export interface NextOverProjection {
  projectedRuns: number;
  boundaryProbability: number;
  wicketRisk: number;
  sampleBalls: number;
}

export interface OverBar {
  /** 1-based over number (1..20). */
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  isHighScoring: boolean;
}

export interface MatchInsightsData {
  hasData: boolean;
  cycleId: number;
  innings: 1 | 2;
  isMatchCompleted: boolean;
  target: number | null;
  firstInningsScore: number | null;
  runsNeeded: number | null;
  ballsRemaining: number;
  winProbability: [TeamProbability, TeamProbability];
  nextOver: NextOverProjection;
  oversChart: OverBar[];
  maxOverRuns: number;
}

const HIGH_SCORING_OVER_THRESHOLD = 12;
const PAR_T20_SCORE = 165;
const TOTAL_T20_BALLS = T20_OVERS_PER_INNINGS * 6;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function resolveTeamsForInnings(
  inningsBalls: BallEvent[],
  cycleId: number,
  innings: 1 | 2,
  teams: readonly [TeamRoster, TeamRoster],
): { batting: TeamRoster; bowling: TeamRoster } {
  const sample = inningsBalls[inningsBalls.length - 1]?.delivery;
  if (sample) {
    const team0HasBatter = teams[0].batters.includes(sample.batter);
    const team1HasBatter = teams[1].batters.includes(sample.batter);
    if (team0HasBatter && !team1HasBatter) {
      return { batting: teams[0], bowling: teams[1] };
    }
    if (team1HasBatter && !team0HasBatter) {
      return { batting: teams[1], bowling: teams[0] };
    }
  }
  // Fallback derived from cycle alternation rule (engine.ts)
  const firstIdx: 0 | 1 = cycleId % 2 === 1 ? 0 : 1;
  const battingIdx: 0 | 1 = innings === 1 ? firstIdx : firstIdx === 0 ? 1 : 0;
  const bowlingIdx: 0 | 1 = battingIdx === 0 ? 1 : 0;
  return { batting: teams[battingIdx], bowling: teams[bowlingIdx] };
}

/**
 * Pure, deterministic Match Insights calculator derived strictly from live
 * persisted ball events. Zero external calls, zero invented statistics.
 *
 * All win-probability and next-over numbers are transparent heuristic estimates
 * blended with T20 cricket baselines — never presented as guaranteed outcomes.
 */
export function computeMatchInsights(
  balls: readonly BallEvent[],
  teams: readonly [TeamRoster, TeamRoster] = DEMO_TEAMS,
): MatchInsightsData | null {
  if (!Array.isArray(balls) || balls.length === 0) return null;

  // Filter valid deliveries and scope strictly to the latest cycleId.
  const valid = balls.filter(
    (b) =>
      b &&
      b.type === "ball" &&
      typeof b.seq === "number" &&
      typeof b.cycleId === "number" &&
      b.delivery &&
      (b.delivery.innings === 1 || b.delivery.innings === 2),
  );
  if (valid.length === 0) return null;

  const latestCycleId = valid.reduce((max, b) => (b.cycleId > max ? b.cycleId : max), valid[0].cycleId);
  const cycleBalls = valid
    .filter((b) => b.cycleId === latestCycleId)
    .sort((a, b) => a.seq - b.seq);

  const latestBall = cycleBalls[cycleBalls.length - 1];
  const currentInnings = latestBall.delivery.innings;

  const innings1Balls = cycleBalls.filter((b) => b.delivery.innings === 1);
  const currentInningsBalls = cycleBalls.filter((b) => b.delivery.innings === currentInnings);
  if (currentInningsBalls.length === 0) return null;

  const last = currentInningsBalls[currentInningsBalls.length - 1].delivery;
  const runs = Math.max(0, last.totalRuns);
  const wickets = clamp(last.totalWickets, 0, MAX_WICKETS);
  const legalBalls = clamp(last.legalBalls, 0, TOTAL_T20_BALLS);
  const ballsRemaining = Math.max(0, TOTAL_T20_BALLS - legalBalls);

  const firstInningsScore =
    innings1Balls.length > 0
      ? Math.max(0, innings1Balls[innings1Balls.length - 1].delivery.totalRuns)
      : null;
  const target = currentInnings === 2 && firstInningsScore !== null ? firstInningsScore + 1 : null;
  const runsNeeded = target !== null ? Math.max(0, target - runs) : null;

  const { batting, bowling } = resolveTeamsForInnings(
    currentInningsBalls,
    latestCycleId,
    currentInnings,
    teams,
  );

  // --- 1. Recent form window (up to last 18 deliveries in current innings) ---
  const recent = currentInningsBalls.slice(-18);
  const recentRuns = recent.reduce((sum, b) => sum + b.delivery.runsBat + b.delivery.runsExtra, 0);
  const recentLegal = recent.reduce((sum, b) => sum + (b.delivery.isLegal ? 1 : 0), 0);
  const recentBoundaries = recent.reduce(
    (sum, b) => sum + (b.delivery.runsBat === 4 || b.delivery.runsBat === 6 ? 1 : 0),
    0,
  );
  const recentWickets = recent.reduce((sum, b) => sum + (b.delivery.isWicket ? 1 : 0), 0);
  const recentRpo = recentLegal > 0 ? (recentRuns * 6) / recentLegal : 8.25;

  // --- 2. Win Probability Estimate (heuristic, always sums to 100%) ---
  let isMatchCompleted = false;
  let battingWinPct = 50;

  if (currentInnings === 2 && target !== null) {
    if (runs >= target) {
      isMatchCompleted = true;
      battingWinPct = 100;
    } else if (wickets >= MAX_WICKETS || ballsRemaining === 0) {
      isMatchCompleted = true;
      battingWinPct = runs === target - 1 ? 50 : 0;
    } else {
      const rrr = ((target - runs) * 6) / ballsRemaining;
      const wicketsInHand = MAX_WICKETS - wickets;
      // Base achievable T20 chase rate scales with wickets in hand and mild recent momentum
      const formWeight = Math.min(0.35, recentLegal / 24);
      const momentumBoost = (recentRpo - 8.25) * formWeight;
      const wicketFactor = (wicketsInHand - 6) * 0.55;
      const achievableRpo = 8.4 + wicketFactor + momentumBoost;
      const logistic = 1 / (1 + Math.exp((rrr - achievableRpo) * 0.42));
      battingWinPct = Math.round(clamp(logistic * 100, 3, 97));
    }
  } else {
    // 1st innings: project final score vs T20 par (165)
    const crr = legalBalls > 0 ? (runs * 6) / legalBalls : 8.25;
    const sampleWeight = Math.min(1, legalBalls / 36);
    const blendedRate = sampleWeight * (0.65 * crr + 0.35 * recentRpo) + (1 - sampleWeight) * 8.25;
    const wicketsInHand = MAX_WICKETS - wickets;
    const resourceMultiplier = 0.45 + 0.55 * (wicketsInHand / MAX_WICKETS);
    const projectedRemaining = (ballsRemaining / 6) * blendedRate * resourceMultiplier;
    const projectedTotal = runs + projectedRemaining;
    battingWinPct = Math.round(clamp(50 + (projectedTotal - PAR_T20_SCORE) * 0.85, 8, 92));
  }

  const bowlingWinPct = 100 - battingWinPct;

  // --- 3. Next-Over Predictions (blended with cricket baselines) ---
  const completedOvers = Math.floor(legalBalls / 6);
  const nextOverIdx = Math.min(T20_OVERS_PER_INNINGS - 1, completedOvers);
  const isPowerplay = nextOverIdx < 6;
  const isDeath = nextOverIdx >= 16;

  const baselineOverRuns = isDeath ? 10.2 : isPowerplay ? 8.4 : 7.6;
  const baselineBoundaryRate = isDeath ? 0.21 : isPowerplay ? 0.18 : 0.14;
  const baselineWicketRate = isDeath ? 0.068 : 0.048;

  const blend = Math.min(0.65, recent.length / 18);
  const wicketsFactor = 0.72 + 0.28 * ((MAX_WICKETS - wickets) / MAX_WICKETS);

  const projectedRuns = isMatchCompleted
    ? 0
    : Math.round(
        clamp(
          (blend * recentRpo + (1 - blend) * baselineOverRuns) * wicketsFactor,
          3.5,
          16.5,
        ) * 10,
      ) / 10;

  const perBallBoundary =
    blend * (recent.length > 0 ? recentBoundaries / recent.length : baselineBoundaryRate) +
    (1 - blend) * baselineBoundaryRate;
  const boundaryProbability = isMatchCompleted
    ? 0
    : Math.round(clamp((1 - Math.pow(1 - perBallBoundary, 6)) * 100, 15, 92));

  const perBallWicket =
    blend * (recent.length > 0 ? recentWickets / recent.length : baselineWicketRate) +
    (1 - blend) * baselineWicketRate;
  const wicketRisk = isMatchCompleted
    ? 0
    : Math.round(clamp((1 - Math.pow(1 - perBallWicket, 6)) * 100, 8, 75));

  // --- 4. Runs-per-Over Chart (current innings) ---
  const overMap = new Map<number, OverBar>();
  for (const b of currentInningsBalls) {
    const d = b.delivery;
    const overNum = d.over + 1;
    const bar = overMap.get(overNum) ?? {
      over: overNum,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      isHighScoring: false,
    };
    bar.runs += d.runsBat + d.runsExtra;
    if (d.isWicket) bar.wickets += 1;
    if (d.isLegal) bar.legalBalls += 1;
    bar.isHighScoring = bar.runs >= HIGH_SCORING_OVER_THRESHOLD;
    overMap.set(overNum, bar);
  }

  const oversChart = [...overMap.values()].sort((a, b) => a.over - b.over);
  const maxOverRuns = Math.max(12, ...oversChart.map((o) => o.runs));

  return {
    hasData: true,
    cycleId: latestCycleId,
    innings: currentInnings,
    isMatchCompleted,
    target,
    firstInningsScore,
    runsNeeded,
    ballsRemaining,
    winProbability: [
      { code: batting.code, name: batting.name, probability: battingWinPct, isBatting: true },
      { code: bowling.code, name: bowling.name, probability: bowlingWinPct, isBatting: false },
    ],
    nextOver: {
      projectedRuns,
      boundaryProbability,
      wicketRisk,
      sampleBalls: recent.length,
    },
    oversChart,
    maxOverRuns,
  };
}
