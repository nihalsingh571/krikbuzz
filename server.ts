/**
 * Local development / CI server.
 *
 * `next dev` and `next start` cannot accept WebSocket upgrades on a route
 * handler, so locally we run Next.js behind a plain Node HTTP server and hand
 * `/ws` upgrades to the *same* `runMatchSession` used by the Vercel route
 * (src/app/ws/route.ts). On Vercel this file is not used.
 */
import { createServer } from "node:http";
import next from "next";
import { WebSocketServer } from "ws";
import { parseSessionParams, runMatchSession } from "./src/server/realtime/socket-session";
import { getRealtimeRuntime } from "./src/server/realtime/runtime";

const port = Number(process.env.PORT ?? 3000);
const dev = process.env.NODE_ENV !== "production";
const app = next({ dev });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const server = createServer((req, res) => void handle(req, res));
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 });
  const upgradeHandler = app.getUpgradeHandler();

  server.on("upgrade", (req, socket, head) => {
    const url = req.url ?? "/";
    if (!url.startsWith("/ws")) {
      // Let Next.js handle its own upgrades (HMR in dev).
      void upgradeHandler(req, socket, head);
      return;
    }
    const params = parseSessionParams(url);
    if ("error" in params) {
      socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      void runMatchSession(ws, params, getRealtimeRuntime().sessionDeps);
    });
  });

  server.listen(port, () => {
    console.log(`> Krikbuzz Live on http://localhost:${port} (${dev ? "dev" : "production"}) — ws at /ws`);
  });
});
