# TASKS

Single source of truth for task ownership. One owner per critical file at a time.

| # | Task | Owner | Status | Files | Evidence |
|---|---|---|---|---|---|
| T0.1 | Repo inspection + plan | Antigravity | ✅ | IMPLEMENTATION_PLAN.md, TASKS.md, BRIEF.md | repo & remote verified empty; BRIEF.md audited (M1–M7, G1–G2, B1–B3) |
| T0.2 | Scaffold Next.js + Tailwind 4 + TS + git | Antigravity | ✅ | package.json, next.config.ts, src/app/* | Next 16.5.3, Node 22.24.0 portable, `npm install` 0 vulns |
| T0.3 | `/api/health` + Vitest + lint/typecheck + CI | Antigravity | ✅ | src/app/api/health, tests/, .github/workflows/ci.yml, .env.example | `tsc=0`, `eslint=0`, `vitest` 9/9 passed, `next build=0` |
| T0.4 | Local WS PoC (custom server + shared session handler) | Antigravity | ✅ | server.ts, src/app/ws/route.ts, src/server/realtime/*, scripts/smoke.ts | 9/9 tests (max=4ms in-process); live smoke against prod `server.ts` passed (`handshake+replay=10ms`) |
| T0.5 | Deployed WS PoC on Vercel | Antigravity | ✅ | docs/POC_VERIFICATION.md, src/app/ws/route.ts, .vercelignore | Live prod `https://krikbuzz-seven.vercel.app`: `/api/health` `{status:"ok"}`, `wss://.../ws?matchId=demo&since=0` `hello,replay-complete` in `1321ms` (cold start) |
| T1.1 | Dark broadcast design system & shell | Antigravity | ✅ | src/app/globals.css, layout.tsx, page.tsx, src/components/* | `#080B10`/`#111720`/`#B7F34A`/`#35C9E8`, responsive nav, Geist |
| T1.2 | Prisma 7 schema, `PrismaPg` adapter, config & seed | Antigravity | ✅ runtime `SELECT 1` PASS (⏳ migrate/seed pending approval) | prisma/schema.prisma, prisma.config.ts, prisma/seed.ts, src/server/db.ts | `PrismaPg` on `:6543?pgbouncer=true` PASS (`2512ms`); `DIRECT_URL` `:5432` PASS (`5497ms`); `seed.ts` updated to reuse `getDb()` |
| T1.3 | JWT auth, bcrypt, RBAC & auth routes | Antigravity | ✅ code+unit (⏳ DB E2E) | src/server/auth/*, src/lib/validation/auth.ts, src/app/api/auth/* | `auth.test.ts` 6/6 passed (bcrypt, JWT, strict role reject, 401/403) |
| T2.1 | Deterministic T20 cricket engine + scorecard helpers | Antigravity | ✅ | src/server/cricket/{rng,teams,commentary,engine,scorecard}.ts | `engine.test.ts` 7/7 passed (2-innings, free-hit, extras, run-rate, 10/3/0 scoring) |
| T2.2 | Durable simulator service + Redis lease (DB tx pending live migration) | Antigravity | ✅ core+tests (⏳ live Postgres tx) | src/server/cricket/simulator.ts, tests/unit/simulator-concurrency.test.ts | 3/3 passed (20 concurrent race → 1 winner, cycle loop, idle gap clamp) |
| T3.1 | Redis Pub/Sub cross-instance bridge (G1) | Antigravity | ✅ code+live `PING`/PubSub PASS | src/server/realtime/pubsub.ts, tests/realtime/two-instance.test.ts | 2/2 unit tests + live Upstash `REDIS_URL` `PING` & Pub/Sub PASS |
| T3.2 | Browser WS reconnect client & React hook | Antigravity | ✅ | src/lib/realtime/{client,use-match-stream}.ts | monotonic `lastSeq`, jittered backoff, dedupe, offline events |
| T3.3 | Wire Redis Pub/Sub into `runtime.ts` | Antigravity | ✅ | src/server/realtime/runtime.ts | `createEventBus(hub)` with graceful `LocalEventBus` fallback |
| T4.1 | Mandatory REST APIs (`matches`, `balls`, `predictions`, `leaderboard`, `chat`, `simulate`) | Antigravity | ✅ code+unit (⏳ DB E2E after migrate) | src/app/api/matches/**, src/lib/validation/match.ts | `phase4.test.ts` 9/9 passed (400/401/403/422/429 contracts) |
| T4.2 | Rate limiter (5/10s → 429) & local moderation fallback (→ 422) | Antigravity | ✅ | src/server/chat/rate-limit.ts, src/server/ai/moderation.ts | sliding-window & abusive/spam filter tested |
| T4.3 | Prediction window lock & `10/3/0` scoring service | Antigravity | ✅ | src/server/predictions/service.ts | over-window lock, enum mapping & scoring tested |
| T5.1 | Grounded Ask the Match & numeric hallucination guard (M6) | Antigravity | ✅ code+unit (⏳ DB E2E after migrate) | src/server/ai/{facts,ask}.ts, src/app/api/matches/[id]/ask/route.ts | `ai-grounding.test.ts` 7/7 passed (all 8 intents, unsupported, empty, numeric guard, 400 validation) |
| T5.2 | AI innings summary — exactly 3 highlights, cached (G2) | Antigravity | ✅ code+unit (⏳ DB E2E after migrate) | src/server/ai/innings-summary.ts, src/app/api/matches/[id]/summary/route.ts | batting/bowling/match grounded highlights + upsert cache |
| T6.1 | Wicket push notifications (B1) | Antigravity | ✅ code+unit (⏳ live VAPID) | src/server/push/*, src/lib/push/client.ts, src/app/api/push/**, src/components/notifications/* | dedupe per ball, 410 pruning, opt-in toggle, post-commit hook |
| T6.2 | Offline PWA scorecard (B2) | Antigravity | ✅ code+unit | src/app/manifest.ts, src/app/icons/[size]/route.tsx, public/sw.js, src/lib/offline/*, src/components/live/*, src/app/live/page.tsx | manifest, icons, SW cache, stale/offline labelling never shown as live |
| T6.3 | Voice Ask the Match + text fallback (B3) | Antigravity | ✅ code+unit | src/lib/voice/speech.ts, src/components/ask/ask-panel.tsx, src/app/ask/page.tsx | SpeechRecognition + speechSynthesis + text fallback |
| T7.1 | All 8 dark broadcast UI pages + mobile nav + Live commentary/over summaries | Antigravity | ✅ | src/app/{login,signup,predictions,leaderboard,chat,admin}/page.tsx, src/lib/auth/client.ts, app-shell.tsx, live-scorecard.tsx | all 8 pages built, accessible, responsive, zero placeholder controls |
| T8.1 | `PrismaSimulatorStore` (`SELECT ... FOR UPDATE`, auto over scoring) & active-socket ticker in `runtime.ts` | Antigravity | ✅ code+unit (⏳ live DB migration pending approval) | src/server/cricket/prisma-simulator-store.ts, src/server/realtime/runtime.ts, tests/unit/over-scoring.test.ts | over-completion detection + 50-client local WS benchmark tested |
| T8.2 | 50-client concurrent WebSocket load-test script | Antigravity | ✅ script ready (⏳ prod run after redeploy) | scripts/load-test.ts | supports `--url`, `--clients`, `--duration`, deliberate disconnect/reconnect |
| T8.3 | `ARCHITECTURE.md`, `WALKTHROUGH.md` (15 Q&As), `SUBMISSION_CHECKLIST.md`, `README.md` | Antigravity | ✅ | ARCHITECTURE.md, WALKTHROUGH.md, SUBMISSION_CHECKLIST.md, README.md | honestly separates Implemented / Locally Tested / Production-Verified |
| T8.4 | Live Prisma migration, seed, Vercel env vars, redeploy & prod 50-client test | Owner + Antigravity | ⚠️ awaiting explicit approval | — | strictly blocked until owner approves DB write & Vercel deploy |
