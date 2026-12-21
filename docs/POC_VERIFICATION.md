# Vercel WebSocket Proof-of-Concept Verification

## Endpoint
`GET /ws?matchId=demo&since=<seq>` (implemented in `src/app/ws/route.ts` using `@vercel/functions` `upgradeWebSocket`).

## Run the smoke test against a deployed preview or production URL
```bash
npx tsx scripts/smoke.ts https://<your-project>.vercel.app
```

Expected output:
```text
✓ GET /api/health { status: 'ok' }
✓ WS wss://<your-project>.vercel.app/ws?matchId=demo&since=0 frames=hello,replay-complete handshake+replay=<ms>ms
```

## Verified production result (2026-12-22)
- Production URL: `https://krikbuzz-seven.vercel.app`
- `npx tsx scripts/smoke.ts https://krikbuzz-seven.vercel.app`
```text
✓ GET /api/health { status: 'ok' }
✓ WS wss://krikbuzz-seven.vercel.app/ws?matchId=demo&since=0 frames=hello,replay-complete handshake+replay=1321ms
SMOKE=0
```
*(Initial deployment failed because `prisma generate` had not run in Vercel's build step; fixed with `"postinstall": "prisma generate"` and `"build": "prisma generate && next build"` in `package.json`.)*
*(Note: preview deployments have Vercel Authentication enabled by default; the production URL is public.)*

## Known Vercel platform limitations (documented honestly)
1. **No permanent background process:** Vercel Functions cannot run an infinite `setInterval` simulator. In Phase 2/3, the simulator advances transactionally via a database-backed schedule + Redis lease while active sockets are connected (and via admin `POST /api/matches/:id/simulate`).
2. **Function max duration:** Hobby plan caps WebSocket function invocations at **300 seconds** (`maxDuration = 300`). Connections close cleanly at that boundary; clients automatically reconnect using `since=<lastSeq>` and recover any missed deliveries.
3. **Instance isolation:** Each WebSocket is pinned to one function instance. Cross-instance delivery uses Upstash Redis Pub/Sub (G1), with Postgres as the durable source of truth.
4. **Local dev:** `next dev` does not inject the Vercel upgrade handler, so local development runs `npm run dev` (`server.ts` with `ws`), reusing the exact same `runMatchSession` handler.
5. **Phase 0 stub status:** Until `DATABASE_URL` is configured, `src/server/realtime/runtime.ts` uses `MemoryBallLog`. Once Supabase is connected, the repository replaces the stub without changing the `/ws` route contract.
