import { describe, expect, it } from "vitest";
import type { BallEvent } from "@/lib/realtime/protocol";
import { createInitialEngineState } from "@/server/cricket/engine";
import {
  advanceMatchOnce,
  type PersistedSimulatorState,
  type SimulatorStore,
} from "@/server/cricket/simulator";
import { MatchHub } from "@/server/realtime/hub";
import { LocalEventBus } from "@/server/realtime/pubsub";

class InMemoryLockedStore implements SimulatorStore {
  state: PersistedSimulatorState;
  balls: BallEvent[] = [];
  private lockQueue: Promise<unknown> = Promise.resolve();

  constructor(initial: PersistedSimulatorState) {
    this.state = initial;
  }

  async withLock<T>(
    _matchId: string,
    fn: (
      state: PersistedSimulatorState,
      commit: (input: { nextState: PersistedSimulatorState; ball: BallEvent }) => Promise<void>,
      updateStatus: (next: PersistedSimulatorState) => Promise<void>,
    ) => Promise<T>,
  ): Promise<T> {
    // Serializes concurrent callers exactly like Postgres `SELECT ... FOR UPDATE`.
    const run = this.lockQueue.then(async () => {
      return fn(
        this.state,
        async ({ nextState, ball }) => {
          if (this.balls.some((b) => b.seq === ball.seq)) {
            throw new Error(`UNIQUE constraint violation: duplicate seq ${ball.seq}`);
          }
          this.balls.push(ball);
          this.state = nextState;
        },
        async (next) => {
          this.state = next;
        },
      );
    });
    this.lockQueue = run.catch(() => {});
    return run;
  }
}

describe("durable simulator concurrency & lifecycle", () => {
  it("prevents duplicate deliveries when 20 concurrent invocations race for the same tick", async () => {
    const start = new Date("2026-12-22T00:00:00.000Z");
    const store = new InMemoryLockedStore({
      matchId: "demo",
      lastSeq: 0,
      cycleId: 1,
      cycleSeed: 42,
      nextBallAt: start,
      intervalMs: 2500,
      status: "running",
      engineState: createInitialEngineState(1, 42),
    });
    const hub = new MatchHub();
    const bus = new LocalEventBus(hub);
    const publishedSeqs: number[] = [];
    await bus.subscribe("demo", (e) => {
      if (e.type === "ball") publishedSeqs.push(e.seq);
    });

    // Skip Redis lease to prove the DB row lock alone prevents duplicates even under split-brain.
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        advanceMatchOnce({
          store,
          bus,
          holderId: `inst-${i}`,
          now: start,
          skipLease: true,
        }),
      ),
    );

    const winners = results.filter((r) => r.advanced);
    expect(winners).toHaveLength(1);
    expect(store.balls).toHaveLength(1);
    expect(store.balls[0].seq).toBe(1);
    expect(publishedSeqs).toEqual([1]);
  });

  it("loops across innings and demo cycles while seq strictly increases and never resets", async () => {
    const store = new InMemoryLockedStore({
      matchId: "demo",
      lastSeq: 0,
      cycleId: 1,
      cycleSeed: 1001,
      nextBallAt: new Date(0),
      intervalMs: 2500,
      status: "running",
      engineState: createInitialEngineState(1, 1001),
    });
    const bus = new LocalEventBus(new MatchHub());

    let seenInnings2 = false;
    let seenCycle2 = false;
    for (let i = 0; i < 400; i++) {
      const res = await advanceMatchOnce({
        store,
        bus,
        holderId: "test",
        force: true,
      });
      expect(res.advanced).toBe(true);
      if (res.ball?.delivery.innings === 2) seenInnings2 = true;
      if (res.ball?.cycleId === 2) {
        seenCycle2 = true;
        break;
      }
    }

    expect(seenInnings2).toBe(true);
    expect(seenCycle2).toBe(true);
    // Verify strictly increasing seq with zero gaps or resets across cycle boundary.
    const seqs = store.balls.map((b) => b.seq);
    expect(seqs).toEqual(Array.from({ length: seqs.length }, (_, i) => i + 1));
  });

  it("respects paused state and avoids backfill storms after long idle gaps", async () => {
    const store = new InMemoryLockedStore({
      matchId: "demo",
      lastSeq: 5,
      cycleId: 1,
      cycleSeed: 77,
      nextBallAt: new Date("2026-01-01T00:00:00.000Z"),
      intervalMs: 2500,
      status: "paused",
      engineState: createInitialEngineState(1, 77),
    });
    const bus = new LocalEventBus(new MatchHub());

    const paused = await advanceMatchOnce({
      store,
      bus,
      holderId: "a",
      now: new Date("2026-12-22T00:00:00.000Z"),
    });
    expect(paused.advanced).toBe(false);
    expect(paused.reason).toBe("paused");

    // Unpause after a huge idle gap — nextBallAt must clamp near `now`, not stay in January.
    store.state.status = "running";
    const now = new Date("2026-12-22T00:00:00.000Z");
    const resumed = await advanceMatchOnce({ store, bus, holderId: "a", now });
    expect(resumed.advanced).toBe(true);
    expect(resumed.state.nextBallAt.getTime()).toBe(now.getTime() + 2500);
  });
});
