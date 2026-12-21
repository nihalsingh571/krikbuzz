import { upgradeWebSocket } from "@vercel/functions";
import { parseSessionParams, runMatchSession, type SocketLike } from "@/server/realtime/socket-session";
import { getRealtimeRuntime } from "@/server/realtime/runtime";

/**
 * Public native WebSocket endpoint: wss://<app>/ws?matchId=<id>&since=<seq>
 *
 * On Vercel, `upgradeWebSocket` (Fluid compute) pins the socket to this
 * function instance until the client leaves or the function's max duration is
 * reached. The client then reconnects with its last seq and is replayed.
 * Locally the same `runMatchSession` is driven by `server.ts` + `ws`.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return Response.json({ error: { code: "UPGRADE_REQUIRED", message: "Use a WebSocket client" } }, { status: 426 });
  }
  const params = parseSessionParams(request.url);
  if ("error" in params) {
    return Response.json({ error: { code: "BAD_REQUEST", message: params.error } }, { status: 400 });
  }
  const runtime = getRealtimeRuntime();
  return upgradeWebSocket((ws) => {
    void runMatchSession(ws as unknown as SocketLike, params, runtime.sessionDeps);
  });
}
