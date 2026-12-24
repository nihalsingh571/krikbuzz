import { describe, expect, it } from "vitest";
import type { BallEvent } from "@/lib/realtime/protocol";
import { computeMatchInsights } from "@/lib/cricket/insights";
import { createInitialEngineState, generateNextDelivery, startSecondInnings } from "@/server/cricket/engine";
import type { TeamRoster } from "@/server/cricket/teams";

function simulateBalls(cycleId: number, seed: number, count: number, startSeq = 1): BallEvent[] {
  let state = createInitialEngineState(cycleId, seed);
  const events: BallEvent[] = [];
  let seq = startSeq;

  for (let i = 0; i < count; i++) {
    if (state.phase === "innings_break") {
      state = startSecondInnings(state);
    } else if (state.phase === "completed") {
      break;
    }
    const res = generateNextDelivery(state, seq);
    events.push({
      type: "ball",
      seq,
      matchId: "demo",
      cycleId,
      delivery: res.delivery,
      persistedAt: new Date(1_700_000_000_000 + seq * 2500).toISOString(),
    });
    state = res.nextState;
    seq += 1;
  }
  return events;
}

function customBall(overrides: Partial<BallEvent["delivery"]> & { seq: number; cycleId?: number }): BallEvent {
  return {
    type: "ball",
    seq: overrides.seq,
    matchId: "demo",
    cycleId: overrides.cycleId ?? 1,
    persistedAt: new Date(1_700_000_000_000 + overrides.seq * 2500).toISOString(),
    delivery: {
      innings: overrides.innings ?? 1,
      over: overrides.over ?? 0,
      ballInOver: overrides.ballInOver ?? 1,
      batter: overrides.batter ?? "A. Sharma",
      nonStriker: overrides.nonStriker ?? "R. Iyer",
      bowler: overrides.bowler ?? "B. Kumar",
      runsBat: overrides.runsBat ?? 1,
      runsExtra: overrides.runsExtra ?? 0,
      extraType: overrides.extraType ?? null,
      isLegal: overrides.isLegal ?? true,
      isWicket: overrides.isWicket ?? false,
      wicketKind: overrides.wicketKind ?? null,
      dismissedBatter: overrides.dismissedBatter ?? null,
      totalRuns: overrides.totalRuns ?? 1,
      totalWickets: overrides.totalWickets ?? 0,
      legalBalls: overrides.legalBalls ?? 1,
      commentary: "Single.",
    },
  };
}

describe("Match Insights engine", () => {
  it("handles empty and malformed streams safely", () => {
    expect(computeMatchInsights([])).toBeNull();
    expect(computeMatchInsights([null as unknown as BallEvent])).toBeNull();
  });

  it("computes balanced first-innings win probability, blended next-over projections, and over chart", () => {
    // 1 over: 14 runs (high scoring >=12) + 1 wicket
    const over1: BallEvent[] = [
      customBall({ seq: 1, over: 0, ballInOver: 1, runsBat: 4, totalRuns: 4, legalBalls: 1 }),
      customBall({ seq: 2, over: 0, ballInOver: 2, runsBat: 6, totalRuns: 10, legalBalls: 2 }),
      customBall({ seq: 3, over: 0, ballInOver: 3, runsBat: 0, isWicket: true, wicketKind: "bowled", totalRuns: 10, totalWickets: 1, legalBalls: 3 }),
      customBall({ seq: 4, over: 0, ballInOver: 4, runsBat: 2, totalRuns: 12, legalBalls: 4 }),
      customBall({ seq: 5, over: 0, ballInOver: 5, runsBat: 1, totalRuns: 13, legalBalls: 5 }),
      customBall({ seq: 6, over: 0, ballInOver: 6, runsBat: 1, totalRuns: 14, legalBalls: 6 }),
    ];

    const insights = computeMatchInsights(over1)!;
    expect(insights).not.toBeNull();
    expect(insights.innings).toBe(1);
    expect(insights.target).toBeNull();
    expect(insights.winProbability[0].probability + insights.winProbability[1].probability).toBe(100);
    // Early over blending prevents extreme 0% or 100% predictions
    expect(insights.nextOver.projectedRuns).toBeGreaterThan(4);
    expect(insights.nextOver.projectedRuns).toBeLessThan(16);
    expect(insights.nextOver.boundaryProbability).toBeGreaterThanOrEqual(15);
    expect(insights.nextOver.boundaryProbability).toBeLessThanOrEqual(92);
    expect(insights.nextOver.wicketRisk).toBeGreaterThanOrEqual(8);
    expect(insights.nextOver.wicketRisk).toBeLessThanOrEqual(75);
    // Over chart highlights >=12 as high scoring and tracks wicket count
    expect(insights.oversChart).toEqual([
      { over: 1, runs: 14, wickets: 1, legalBalls: 6, isHighScoring: true },
    ]);
  });

  it("identifies batting/bowling teams dynamically from rosters rather than assuming fixed demo positions", () => {
    const customTeams: readonly [TeamRoster, TeamRoster] = [
      { code: "CHE", name: "Chennai Chargers", batters: ["M. Dhoni", "R. Gaikwad"], bowlers: ["R. Jadeja"] },
      { code: "DEL", name: "Delhi Daredevils", batters: ["R. Pant", "D. Warner"], bowlers: ["A. Patel"] },
    ];
    // Delhi batting first despite odd cycleId!
    const balls = [
      customBall({ seq: 1, cycleId: 1, batter: "R. Pant", nonStriker: "D. Warner", bowler: "R. Jadeja", totalRuns: 6, runsBat: 6 }),
    ];
    const insights = computeMatchInsights(balls, customTeams)!;
    expect(insights.winProbability[0].code).toBe("DEL");
    expect(insights.winProbability[0].isBatting).toBe(true);
    expect(insights.winProbability[1].code).toBe("CHE");
    expect(insights.winProbability[1].isBatting).toBe(false);
  });

  it("uses first innings score for second-innings chase and handles match completion, defense, and ties", () => {
    const firstInningsEnd = customBall({
      seq: 120,
      innings: 1,
      over: 19,
      ballInOver: 6,
      totalRuns: 150,
      totalWickets: 6,
      legalBalls: 120,
    });

    // Mid-chase: need 71 off 60 balls -> target 151
    const midChase = [
      firstInningsEnd,
      customBall({
        seq: 180,
        innings: 2,
        over: 9,
        ballInOver: 6,
        batter: "K. Gowda",
        bowler: "M. Khan",
        totalRuns: 80,
        totalWickets: 2,
        legalBalls: 60,
      }),
    ];
    const mid = computeMatchInsights(midChase)!;
    expect(mid.innings).toBe(2);
    expect(mid.firstInningsScore).toBe(150);
    expect(mid.target).toBe(151);
    expect(mid.runsNeeded).toBe(71);
    expect(mid.ballsRemaining).toBe(60);
    expect(mid.isMatchCompleted).toBe(false);
    expect(mid.winProbability[0].probability + mid.winProbability[1].probability).toBe(100);
    // Comfortable chase (80/2 chasing 151) should favour batting team
    expect(mid.winProbability[0].probability).toBeGreaterThan(50);

    // Chase completed (151 reached)
    const chased = computeMatchInsights([
      firstInningsEnd,
      customBall({ seq: 210, innings: 2, over: 18, ballInOver: 2, batter: "K. Gowda", totalRuns: 151, totalWickets: 4, legalBalls: 110 }),
    ])!;
    expect(chased.isMatchCompleted).toBe(true);
    expect(chased.winProbability[0].probability).toBe(100);
    expect(chased.winProbability[1].probability).toBe(0);
    expect(chased.nextOver.projectedRuns).toBe(0);

    // Defended (all out short of target)
    const defended = computeMatchInsights([
      firstInningsEnd,
      customBall({ seq: 211, innings: 2, over: 17, ballInOver: 4, batter: "K. Gowda", isWicket: true, totalRuns: 140, totalWickets: 10, legalBalls: 106 }),
    ])!;
    expect(defended.isMatchCompleted).toBe(true);
    expect(defended.winProbability[0].probability).toBe(0);
    expect(defended.winProbability[1].probability).toBe(100);

    // Tie at 150 after 20 overs
    const tied = computeMatchInsights([
      firstInningsEnd,
      customBall({ seq: 240, innings: 2, over: 19, ballInOver: 6, batter: "K. Gowda", totalRuns: 150, totalWickets: 8, legalBalls: 120 }),
    ])!;
    expect(tied.isMatchCompleted).toBe(true);
    expect(tied.winProbability[0].probability).toBe(50);
    expect(tied.winProbability[1].probability).toBe(50);
  });

  it("scopes strictly to the latest cycle when a new demo cycle starts", () => {
    const cycle1 = simulateBalls(1, 100, 18, 1);
    const cycle2 = simulateBalls(2, 200, 6, 19);
    const combined = [...cycle1, ...cycle2];

    const insights = computeMatchInsights(combined)!;
    expect(insights.cycleId).toBe(2);
    expect(insights.innings).toBe(1);
    // Cycle 2 has Bengaluru batting first (alternation rule) and only 1-2 overs
    expect(insights.winProbability[0].code).toBe("BLR");
    expect(insights.oversChart.length).toBeLessThanOrEqual(2);
    expect(insights.winProbability[0].probability + insights.winProbability[1].probability).toBe(100);
  });
});
