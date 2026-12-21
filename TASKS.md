# TASKS

Single source of truth for task ownership. One owner per critical file at a time.

| # | Task | Owner | Status | Files | Evidence |
|---|---|---|---|---|---|
| T0.1 | Repo inspection + plan | Antigravity | ✅ | IMPLEMENTATION_PLAN.md, TASKS.md | repo & remote verified empty |
| T0.2 | Scaffold Next.js + Tailwind 4 + TS + git | Antigravity | ✅ | package.json, next.config.ts, src/app/* | Next 16.5.3, Node 22.24.0 portable, `npm install` 0 vulns |
| T0.3 | `/api/health` + Vitest + lint/typecheck + CI | Antigravity | ✅ | src/app/api/health, tests/, .github/workflows/ci.yml, .env.example | `tsc=0`, `eslint=0`, `vitest` 9/9 passed, `next build=0` |
| T0.4 | Local WS PoC (custom server + shared session handler) | Antigravity | ✅ | server.ts, src/app/ws/route.ts, src/server/realtime/*, scripts/smoke.ts | 9/9 tests (max=4ms in-process); live smoke against prod `server.ts` passed (`handshake+replay=10ms`) |
| T0.5 | Deployed WS PoC on Vercel | Owner + Antigravity | ⚠️ needs accounts | — | — |
| T1.x | Prisma schema, auth, roles | — | ⬜ | | |
| T2.x | Engine + simulator | — | ⬜ | | |
| T3.x | Realtime + Redis | — | ⬜ | | |
| T4.x | Predictions, leaderboard, chat | — | ⬜ | | |
| T5.x | AI | — | ⬜ | | |
| T6.x | Bonus (push, PWA, voice) | — | ⬜ | | |
| T7.x | Polish | — | ⬜ | | |
| T8.x | Verification + docs | — | ⬜ | | |
