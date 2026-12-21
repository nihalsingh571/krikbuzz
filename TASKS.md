# TASKS

Single source of truth for task ownership. One owner per critical file at a time.

| # | Task | Owner | Status | Files | Evidence |
|---|---|---|---|---|---|
| T0.1 | Repo inspection + plan | Antigravity | ✅ | IMPLEMENTATION_PLAN.md, TASKS.md | repo & remote verified empty |
| T0.2 | Scaffold Next.js + Tailwind 4 + TS + git | Antigravity | ✅ | package.json, next.config.ts, src/app/* | Next 16.5.3, Node 22.24.0 portable, `npm install` 0 vulns |
| T0.3 | `/api/health` + Vitest + lint/typecheck + CI | Antigravity | ✅ | src/app/api/health, tests/, .github/workflows/ci.yml, .env.example | `tsc=0`, `eslint=0`, `vitest` 9/9 passed, `next build=0` |
| T0.4 | Local WS PoC (custom server + shared session handler) | Antigravity | ✅ | server.ts, src/app/ws/route.ts, src/server/realtime/*, scripts/smoke.ts | 9/9 tests (max=4ms in-process); live smoke against prod `server.ts` passed (`handshake+replay=10ms`) |
| T0.5 | Deployed WS PoC on Vercel | Antigravity | ✅ | docs/POC_VERIFICATION.md, src/app/ws/route.ts, .vercelignore | Live prod `https://krikbuzz-seven.vercel.app`: `/api/health` `{status:"ok"}`, `wss://.../ws?matchId=demo&since=0` `hello,replay-complete` in `1321ms` (cold start) |
| T1.1 | Dark broadcast design system & shell | Antigravity | ✅ | src/app/globals.css, layout.tsx, page.tsx, src/components/* | `#080B10`/`#111720`/`#B7F34A`/`#35C9E8`, responsive nav, Geist |
| T1.2 | Prisma 7 schema, config, seed & DB helper | Antigravity | ✅ | prisma/schema.prisma, prisma.config.ts, prisma/seed.ts, src/server/db.ts | `prisma validate=0`, `prisma generate=0` |
| T1.3 | JWT auth, bcrypt, RBAC & auth routes | Antigravity | ✅ | src/server/auth/*, src/lib/validation/auth.ts, src/app/api/auth/* | unit tests verifying bcrypt, JWT, strict role reject, 401/403 |
| T2.1 | Deterministic T20 cricket engine + scorecard helpers | Antigravity | ✅ | src/server/cricket/{rng,teams,commentary,engine,scorecard}.ts | full 2-innings, free-hit, extras, run-rate, 10/3/0 scoring tests |
| T2.2 | Durable Postgres simulator + Redis lease | — | ⬜ | waiting for Supabase/Upstash env vars | |
| T3.x | Realtime + Redis | — | ⬜ | | |
| T4.x | Predictions, leaderboard, chat | — | ⬜ | | |
| T5.x | AI | — | ⬜ | | |
| T6.x | Bonus (push, PWA, voice) | — | ⬜ | | |
| T7.x | Polish | — | ⬜ | | |
| T8.x | Verification + docs | — | ⬜ | | |
