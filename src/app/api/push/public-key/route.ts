import { getVapidPublicKey, isPushConfigured } from "@/server/push/web-push";

/**
 * GET /api/push/public-key — exposes the VAPID *public* key so the browser can
 * subscribe. The public key is not a secret; the private key never leaves the server.
 */
export const dynamic = "force-dynamic";

export function GET() {
  const enabled = isPushConfigured();
  const publicKey = getVapidPublicKey();
  return Response.json(
    { publicKey, enabled },
    { headers: { "Cache-Control": "no-store" } },
  );
}
