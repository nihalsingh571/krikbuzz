import { describe, expect, it } from "vitest";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import WebSocket, { WebSocketServer } from "ws";
import type { BallEvent, ServerMessage } from "@/lib/realtime/protocol";
import { completedOverNumber } from "@/server/cricket/prisma-simulator-store";
import { MatchHub } from "@/server/realtime/hub";
import { MemoryBallLog } from "@/server/realtime/runtime";
import { parseSessionParams, runMatchSession } from "@/server/realtime/socket-session";

describe("over-completion detection for automatic prediction scoring", () => {
  it("triggers strictly on the 6th legal ball of each over, never on extras", () => {
    expect(completedOverNumber({ isLegal: true, legalBalls: 5, over: 0 })).toBeNull();
    expect(completedOverNumber({ isLegal: false, legalBalls: 6, over: 0 })).toBeNull(); // wide/nb after 6th? never triggers
    expect(completedOverNumber({ isLegal: true, legalBalls: 6, over: 0 })).toBe(1);
    expect(completedOverNumber({ isLegal: true, legalBalls: 12, over: 1 })).toBe(2);
    expect(completedOverNumber({ isLegal: true, legalBalls: 120, over: 19 })).toBe(20);
    expect(completedOverNumber({ isLegal: true, legalBalls: 0, over: 0 })).toBeNull();
  });
});

describe("50-client concurrent WebSocket fan-out (local in-process benchmark)", () => {
  it("fans out deliveries to 50 concurrent clients with zero duplicates and <1s latency", async () => {
    const hub = new MatchHub();
    const log = new MemoryBallLog();
    const server = createServer();
    const wss = new WebSocketServer({ server });

    wss.on("connection", (ws, req) => {
      const params = parseSessionParams(req.url ?? "");
      if ("error" in params) return ws.close(1008);
      void runMatchSession(ws, params, { hub, history: log });
    });

    await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as AddressInfo).port;
    const url = `ws://127.0.0.1:${port}/ws?matchId=demo&since=0`;

    const receivedCounts = new Array<number>(50).fill(0);
    const latencies: number[] = [];

    const sockets = await Promise.all(
      Array.from({ length: 50 }, (_, idx) => {
        return new Promise<WebSocket>((resolve, reject) => {
          const ws = new WebSocket(url);
          let live = false;
          ws.on("message", (raw) => {
            const msg = JSON.parse(String(raw)) as ServerMessage;
            if (msg.type === "replay-complete") {
              live = true;
              resolve(ws);
            } else if (msg.type === "ball") {
              receivedCounts[idx] += 1;
              if (live) latencies.push(Date.now() - Date.parse(msg.persistedAt));
            }
          });
          ws.on("error", reject);
        });
      }),
    );

    expect(hub.connectionCount("demo")).toBe(50);

    // Emit 5 balls and verify all 50 clients receive all 5 balls
    for (let seq = 1; seq <= 5; seq++) {
      const b: BallEvent = {
        type: "ball",
        seq,
        matchId: "demo",
        cycleId: 1,
        persistedAt: new Date().toISOString(),
        delivery: {
          innings: 1, over: 0, ballInOver: seq, batter: "A. Sharma", nonStriker: "R. Iyer",
          bowler: "B. Kumar", runsBat: 1, runsExtra: 0, extraType: null, isLegal: true,
          isWicket: false, wicketKind: null, dismissedBatter: null,
          totalRuns: seq, totalWickets: 0, legalBalls: seq, commentary: "Single.",
        },
      };
      log.append(b);
      hub.publish(b);
    }

    const start = Date.now();
    while (!receivedCounts.every((c) => c === 5)) {
      if (Date.now() - start > 3000) throw new Error("50-client fanout timeout");
      await new Promise((r) => setTimeout(r, 15));
    }

    const maxLatency = Math.max(0, ...latencies);
    console.log(`[50-client local] 250 deliveries max=${maxLatency}ms`);
    expect(maxLatency).toBeLessThan(1000);

    for (const ws of sockets) ws.close();
    await new Promise<void>((r) => server.close(() => r()));
  });
});
