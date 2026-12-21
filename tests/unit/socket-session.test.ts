import { describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import type { BallEvent, ServerMessage } from "@/lib/realtime/protocol";
import { MatchHub } from "@/server/realtime/hub";
import { parseSessionParams, runMatchSession, type BallHistory } from "@/server/realtime/socket-session";

function ball(seq: number, matchId = "demo"): BallEvent {
  return {
    type: "ball",
    seq,
    matchId,
    cycleId: 1,
    persistedAt: new Date(0).toISOString(),
    delivery: {
      innings: 1, over: 0, ballInOver: 1, batter: "A", nonStriker: "B", bowler: "C",
      runsBat: 1, runsExtra: 0, extraType: null, isLegal: true, isWicket: false, wicketKind: null,
      dismissedBatter: null, totalRuns: seq, totalWickets: 0, legalBalls: seq, commentary: "",
    },
  };
}

class FakeSocket extends EventEmitter {
  readyState = 1;
  sent: ServerMessage[] = [];
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { this.readyState = 3; this.emit("close"); }
  seqs() { return this.sent.filter((m): m is BallEvent => m.type === "ball").map((m) => m.seq); }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("runMatchSession", () => {
  it("replays history after `since`, in order", async () => {
    const hub = new MatchHub();
    const history: BallHistory = { ballsSince: async (_m, since) => [1, 2, 3, 4].filter((s) => s > since).map((s) => ball(s)) };
    const sock = new FakeSocket();
    await runMatchSession(sock, { matchId: "demo", since: 2 }, { hub, history });
    expect(sock.seqs()).toEqual([3, 4]);
    expect(sock.sent.at(-1)).toMatchObject({ type: "replay-complete", lastSeq: 4, replayed: 2 });
    sock.close();
  });

  it("buffers live events published during the history read — no gap, no duplicate", async () => {
    const hub = new MatchHub();
    // Ball 5 and 6 are committed + published *while* history is being read;
    // the history query only sees up to 5.
    const history: BallHistory = {
      ballsSince: async (_m, since) => {
        hub.publish(ball(5));
        hub.publish(ball(6));
        return [3, 4, 5].filter((s) => s > since).map((s) => ball(s));
      },
    };
    const sock = new FakeSocket();
    await runMatchSession(sock, { matchId: "demo", since: 2 }, { hub, history });
    hub.publish(ball(7));
    hub.publish(ball(7)); // duplicate delivery from Redis
    await flush();
    expect(sock.seqs()).toEqual([3, 4, 5, 6, 7]);
    sock.close();
  });

  it("repairs a live gap from the source of truth before emitting", async () => {
    const hub = new MatchHub();
    const store = [1, 2, 3, 4, 5].map((s) => ball(s));
    const history: BallHistory = { ballsSince: vi.fn(async (_m: string, since: number) => store.filter((b) => b.seq > since)) };
    const sock = new FakeSocket();
    await runMatchSession(sock, { matchId: "demo", since: 0 }, { hub, history });
    store.push(ball(6), ball(7));
    hub.publish(ball(7)); // 6 was lost in transit
    await flush(); await flush();
    expect(sock.seqs()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    sock.close();
  });

  it("unsubscribes from the hub on close", async () => {
    const hub = new MatchHub();
    const sock = new FakeSocket();
    await runMatchSession(sock, { matchId: "demo", since: 0 }, { hub, history: { ballsSince: async () => [] } });
    expect(hub.connectionCount("demo")).toBe(1);
    sock.close();
    expect(hub.connectionCount("demo")).toBe(0);
  });
});

describe("parseSessionParams", () => {
  it("accepts valid params and defaults since to 0", () => {
    expect(parseSessionParams("/ws?matchId=demo")).toEqual({ matchId: "demo", since: 0 });
    expect(parseSessionParams("/ws?matchId=demo&since=42")).toEqual({ matchId: "demo", since: 42 });
  });
  it("rejects malformed input", () => {
    expect(parseSessionParams("/ws?since=1")).toHaveProperty("error");
    expect(parseSessionParams("/ws?matchId=demo&since=-1")).toHaveProperty("error");
    expect(parseSessionParams("/ws?matchId=de%20mo")).toHaveProperty("error");
  });
});
