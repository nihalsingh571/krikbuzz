import { describe, expect, it } from "vitest";
import {
  createInitialEngineState,
  generateNextDelivery,
  startSecondInnings,
} from "@/server/cricket/engine";
import {
  bucketForRuns,
  calculateRequiredRunRate,
  calculateRunRate,
  formatOvers,
  scorePrediction,
} from "@/server/cricket/scorecard";
import { MAX_WICKETS, T20_OVERS_PER_INNINGS } from "@/server/cricket/teams";

function simulateInnings(cycleId: number, seed: number, maxDeliveries = 300) {
  let state = createInitialEngineState(cycleId, seed);
  let seq = 1;
  const deliveries = [];
  for (let i = 0; i < maxDeliveries; i++) {
    const res = generateNextDelivery(state, seq++);
    deliveries.push(res.delivery);
    state = res.nextState;
    if (res.inningsCompleted) break;
  }
  return { deliveries, state };
}

describe("deterministic T20 cricket engine", () => {
  it("produces identical deliveries for the same (cycleId, seed, seq)", () => {
    const a = simulateInnings(1, 123456);
    const b = simulateInnings(1, 123456);
    expect(a.deliveries).toEqual(b.deliveries);
    expect(a.state).toEqual(b.state);
  });

  it("produces different matches for different seeds", () => {
    const a = simulateInnings(1, 11111);
    const b = simulateInnings(1, 22222);
    expect(a.deliveries.map((d) => d.commentary)).not.toEqual(
      b.deliveries.map((d) => d.commentary),
    );
  });

  it("maintains valid invariants across both innings", () => {
    const first = simulateInnings(1, 99999);
    expect(first.state.phase).toBe("innings_break");
    expect(first.state.legalBalls).toBeLessThanOrEqual(T20_OVERS_PER_INNINGS * 6);
    expect(first.state.totalWickets).toBeLessThanOrEqual(MAX_WICKETS);

    // Every delivery tracks running totals monotonically and only advances legalBalls when legal.
    let expectedRuns = 0;
    let expectedWickets = 0;
    let expectedLegal = 0;
    for (const d of first.deliveries) {
      expectedRuns += d.runsBat + d.runsExtra;
      if (d.isWicket) expectedWickets += 1;
      if (d.isLegal) expectedLegal += 1;
      expect(d.totalRuns).toBe(expectedRuns);
      expect(d.totalWickets).toBe(expectedWickets);
      expect(d.legalBalls).toBe(expectedLegal);
      expect(d.commentary.length).toBeGreaterThan(5);
      if (d.extraType === "wide" || d.extraType === "noball") {
        expect(d.isLegal).toBe(false);
      } else {
        expect(d.isLegal).toBe(true);
      }
      expect(d.ballInOver).toBeGreaterThanOrEqual(0);
      expect(d.ballInOver).toBeLessThanOrEqual(6);
    }

    // Play second innings to completion.
    let state = startSecondInnings(first.state);
    expect(state.target).toBe(first.state.totalRuns + 1);
    let seq = first.deliveries.length + 1;
    let completed = false;
    for (let i = 0; i < 300; i++) {
      const res = generateNextDelivery(state, seq++);
      state = res.nextState;
      if (res.matchCompleted) {
        completed = true;
        break;
      }
    }
    expect(completed).toBe(true);
    expect(state.phase).toBe("completed");
    expect(state.result).toBeTruthy();
  });

  it("never allows a non-runout wicket on a free hit", () => {
    // Check across several seeds whenever a no-ball occurs.
    for (const seed of [1, 7, 42, 123, 999, 2026]) {
      let state = createInitialEngineState(1, seed);
      for (let seq = 1; seq <= 150; seq++) {
        const wasFreeHit = state.freeHit;
        const res = generateNextDelivery(state, seq);
        if (wasFreeHit && res.delivery.isWicket) {
          expect(res.delivery.wicketKind).toBe("runout");
        }
        state = res.nextState;
        if (res.inningsCompleted) break;
      }
    }
  });
});

describe("scorecard & prediction scoring helpers", () => {
  it("formats legal overs correctly", () => {
    expect(formatOvers(0)).toBe("0.0");
    expect(formatOvers(5)).toBe("0.5");
    expect(formatOvers(6)).toBe("1.0");
    expect(formatOvers(119)).toBe("19.5");
    expect(formatOvers(120)).toBe("20.0");
  });

  it("calculates current and required run rates", () => {
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(60, 30)).toBe(12);
    expect(calculateRequiredRunRate(181, 100, 60, 20)).toBe(8.1);
    expect(calculateRequiredRunRate(100, 100, 60, 20)).toBe(0);
    expect(calculateRequiredRunRate(150, 100, 120, 20)).toBeNull();
  });

  it("scores predictions with 10 / 3 / 0 rules", () => {
    expect(bucketForRuns(0)).toBe("0-5");
    expect(bucketForRuns(5)).toBe("0-5");
    expect(bucketForRuns(6)).toBe("6-10");
    expect(bucketForRuns(10)).toBe("6-10");
    expect(bucketForRuns(11)).toBe("11+");

    expect(scorePrediction("0-5", 3)).toBe(10);
    expect(scorePrediction("6-10", 8)).toBe(10);
    expect(scorePrediction("11+", 16)).toBe(10);

    // Adjacent buckets earn 3
    expect(scorePrediction("0-5", 7)).toBe(3);
    expect(scorePrediction("6-10", 4)).toBe(3);
    expect(scorePrediction("6-10", 14)).toBe(3);
    expect(scorePrediction("11+", 8)).toBe(3);

    // Non-adjacent buckets earn 0
    expect(scorePrediction("0-5", 12)).toBe(0);
    expect(scorePrediction("11+", 2)).toBe(0);
  });
});
