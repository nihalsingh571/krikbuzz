/**
 * Real-socket acceptance test for the realtime contract (in-process, no Next.js):
 * multiple clients, deliberate disconnect, missed balls generated while offline,
 * reconnect with `since`, ordered gap-free replay, no duplicates, live resumes.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import WebSocket, { WebSocketServer } from "ws";
import type { BallEvent, ServerMessage } from "@/lib/realtime/protocol";
import { MatchHub } from "@/server/realtime/hub";
import { MemoryBallLog } from "@/server/realtime/runtime";
import { parseSessionParams, runMatchSession } from "@/server/realtime/socket-session";

const hub = new MatchHub();
const log = new MemoryBallLog();
let seq = 0;
let server: Server;
let url: string;

function commitBall(): BallEvent {
  seq += 1;
  const b: BallEvent = {
    type: "ball", seq, matchId: "demo", cycleId: 1, persistedAt: new Date().toISOString(),
    delivery: {
      innings: 1, over: Math.floor((seq - 1) / 6), ballInOver: ((seq - 1) % 6) + 1, batter: "A", nonStriker: "B",
      bowler: "C", runsBat: 1, runsExtra: 0, extraType: null, isLegal: true, isWicket: false, wicketKind: null,
      dismissedBatter: null, totalRuns: seq, totalWickets: 0, legalBalls: seq, commentary: "",
    },
  };
  log.append(b); // "persist" first …
  hub.publish(b); // … then fan out, exactly like the simulator
  return b;
}

class Client {
  ws!: WebSocket;
  balls: BallEvent[] = [];
  latencies: number[] = [];
  lastSeq = 0;
  connect(): Promise<void> {
    let live = false;
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`${url}/ws?matchId=demo&since=${this.lastSeq}`);
      this.ws.on("message", (raw) => {
        const msg = JSON.parse(String(raw)) as ServerMessage;
        if (msg.type === "ball") {
          this.balls.push(msg);
          this.lastSeq = msg.seq;
          // Only live deliveries measure fan-out latency; replayed balls are old by design.
          if (live) this.latencies.push(Date.now() - Date.parse(msg.persistedAt));
        }
        if (msg.type === "replay-complete") {
          live = true;
          resolve();
        }
      });
      this.ws.on("error", reject);
    });
  }
  disconnect(): Promise<void> {
    return new Promise((r) => { this.ws.once("close", () => r()); this.ws.terminate(); });
  }
}

const until = async (fn: () => boolean, ms = 2000) => {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > ms) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 10));
  }
};

beforeAll(async () => {
  server = createServer();
  const wss = new WebSocketServer({ server });
  wss.on("connection", (ws, req) => {
    const params = parseSessionParams(req.url ?? "");
    if ("error" in params) return ws.close(1008);
    void runMatchSession(ws, params, { hub, history: log });
  });
  await new Promise<void>((r) => server.listen(0, r));
  url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("realtime acceptance", () => {
  it("delivers to all clients, recovers missed balls after disconnect, no dups, in order", async () => {
    const clients = Array.from({ length: 10 }, () => new Client());
    await Promise.all(clients.map((c) => c.connect()));

    for (let i = 0; i < 5; i++) commitBall();
    await until(() => clients.every((c) => c.lastSeq === 5));

    const dropped = clients[0];
    await dropped.disconnect();
    for (let i = 0; i < 7; i++) commitBall(); // missed while offline
    await dropped.connect(); // reconnect with since=5
    for (let i = 0; i < 3; i++) commitBall(); // live resumes
    await until(() => clients.every((c) => c.lastSeq === 15));

    const expected = Array.from({ length: 15 }, (_, i) => i + 1);
    for (const c of clients) expect(c.balls.map((b) => b.seq)).toEqual(expected);

    const all = clients.flatMap((c) => c.latencies);
    const max = Math.max(...all);
    console.log(`[latency] in-process max=${max}ms over ${all.length} deliveries`);
    await Promise.all(clients.map((c) => c.disconnect()));
  });

  it("rejects malformed connection parameters", async () => {
    const ws = new WebSocket(`${url}/ws?matchId=bad%20id`);
    const code = await new Promise<number>((r) => ws.on("close", (c) => r(c)));
    expect(code).toBe(1008);
  });
});
