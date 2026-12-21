/**
 * Pure cricket formatting and rate helpers shared by server and client.
 */

export function formatOvers(legalBalls: number): string {
  const completed = Math.floor(legalBalls / 6);
  const balls = legalBalls % 6;
  return `${completed}.${balls}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Math.round(((runs * 6) / legalBalls) * 100) / 100;
}

export function calculateRequiredRunRate(
  target: number,
  currentRuns: number,
  legalBalls: number,
  totalOvers = 20,
): number | null {
  const runsNeeded = target - currentRuns;
  if (runsNeeded <= 0) return 0;
  const ballsLeft = totalOvers * 6 - legalBalls;
  if (ballsLeft <= 0) return null;
  return Math.round(((runsNeeded * 6) / ballsLeft) * 100) / 100;
}

export type PredictionBucket = "0-5" | "6-10" | "11+";

export const BUCKET_ORDER: readonly PredictionBucket[] = ["0-5", "6-10", "11+"];

export function bucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

/**
 * Mandatory prediction scoring rule:
 * - Exact bucket: 10 points
 * - Adjacent bucket: 3 points
 * - Otherwise: 0 points
 */
export function scorePrediction(predicted: PredictionBucket, actualRuns: number): number {
  const actual = bucketForRuns(actualRuns);
  if (predicted === actual) return 10;
  const dist = Math.abs(BUCKET_ORDER.indexOf(predicted) - BUCKET_ORDER.indexOf(actual));
  return dist === 1 ? 3 : 0;
}
