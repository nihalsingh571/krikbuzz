/**
 * Smoke test against a running deployment (local or Vercel).
 *   npx tsx scripts/smoke.ts http://localhost:3000
 *   npx tsx scripts/smoke.ts https://<app>.vercel.app
 * Checks: /api/health contract, /ws upgrade + hello + replay-complete.
 */
import WebSocket from "ws";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");

async function main() {
  const res = await fetch(`${base}/api/health`);
  const body = await res.json();
  if (res.status !== 200 || JSON.stringify(body) !== '{"status":"ok"}') throw new Error(`health failed: ${res.status} ${JSON.stringify(body)}`);
  console.log("✓ GET /api/health", body);

  const wsUrl = base.replace(/^http/, "ws") + "/ws?matchId=demo&since=0";
  const t0 = Date.now();
  await new Promise<void>((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => reject(new Error("ws timeout")), 10_000);
    const seen: string[] = [];
    ws.on("message", (raw) => {
      const msg = JSON.parse(String(raw));
      seen.push(msg.type);
      if (msg.type === "replay-complete") {
        clearTimeout(timer);
        console.log(`✓ WS ${wsUrl} frames=${seen.join(",")} handshake+replay=${Date.now() - t0}ms`);
        ws.close();
        resolve();
      }
    });
    ws.on("error", reject);
  });
}

main().catch((err) => {
  console.error("✗ smoke failed:", err.message);
  process.exit(1);
});
