import { describe, expect, it } from "vitest";
import { EventEmitter } from "node:events";
import type { BallEvent, MatchEvent, ServerMessage } from "@/lib/realtime/protocol";
import { MatchHub } from "@/server/realtime/hub";
import { LocalEventBus, type MatchEventBus } from "@/server/realtime/pubsub";
import { runMatchSession, type BallHistory } from "@/server/realtime/socket-session";

function makeBall(seq: number, matchId = "demo"): BallEvent {
  return {
    type: "ball",
    seq,
    matchId,
    cycleId: 1,
    persistedAt: new Date().toISOString(),
    delivery: {
      innings: 1,
      over: Math.floor((seq - 1) / 6),
      ballInOver: ((seq - 1) % 6) + 1,
      batter: "A. Sharma",
      nonStriker: "R. Iyer",
      bowler: "B. Kumar",
      runsBat: 4,
      runsExtra: 0,
      extraType: null,
      isLegal: true,
      isWicket: false,
      wicketKind: null,
      dismissedBatter: null,
      totalRuns: seq * 4,
      totalWickets: 0,
      legalBalls: seq,
      commentary: "FOUR!",
    },
  };
}

class FakeSocket extends EventEmitter {
  readyState = 1;
  sent: ServerMessage[] = [];
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
    this.emit("close");
  }
  seqs() {
    return this.sent.filter((m): m is BallEvent => m.type === "ball").map((m) => m.seq);
  }
}

/**
 * In-memory stand-in for Upstash Redis Pub/Sub allowing deterministic CI tests
 * of two separate server instances (G1) without external network credentials.
 */
class SharedBrokerBus implements MatchEventBus {
  readonly kind = "custom" as const;
  constructor(
    private readonly broker: EventEmitter,
    private readonly downRef: { down: boolean },
  ) {}

  async publish(event: MatchEvent): Promise<void> {
    if (this.downRef.down) throw new Error("Redis unavailable");
    this.broker.emit(`match:${event.matchId}`, JSON.stringify(event));
  }

  async subscribe(
    matchId: string,
    onEvent: (event: MatchEvent) => void,
  ): Promise<() => Promise<void>> {
    const channel = `match:${matchId}`;
    const listener = (raw: string) => onEvent(JSON.parse(raw) as MatchEvent);
    this.broker.on(channel, listener);
    return async () => {
      this.broker.off(channel, listener);
    };
  }

  async tryAcquireLease(): Promise<boolean> {
    return !this.downRef.down;
  }

  async close(): Promise<void> {
    /* noop */
  }
}

const flush = () => new Promise((r) => setTimeout(r, 10));

describe("G1 cross-instance Pub/Sub", () => {
  it("delivers events published on instance A to WebSocket clients connected to instance B", async () => {
    const broker = new EventEmitter();
    const downRef = { down: false };
    const dbLog: BallEvent[] = [];
    const history: BallHistory = {
      ballsSince: async (matchId, since) =>
        dbLog.filter((b) => b.matchId === matchId && b.seq > since).sort((a, b) => a.seq - b.seq),
    };

    // Two isolated server instances with independent MatchHub instances
    const hubA = new MatchHub();
    const hubB = new MatchHub();
    const busA = new SharedBrokerBus(broker, downRef);
    const busB = new SharedBrokerBus(broker, downRef);

    const unsubA = await busA.subscribe("demo", (e) => hubA.publish(e));
    const unsubB = await busB.subscribe("demo", (e) => hubB.publish(e));

    const clientOnA = new FakeSocket();
    const clientOnB = new FakeSocket();
    await runMatchSession(clientOnA, { matchId: "demo", since: 0 }, { hub: hubA, history });
    await runMatchSession(clientOnB, { matchId: "demo", since: 0 }, { hub: hubB, history });

    // Commit to DB and publish exclusively from instance A
    for (let seq = 1; seq <= 5; seq++) {
      const ball = makeBall(seq);
      dbLog.push(ball);
      await busA.publish(ball);
    }
    await flush();

    expect(clientOnA.seqs()).toEqual([1, 2, 3, 4, 5]);
    expect(clientOnB.seqs()).toEqual([1, 2, 3, 4, 5]);

    // Simulate Redis outage: ball 6 commits to DB but Pub/Sub fails.
    downRef.down = true;
    const missedBall = makeBall(6);
    dbLog.push(missedBall);
    await expect(busA.publish(missedBall)).rejects.toThrow("Redis unavailable");

    // Reconnect client B from seq=5 — Postgres history recovers ball 6 with zero loss.
    clientOnB.close();
    const reconnectedB = new FakeSocket();
    await runMatchSession(reconnectedB, { matchId: "demo", since: 5 }, { hub: hubB, history });
    expect(reconnectedB.seqs()).toEqual([6]);

    await unsubA();
    await unsubB();
    clientOnA.close();
    reconnectedB.close();
  });

  it("LocalEventBus provides safe single-instance fallback when REDIS_URL is unset", async () => {
    const hub = new MatchHub();
    const bus = new LocalEventBus(hub);
    const received: number[] = [];
    const unsub = await bus.subscribe("demo", (e) => {
      if (e.type === "ball") received.push(e.seq);
    });
    await bus.publish(makeBall(1));
    await bus.publish(makeBall(2));
    expect(received).toEqual([1, 2]);
    expect(await bus.tryAcquireLease("k", "inst-a", 1000)).toBe(true);
    expect(await bus.tryAcquireLease("k", "inst-b", 1000)).toBe(false);
    await unsub();
  });
});
