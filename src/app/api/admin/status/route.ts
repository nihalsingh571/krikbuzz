import { requireAdmin } from "@/server/auth/guard";
import { errorResponse } from "@/server/errors";
import { getRealtimeRuntime } from "@/server/realtime/runtime";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/status
 * Strictly ADMIN-only (401 unauthenticated, 403 for FAN).
 * Used by /admin to verify administrator authorization server-side before
 * enabling controls, and exposes non-sensitive runtime telemetry.
 */
export async function GET(request: Request) {
  try {
    const admin = await requireAdmin(request);
    const runtime = getRealtimeRuntime();
    return Response.json(
      {
        authorized: true,
        role: admin.role,
        redisMode: runtime.bus.kind,
        activeConnections: runtime.hub.connectionCount(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return errorResponse(err);
  }
}
