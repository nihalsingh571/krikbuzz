import type { PredictionBucketInput } from "@/lib/validation/match";
import type { EngineState } from "@/server/cricket/engine";
import { bucketForRuns, scorePrediction } from "@/server/cricket/scorecard";

/** Maps wire bucket strings to Prisma enum member names. */
export type PrismaBucket = "B_0_5" | "B_6_10" | "B_11_P";

export function toPrismaBucket(bucket: PredictionBucketInput): PrismaBucket {
  if (bucket === "0-5") return "B_0_5";
  if (bucket === "6-10") return "B_6_10";
  return "B_11_P";
}

export function fromPrismaBucket(bucket: PrismaBucket): PredictionBucketInput {
  if (bucket === "B_0_5") return "0-5";
  if (bucket === "B_6_10") return "6-10";
  return "11+";
}

/**
 * Checks whether a prediction for `(innings, targetOver)` (1-based over number)
 * is currently open.
 *
 * Rule (M4):
 * - During innings `I`, while current 1-based over is `currentOver = floor(legalBalls/6) + 1`,
 *   predictions are open strictly for `targetOver === currentOver + 1` (the next over).
 * - Before the very first ball of innings 1 (legalBalls === 0), over 1 is also open
 *   so early fans can predict immediately.
 * - Once the target over begins, it is locked.
 */
export function evaluatePredictionWindow(
  engine: Pick<EngineState, "innings" | "legalBalls" | "phase">,
  targetInnings: 1 | 2,
  targetOver: number,
): { open: boolean; reason?: string } {
  if (engine.phase === "completed") {
    return { open: false, reason: "Match is completed; predictions are closed." };
  }
  if (targetInnings !== engine.innings) {
    return {
      open: false,
      reason: `Only innings ${engine.innings} is currently open for predictions.`,
    };
  }
  if (engine.legalBalls === 0 && targetOver === 1) {
    return { open: true };
  }
  const currentOver = Math.floor(engine.legalBalls / 6) + 1;
  const openOver = currentOver + 1;
  if (targetOver < openOver) {
    return {
      open: false,
      reason: `Over ${targetOver} has already started and is locked.`,
    };
  }
  if (targetOver > openOver) {
    return {
      open: false,
      reason: `Predictions are only open for the next over (over ${openOver}).`,
    };
  }
  return { open: true };
}

export function computePredictionScore(
  predicted: PredictionBucketInput,
  actualRuns: number,
) {
  const actualBucket = bucketForRuns(actualRuns);
  return {
    actualRuns,
    actualBucket: toPrismaBucket(actualBucket),
    actualBucketLabel: actualBucket,
    points: scorePrediction(predicted, actualRuns),
  };
}
