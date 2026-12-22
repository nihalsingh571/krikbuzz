import type { BallEvent } from "@/lib/realtime/protocol";
import type { MatchEventBus } from "@/server/realtime/pubsub";
import {
  createInitialEngineState,
  generateNextDelivery,
  startSecondInnings,
  type EngineState,
} from "./engine";
import { DEMO_MATCH_ID, DEMO_TEAMS } from "./teams";

export type SimulatorStatus = "running" | "paused";

export interface PersistedSimulatorState {
  matchId: string;
  lastSeq: number;
  cycleId: number;
  cycleSeed: number;
  nextBallAt: Date;
  intervalMs: number;
  status: SimulatorStatus;
  engineState: EngineState;
}

export interface SimulatorCommitInput {
  nextState: PersistedSimulatorState;
  ball: BallEvent;
  inningsCompleted: boolean;
  matchCompleted: boolean;
}

/**
 * Storage contract for the durable simulator.
 * In production this runs inside a Postgres transaction with
 * `SELECT ... FOR UPDATE` on `simulator_state` plus `UNIQUE(matchId, seq)` on
 * `balls`. In tests an in-memory serializing store verifies concurrency rules.
 */
export interface SimulatorStore {
  withLock<T>(
    matchId: string,
    fn: (
      state: PersistedSimulatorState,
      commit: (input: SimulatorCommitInput) => Promise<void>,
      updateStatus: (next: PersistedSimulatorState) => Promise<void>,
    ) => Promise<T>,
  ): Promise<T>;
}

export interface AdvanceOutcome {
  advanced: boolean;
  reason?: "paused" | "not_due" | "lease_busy";
  ball?: BallEvent;
  state: PersistedSimulatorState;
}

const DEFAULT_INTERVAL_MS = 2500;
const MAX_IDLE_GAP_MS = 10_000;

/**
 * Advances the match by at most one delivery if it is running and due.
 *
 * Concurrency guarantees:
 * 1. Redis lease (`NX PX 4000`) stops multiple instances from racing unnecessarily.
 * 2. Even if the lease fails or expires mid-flight, `store.withLock` re-reads
 *    `nextBallAt` under the DB row lock so duplicate deliveries or duplicate `seq`
 *    numbers are impossible.
 * 3. Long idle gaps reset `nextBallAt` to `now` instead of creating a backfill storm.
 * 4. Commentary is generated deterministically inside the pure engine so persistence
 *    and fan-out never wait on an external LLM.
 */
export async function advanceMatchOnce(params: {
  matchId?: string;
  store: SimulatorStore;
  bus: MatchEventBus;
  holderId: string;
  now?: Date;
  force?: boolean;
  skipLease?: boolean;
  /**
   * Post-commit side effects (wicket push B1, innings summary G2). Fire-and-forget:
   * never awaited, so they can never delay persistence or fan-out.
   */
  onBallCommitted?: (ball: BallEvent) => Promise<unknown> | void;
}): Promise<AdvanceOutcome> {
  const matchId = params.matchId ?? DEMO_MATCH_ID;
  const now = params.now ?? new Date();

  if (!params.skipLease && !params.force) {
    const leased = await params.bus.tryAcquireLease(
      `krikbuzz:sim:${matchId}:lease`,
      params.holderId,
      4000,
    );
    if (!leased) {
      // Read state without advancing is unnecessary for callers; signal cleanly.
      const fallbackState = await params.store.withLock(matchId, async (s) => s);
      return { advanced: false, reason: "lease_busy", state: fallbackState };
    }
  }

  let published: BallEvent | undefined;

  const outcome = await params.store.withLock<AdvanceOutcome>(
    matchId,
    async (current, commit, updateStatus) => {
      if (!params.force && current.status !== "running") {
        return { advanced: false, reason: "paused", state: current };
      }

      if (!params.force && now.getTime() < current.nextBallAt.getTime()) {
        return { advanced: false, reason: "not_due", state: current };
      }

      // Transition cleanly from innings break or completed match into next phase.
      let engineInput = current.engineState;
      let nextCycleId = current.cycleId;
      let nextCycleSeed = current.cycleSeed;

      if (engineInput.phase === "innings_break") {
        engineInput = startSecondInnings(engineInput);
      } else if (engineInput.phase === "completed") {
        nextCycleId = current.cycleId + 1;
        nextCycleSeed = current.cycleSeed + 7919;
        engineInput = createInitialEngineState(nextCycleId, nextCycleSeed);
      }

      const seq = current.lastSeq + 1;
      const result = generateNextDelivery(engineInput, seq);

      // Avoid backfill storm after a long idle period.
      const rawNext = current.nextBallAt.getTime() + current.intervalMs;
      const clampedNext =
        now.getTime() - rawNext > MAX_IDLE_GAP_MS
          ? now.getTime() + current.intervalMs
          : Math.max(rawNext, now.getTime() + current.intervalMs);

      const ball: BallEvent = {
        type: "ball",
        seq,
        matchId,
        cycleId: nextCycleId,
        delivery: result.delivery,
        persistedAt: now.toISOString(),
      };

      const nextState: PersistedSimulatorState = {
        matchId,
        lastSeq: seq,
        cycleId: nextCycleId,
        cycleSeed: nextCycleSeed,
        nextBallAt: new Date(clampedNext),
        intervalMs: current.intervalMs || DEFAULT_INTERVAL_MS,
        status: current.status,
        engineState: result.nextState,
      };

      await commit({
        nextState,
        ball,
        inningsCompleted: result.inningsCompleted,
        matchCompleted: result.matchCompleted,
      });
      await updateStatus(nextState);
      published = ball;

      return { advanced: true, ball, state: nextState };
    },
  );

  // Publish AFTER transaction commit so subscribers never observe rolled-back balls.
  if (published) {
    await params.bus.publish(published);
    if (params.onBallCommitted) {
      const ball = published;
      void Promise.resolve()
        .then(() => params.onBallCommitted!(ball))
        .catch((err) => console.error("[simulator] post-commit hook failed", err));
    }
  }

  return outcome;
}

export function getBattingAndBowlingTeams(state: EngineState) {
  return {
    batting: DEMO_TEAMS[state.battingTeamIdx],
    bowling: DEMO_TEAMS[state.bowlingTeamIdx],
  };
}
