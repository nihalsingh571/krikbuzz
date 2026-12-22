/**
 * GET /api/push/public-key — exposes the VAPID *public* key so the browser can
 * subscribe. The public key is not a secret; the private key never leaves the server.
 */
export const dynamic = "force-dynamic";

export function GET() {
  const key = process.env.VAPID_PUBLIC_KEY ?? process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
  return Response.json({ publicKey: key || null, enabled: Boolean(key && process.env.VAPID_PRIVATE_KEY) });
}
