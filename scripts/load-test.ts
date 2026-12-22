/**
 * 50-client concurrent native WebSocket load & reconnect test (M7).
 *
 * Usage:
 *   npx tsx scripts/load-test.ts --url http://localhost:3000 --clients 50 --duration 12
 *   npx tsx scripts/load-test.ts --url https://krikbuzz-seven.vercel.app --clients 50 --duration 15
 *
 * Measures:
 * - Handshake + replay latency across all N concurrent clients
 * - Live delivery latency (client receive time - server persistedAt)
 * - Deliberate disconnect/reconnect recovery for 10% of clients (zero duplicates, monotonic seq)
 */
import WebSocket from "ws";
import type { BallEvent, ServerMessage } from "../src/lib/realtime/protocol";

function arg(name: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${name}`);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const baseUrl = arg("url", "http://localhost:3000").replace(/\/$/, "");
const clientCount = Number(arg("clients", "50"));
const matchId = arg("matchId", "demo");
const durationSec = Number(arg("duration", "12"));
const wsBase = baseUrl.replace(/^http/, "ws");

interface ClientStats {
  id: number;
  handshakesMs: number[];
  liveLatenciesMs: number[];
  seqs: number[];
  duplicates: number;
  outOfOrder: number;
  errors: number;
  lastSeq: number;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

function connectClient(stats: ClientStats): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    let replaying = true;
    const ws = new WebSocket(`${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${stats.lastSeq}`);
    const timeout = setTimeout(() => {
      ws.terminate();
      reject(new Error(`Client ${stats.id} handshake timeout`));
    }, 15_000);

    ws.on("message", (raw) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(raw)) as ServerMessage;
      } catch {
        return;
      }
      if (msg.type === "ball") {
        const b = msg as BallEvent;
        if (b.seq <= stats.lastSeq) {
          stats.duplicates += 1;
        } else {
          if (stats.seqs.length > 0 && b.seq < stats.seqs[stats.seqs.length - 1]) {
            stats.outOfOrder += 1;
          }
          stats.seqs.push(b.seq);
          stats.lastSeq = b.seq;
          if (!replaying) {
            stats.liveLatenciesMs.push(Math.max(0, Date.now() - Date.parse(b.persistedAt)));
          }
        }
      } else if (msg.type === "replay-complete") {
        replaying = false;
        clearTimeout(timeout);
        stats.handshakesMs.push(Date.now() - t0);
        resolve(ws);
      }
    });

    ws.on("error", () => {
      stats.errors += 1;
    });
  });
}

async function main() {
  console.log(`Starting ${clientCount}-client WS load test against ${wsBase}/ws?matchId=${matchId} for ${durationSec}s...`);
  const statsList: ClientStats[] = Array.from({ length: clientCount }, (_, id) => ({
    id,
    handshakesMs: [],
    liveLatenciesMs: [],
    seqs: [],
    duplicates: 0,
    outOfOrder: 0,
    errors: 0,
    lastSeq: 0,
  }));

  const sockets = await Promise.all(statsList.map((s) => connectClient(s)));
  console.log(`✓ Connected ${sockets.length}/${clientCount} clients.`);

  // Halfway through, deliberately disconnect & reconnect 10% of clients.
  await new Promise((r) => setTimeout(r, Math.floor((durationSec * 1000) / 2)));
  const dropCount = Math.max(1, Math.floor(clientCount * 0.1));
  console.log(`→ Deliberately disconnecting ${dropCount} clients and reconnecting after 2.5s...`);
  for (let i = 0; i < dropCount; i++) sockets[i].terminate();
  await new Promise((r) => setTimeout(r, 2500));
  for (let i = 0; i < dropCount; i++) {
    sockets[i] = await connectClient(statsList[i]);
  }

  await new Promise((r) => setTimeout(r, Math.max(1000, Math.floor((durationSec * 1000) / 2) - 2500)));
  for (const ws of sockets) ws.close(1000, "load test finished");

  const handshakes = statsList.flatMap((s) => s.handshakesMs);
  const liveLat = statsList.flatMap((s) => s.liveLatenciesMs);
  const totalDuplicates = statsList.reduce((sum, s) => sum + s.duplicates, 0);
  const totalOutOfOrder = statsList.reduce((sum, s) => sum + s.outOfOrder, 0);
  const totalErrors = statsList.reduce((sum, s) => sum + s.errors, 0);

  console.log("\n=== Measured Results ===");
  console.log(`Clients:        ${clientCount}`);
  console.log(`Handshake p50:  ${percentile(handshakes, 50)}ms | p95: ${percentile(handshakes, 95)}ms | max: ${Math.max(0, ...handshakes)}ms`);
  console.log(`Live deliveries:${liveLat.length} | p50: ${percentile(liveLat, 50)}ms | p95: ${percentile(liveLat, 95)}ms | max: ${Math.max(0, ...liveLat)}ms`);
  console.log(`Duplicates:     ${totalDuplicates}`);
  console.log(`Out-of-order:   ${totalOutOfOrder}`);
  console.log(`Socket errors:  ${totalErrors}`);

  if (totalDuplicates > 0 || totalOutOfOrder > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Load test failed:", err);
  process.exit(1);
});
