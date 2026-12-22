import { ImageResponse } from "next/og";

/**
 * GET /icons/192 | /icons/512 — PNG app icons for the PWA manifest (B2),
 * rendered from JSX so no binary assets need to be committed.
 */
const ALLOWED = new Set([192, 512]);

export async function GET(_request: Request, context: { params: Promise<{ size: string }> }) {
  const { size: raw } = await context.params;
  const size = Number(raw);
  if (!ALLOWED.has(size)) {
    return new Response("Not found", { status: 404 });
  }
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#080B10",
        }}
      >
        <div
          style={{
            width: "78%",
            height: "78%",
            borderRadius: size * 0.18,
            background: "#B7F34A",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#080B10",
            fontSize: size * 0.36,
            fontWeight: 900,
            letterSpacing: -size * 0.01,
          }}
        >
          KB
        </div>
      </div>
    ),
    {
      width: size,
      height: size,
      headers: { "Cache-Control": "public, max-age=86400, immutable" },
    },
  );
}
