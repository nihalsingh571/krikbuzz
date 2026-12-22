import type { Prisma } from "@prisma/client";
import type { BallEvent, ExtraType, WicketKind } from "@/lib/realtime/protocol";
import { getDb } from "@/server/db";
import { computePredictionScore, fromPrismaBucket } from "@/server/predictions/service";
import type { BallHistory } from "@/server/realtime/socket-session";
import type { EngineState } from "./engine";
import type {
  PersistedSimulatorState,
  SimulatorCommitInput,
  SimulatorStatus,
  SimulatorStore,
} from "./simulator";
import { DEMO_TEAMS } from "./teams";

/**
 * Pure helper to determine whether a delivery just completed a legal over
 * (returning the 1-based over number to score) or null if the over is still in progress.
 */
export function completedOverNumber(delivery: {
  isLegal: boolean;
  legalBalls: number;
  over: number;
}): number | null {
  if (!delivery.isLegal || delivery.legalBalls <= 0 || delivery.legalBalls % 6 !== 0) {
    return null;
  }
  return delivery.over + 1; // 1-based over number matching Prediction.over
}

/**
 * PostgreSQL BallHistory backed by Prisma (`balls WHERE matchId AND seq > since ORDER BY seq ASC`).
 */
export class PrismaBallHistory implements BallHistory {
  async ballsSince(matchId: string, since: number): Promise<BallEvent[]> {
    const db = getDb();
    const rows = await db.ball.findMany({
      where: { matchId, seq: { gt: since } },
      orderBy: { seq: "asc" },
    });
    return rows.map((b) => ({
      type: "ball",
      seq: b.seq,
      matchId: b.matchId,
      cycleId: b.cycleId,
      persistedAt: b.createdAt.toISOString(),
      delivery: {
        innings: b.innings as 1 | 2,
        over: b.over,
        ballInOver: b.ballInOver,
        batter: b.batter,
        nonStriker: b.nonStriker,
        bowler: b.bowler,
        runsBat: b.runsBat,
        runsExtra: b.runsExtra,
        extraType: (b.extraType as ExtraType | null) ?? null,
        isLegal: b.isLegal,
        isWicket: b.isWicket,
        wicketKind: (b.wicketKind as WicketKind | null) ?? null,
        dismissedBatter: b.dismissedBatter,
        totalRuns: b.totalRuns,
        totalWickets: b.totalWickets,
        legalBalls: b.legalBalls,
        commentary: b.commentary,
      },
    }));
  }
}

interface LockedSimRow {
  matchId: string;
  lastSeq: number;
  cycleId: number;
  cycleSeed: number;
  nextBallAt: Date;
  intervalMs: number;
  status: string;
  engineState: unknown;
}

/**
 * Durable PostgreSQL SimulatorStore.
 *
 * Acquires a row-level lock (`SELECT ... FOR UPDATE`) on `simulator_state`
 * inside a single Prisma transaction so concurrent serverless invocations can
 * never generate duplicate `seq` numbers or duplicate balls.
 *
 * Inside the same transaction:
 * 1. Persists the new `Ball` row (`UNIQUE(matchId, seq)`).
 * 2. Upserts the `Innings` aggregate row.
 * 3. Updates `SimulatorState` and `Match.status`.
 * 4. When a legal over completes, scores all unscored `Prediction` rows for
 *    `(matchId, cycleId, innings, over)` using the `10 / 3 / 0` rule.
 */
export class PrismaSimulatorStore implements SimulatorStore {
  async withLock<T>(
    matchId: string,
    fn: (
      state: PersistedSimulatorState,
      commit: (input: SimulatorCommitInput) => Promise<void>,
      updateStatus: (next: PersistedSimulatorState) => Promise<void>,
    ) => Promise<T>,
  ): Promise<T> {
    const db = getDb();
    return db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<LockedSimRow[]>`
        SELECT "matchId", "lastSeq", "cycleId", "cycleSeed", "nextBallAt", "intervalMs", "status", "engineState"
        FROM "simulator_state"
        WHERE "matchId" = ${matchId}
        FOR UPDATE
      `;
      if (rows.length === 0) {
        throw new Error(`SimulatorState row not found for match '${matchId}'`);
      }

      const row = rows[0];
      const current: PersistedSimulatorState = {
        matchId: row.matchId,
        lastSeq: row.lastSeq,
        cycleId: row.cycleId,
        cycleSeed: row.cycleSeed,
        nextBallAt: new Date(row.nextBallAt),
        intervalMs: row.intervalMs,
        status: (row.status === "paused" ? "paused" : "running") as SimulatorStatus,
        engineState: row.engineState as EngineState,
      };

      const commit = async (input: SimulatorCommitInput) => {
        const d = input.ball.delivery;
        await tx.ball.create({
          data: {
            matchId: input.ball.matchId,
            seq: input.ball.seq,
            cycleId: input.ball.cycleId,
            innings: d.innings,
            over: d.over,
            ballInOver: d.ballInOver,
            batter: d.batter,
            nonStriker: d.nonStriker,
            bowler: d.bowler,
            runsBat: d.runsBat,
            runsExtra: d.runsExtra,
            extraType: d.extraType,
            isLegal: d.isLegal,
            isWicket: d.isWicket,
            wicketKind: d.wicketKind,
            dismissedBatter: d.dismissedBatter,
            totalRuns: d.totalRuns,
            totalWickets: d.totalWickets,
            legalBalls: d.legalBalls,
            commentary: d.commentary,
            createdAt: new Date(input.ball.persistedAt),
          },
        });

        const nextEngine = input.nextState.engineState;
        await tx.innings.upsert({
          where: {
            matchId_cycleId_number: {
              matchId,
              cycleId: input.ball.cycleId,
              number: d.innings,
            },
          },
          update: {
            runs: d.totalRuns,
            wickets: d.totalWickets,
            legalBalls: d.legalBalls,
            completed: input.inningsCompleted,
          },
          create: {
            matchId,
            cycleId: input.ball.cycleId,
            number: d.innings,
            battingTeam: DEMO_TEAMS[nextEngine.battingTeamIdx].name,
            bowlingTeam: DEMO_TEAMS[nextEngine.bowlingTeamIdx].name,
            runs: d.totalRuns,
            wickets: d.totalWickets,
            legalBalls: d.legalBalls,
            target: nextEngine.target,
            completed: input.inningsCompleted,
          },
        });

        // Automatically score predictions when an over completes.
        const finishedOver = completedOverNumber(d);
        if (finishedOver !== null) {
          await scorePredictionsInTx(tx, {
            matchId,
            cycleId: input.ball.cycleId,
            innings: d.innings,
            overZeroBased: d.over,
            overOneBased: finishedOver,
          });
        }
      };

      const updateStatus = async (next: PersistedSimulatorState) => {
        await tx.simulatorState.update({
          where: { matchId },
          data: {
            lastSeq: next.lastSeq,
            cycleId: next.cycleId,
            cycleSeed: next.cycleSeed,
            nextBallAt: next.nextBallAt,
            intervalMs: next.intervalMs,
            status: next.status,
            engineState: next.engineState as unknown as Prisma.InputJsonValue,
          },
        });
      };

      return fn(current, commit, updateStatus);
    });
  }
}

async function scorePredictionsInTx(
  tx: Prisma.TransactionClient,
  params: {
    matchId: string;
    cycleId: number;
    innings: number;
    overZeroBased: number;
    overOneBased: number;
  },
): Promise<void> {
  const overBalls = await tx.ball.findMany({
    where: {
      matchId: params.matchId,
      cycleId: params.cycleId,
      innings: params.innings,
      over: params.overZeroBased,
    },
    select: { runsBat: true, runsExtra: true },
  });
  const actualRuns = overBalls.reduce((sum, b) => sum + b.runsBat + b.runsExtra, 0);

  const pending = await tx.prediction.findMany({
    where: {
      matchId: params.matchId,
      cycleId: params.cycleId,
      innings: params.innings,
      over: params.overOneBased,
      result: { is: null },
    },
    select: { id: true, bucket: true },
  });

  for (const pred of pending) {
    const scored = computePredictionScore(fromPrismaBucket(pred.bucket), actualRuns);
    await tx.predictionResult.create({
      data: {
        predictionId: pred.id,
        actualRuns: scored.actualRuns,
        actualBucket: scored.actualBucket,
        points: scored.points,
      },
    });
  }
}
