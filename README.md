# Krikbuzz Live

A real-time cricket platform featuring ball-by-ball updates over native WebSockets, sequence-based reconnection replay, interactive over predictions, live leaderboards, moderated fan chat, database-grounded AI match analysis, offline PWA scorecards, wicket push notifications, and voice-enabled match interaction.

> **Production URL:** `https://krikbuzz-ecru.vercel.app/` (deployed on Vercel; Gemini AI & Phase 8 fixes verified locally and awaiting production deployment)
> **Docs:** [BRIEF.md](./BRIEF.md) · [ARCHITECTURE.md](./ARCHITECTURE.md) · [WALKTHROUGH.md](./WALKTHROUGH.md) · [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) · [TASKS.md](./TASKS.md) · [SUBMISSION_CHECKLIST.md](./SUBMISSION_CHECKLIST.md)

---

## Feature Status (Implemented vs. Locally Tested vs. Production-Verified)

| Phase / Feature | Implemented | Locally Tested | Production-Verified |
|---|---|---|---|
| Phase 0 — `/api/health` & native `/ws` PoC | ✅ | ✅ | ✅ (`https://krikbuzz-seven.vercel.app`) |
| Phase 1 — Dark broadcast design system, Prisma 7 (`PrismaPg`), Auth & RBAC (`M1`) | ✅ | ✅ (`SELECT 1` live `:6543` PASS, `auth.test.ts` 6/6) | ⏳ Pending migration + redeploy |
| Phase 2 — Deterministic T20 engine + `PrismaSimulatorStore` (`M2`) | ✅ | ✅ (`engine.test.ts` 7/7, `simulator-concurrency.test.ts` 3/3, `over-scoring.test.ts`) | ⏳ Pending migration + seed |
| Phase 3 — Native WS replay, Redis Pub/Sub (`G1`), reconnect client (`M3`) | ✅ | ✅ (Upstash `PING`+Pub/Sub PASS, 10-client & 50-client local WS tests) | ⏳ Pending Vercel env vars + redeploy |
| Phase 4 — Matches, Balls, Predictions (`M4`), Leaderboard, Chat + Moderation + 5/10s Rate Limit (`M5`) | ✅ | ✅ (`phase4.test.ts` 9/9) | ⏳ Pending migration + redeploy |
| Phase 5 — Grounded Ask the Match (`M6`) & 3-Highlight Innings Summary (`G2`) | ✅ | ✅ (`ai-grounding.test.ts` 7/7) | ⏳ Pending migration + redeploy |
| Phase 6 — Wicket Push (`B1`), Offline PWA Scorecard (`B2`), Voice Ask (`B3`) | ✅ | ✅ (`phase6-bonuses.test.ts` 6/6) | ⏳ Pending redeploy + VAPID keys |
| Phase 7 — All 8 dark broadcast UI pages (`/`, `/live`, `/predictions`, `/leaderboard`, `/chat`, `/ask`, `/admin`, `/login`, `/signup`) | ✅ | ✅ (`tsc`, `eslint`, `next build`) | ⏳ Pending redeploy |
| Phase 8 — `ARCHITECTURE.md`, `WALKTHROUGH.md`, `SUBMISSION_CHECKLIST.md`, 50-client load script | ✅ | ✅ | ⏳ Live 50-client test pending redeploy |

---

## Tech Stack

- **Frontend:** Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, Lucide React
- **Realtime:** Native WebSocket protocol (`@vercel/functions` `upgradeWebSocket` on Vercel, `ws` locally via `server.ts`) — **no Socket.IO**
- **Backend:** Next.js Route Handlers, Zod validation, HS256 JWT (`jose`), `bcryptjs`, `web-push`
- **Database & Cache:** Supabase PostgreSQL (Prisma 7 + `@prisma/adapter-pg` + `pg`), Upstash Redis (`ioredis` TCP/TLS `rediss://`)
- **AI:** Google Gemini (`gemini-3.1-flash-lite` via `v1beta` REST with `x-goog-api-key`, strict timeouts, rate budgets, 429 cooldown circuit breaker, numeric hallucination guard) + deterministic fallbacks for every AI feature
- **Testing & CI:** Vitest, TypeScript (`tsc --noEmit`), ESLint, GitHub Actions

---

## Local Setup

### Prerequisites
- Node.js `>= 22.12.0`
- npm

### Install & run
```bash
npm install
cp .env.example .env.local   # fill in Supabase, Upstash, JWT_SECRET, ADMIN_*
npm run dev                  # starts server.ts (Next.js + native /ws)
```

### Verification commands
```bash
npm run lint
npm run typecheck
npm test
npm run build
```

### Database migration & seed (run only when ready to initialize tables)
```bash
npx prisma validate
npx prisma generate
npx prisma migrate dev --name init
node --env-file=.env.local node_modules/tsx/dist/cli.mjs prisma/seed.ts
```

### Smoke & 50-client load test scripts
```bash
npx tsx scripts/smoke.ts http://localhost:3000
npx tsx scripts/load-test.ts --url http://localhost:3000 --clients 50 --duration 12
```

---

## API Contract Summary

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` · `POST /api/auth/login`
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>`
- `WS /ws?matchId=<id>&since=<seq>`
- `POST /api/matches/:id/predictions` (`0-5 | 6-10 | 11+`, Bearer auth)
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` (Bearer auth, 5/10s → `429`, moderation → `422`)
- `POST /api/matches/:id/ask` (grounded `{ answer }`)
- `GET /api/matches/:id/summary` (3-highlight innings summary, G2)
- `POST /api/matches/:id/simulate` (`ADMIN` only: `401` / `403`)
- `GET /api/push/public-key` · `POST/DELETE /api/push/subscribe` (B1)

---

## Known Limitations

- Vercel Hobby caps WebSocket function invocations at **300 seconds** (`maxDuration = 300`); `MatchStreamClient` reconnects automatically using `since=<lastSeq>`.
- No permanent background worker runs on Vercel; the demo simulator ticks transactionally via Redis lease + Postgres `SELECT ... FOR UPDATE` while sockets are connected (or via admin `POST /api/matches/:id/simulate`).
- Free-tier Supabase projects pause after inactivity and Upstash free tier has command quotas.
- Production database migration, seeding, Vercel env configuration, and live 50-client deployed testing are intentionally pending explicit owner approval.

---

## AI Usage Log

Built incrementally with AI coding assistance under human architectural direction and review. Every phase was verified locally with `tsc --noEmit`, `eslint`, Vitest test suites, production `next build`, and live read-only infrastructure checks (`SELECT 1` on Supabase `:6543` and `:5432`, Upstash `PING` + Pub/Sub, and Phase 0 Vercel `/ws` smoke test).
