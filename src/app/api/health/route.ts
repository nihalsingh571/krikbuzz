// Liveness probe. Contract (BRIEF): GET /api/health -> { "status": "ok" }.
// Deliberately does not touch the database so it stays cheap and always fast.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
}
