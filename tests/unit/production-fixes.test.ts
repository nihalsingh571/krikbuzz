import { beforeAll, describe, expect, it, vi } from "vitest";
import type { BallEvent } from "@/lib/realtime/protocol";
import { MatchStreamClient } from "@/lib/realtime/client";
import { signAuthToken } from "@/server/auth/jwt";
import { GET as getAdminStatus } from "@/app/api/admin/status/route";
import { MatchHub } from "@/server/realtime/hub";
import { MemoryBallLog, recoverMissedBallsIfStale } from "@/server/realtime/runtime";

function makeBall(seq: number): BallEvent {
  return {
    type: "ball",
    seq,
    matchId: "demo",
    cycleId: 1,
    persistedAt: new Date().toISOString(),
    delivery: {
      innings: 1,
      over: Math.floor((seq - 1) / 6),
      ballInOver: ((seq - 1) % 6) + 1,
      batter: "A. Sharma",
      nonStriker: "R. Iyer",
      bowler: "B. Kumar",
      runsBat: 1,
      runsExtra: 0,
      extraType: null,
      isLegal: true,
      isWicket: false,
      wicketKind: null,
      dismissedBatter: null,
      totalRuns: seq,
      totalWickets: 0,
      legalBalls: seq,
      commentary: "Single.",
    },
  };
}

let fanToken: string;
let adminToken: string;

beforeAll(async () => {
  process.env.JWT_SECRET = "test-secret-for-prod-fixes-only-123456";
  fanToken = await signAuthToken({
    sub: "u_fan",
    email: "fan@example.com",
    name: "Fan User",
    role: "FAN",
  });
  adminToken = await signAuthToken({
    sub: "u_admin",
    email: "admin@example.com",
    name: "Admin User",
    role: "ADMIN",
  });
});

describe("Fix 1 — server-side ADMIN authorization (/api/admin/status)", () => {
  it("rejects anonymous with 401, rejects FAN with 403, and allows ADMIN with 200", async () => {
    const anon = await getAdminStatus(new Request("http://localhost/api/admin/status"));
    expect(anon.status).toBe(401);

    const fan = await getAdminStatus(
      new Request("http://localhost/api/admin/status", {
        headers: { Authorization: `Bearer ${fanToken}` },
      }),
    );
    expect(fan.status).toBe(403);

    const admin = await getAdminStatus(
      new Request("http://localhost/api/admin/status", {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(admin.status).toBe(200);
    const body = (await admin.json()) as { authorized: boolean; role: string; redisMode: string };
    expect(body.authorized).toBe(true);
    expect(body.role).toBe("ADMIN");
    expect(["redis", "local", "custom"]).toContain(body.redisMode);
  });
});

describe("Fix 2 — MatchStreamClient CONNECTING teardown & stall watchdog", () => {
  it("defers close() when stop() is called while WebSocket is still CONNECTING", () => {
    const created: FakeWebSocket[] = [];
    class FakeWebSocket {
      readyState = 0; // CONNECTING
      onopen: (() => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      close = vi.fn(() => {
        this.readyState = 3;
      });
      constructor(public url: string) {
        created.push(this);
      }
    }

    const client = new MatchStreamClient(
      {
        matchId: "demo",
        initialSeq: 9,
        wsBaseUrl: "wss://krikbuzz-ecru.vercel.app",
        stallTimeoutMs: 0,
        WebSocketCtor: FakeWebSocket as unknown as typeof WebSocket,
      },
      {},
    );

    client.start();
    expect(created).toHaveLength(1);
    expect(created[0].url).toContain("since=9");

    // Stop while still CONNECTING — must NOT call close() synchronously!
    client.stop();
    expect(created[0].close).not.toHaveBeenCalled();

    // Once the handshake finishes, the deferred onopen closes it cleanly.
    created[0].readyState = 1;
    created[0].onopen?.();
    expect(created[0].close).toHaveBeenCalledWith(1000, "client stopped");
  });

  it("forces reconnect with since=<lastSeq> when the heartbeat stall watchdog fires", async () => {
    vi.useFakeTimers();
    const randSpy = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      const created: FakeWebSocket[] = [];
      class FakeWebSocket {
        readyState = 0;
        onopen: (() => void) | null = null;
        onmessage: ((e: { data: string }) => void) | null = null;
        onerror: (() => void) | null = null;
        onclose: (() => void) | null = null;
        close = vi.fn(() => {
          this.readyState = 3;
        });
        constructor(public url: string) {
          created.push(this);
        }
      }

      const receivedSeqs: number[] = [];
      const client = new MatchStreamClient(
        {
          matchId: "demo",
          initialSeq: 0,
          wsBaseUrl: "wss://krikbuzz-ecru.vercel.app",
          stallTimeoutMs: 200,
          maxBackoffMs: 100,
          WebSocketCtor: FakeWebSocket as unknown as typeof WebSocket,
        },
        {
          onBall: (b) => receivedSeqs.push(b.seq),
        },
      );

      client.start();
      const first = created[0];
      first.readyState = 1;
      first.onopen?.();
      first.onmessage?.({ data: JSON.stringify(makeBall(1)) });
      first.onmessage?.({ data: JSON.stringify({ type: "replay-complete", lastSeq: 1, replayed: 1 }) });
      expect(receivedSeqs).toEqual([1]);

      // Advance past stallTimeoutMs (200ms) + deterministic backoff (100ms, jitter=0),
      // stopping before the second socket's own 200ms handshake watchdog fires at 500ms.
      await vi.advanceTimersByTimeAsync(350);
      expect(first.close).toHaveBeenCalledWith(4000, "heartbeat stall timeout");
      expect(created).toHaveLength(2);
      const reconnected = created[1];
      expect(reconnected.url).toContain("since=1");

      // Reconnected socket replays missed seq=2 and duplicate seq=1
      reconnected.readyState = 1;
      reconnected.onopen?.();
      reconnected.onmessage?.({ data: JSON.stringify(makeBall(1)) }); // duplicate ignored
      reconnected.onmessage?.({ data: JSON.stringify(makeBall(2)) });
      expect(receivedSeqs).toEqual([1, 2]);

      client.stop();
    } finally {
      randSpy.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe("Fix 3 — Redis event recovery via Postgres tail poll", () => {
  it("recovers balls persisted by another instance when Redis Pub/Sub is silent", async () => {
    const hub = new MatchHub();
    const log = new MemoryBallLog();
    log.append(makeBall(5));
    log.append(makeBall(6));
    log.append(makeBall(7));

    const delivered: number[] = [];
    hub.subscribe("demo", (e) => {
      if (e.type === "ball") delivered.push(e.seq);
    });

    // Fresh (< staleMs): skips DB query
    const skipped = await recoverMissedBallsIfStale({
      matchId: "demo",
      history: log,
      hub,
      lastSeenSeq: 5,
      lastEventAt: 10_000,
      now: 12_000,
      staleMs: 6_000,
    });
    expect(skipped).toEqual({ recovered: 0, newLastSeq: 5 });
    expect(delivered).toEqual([]);

    // Stale (>= staleMs): tails Postgres and publishes missed balls 6 and 7
    const recovered = await recoverMissedBallsIfStale({
      matchId: "demo",
      history: log,
      hub,
      lastSeenSeq: 5,
      lastEventAt: 10_000,
      now: 17_000,
      staleMs: 6_000,
    });
    expect(recovered).toEqual({ recovered: 2, newLastSeq: 7 });
    expect(delivered).toEqual([6, 7]);
  });
});
