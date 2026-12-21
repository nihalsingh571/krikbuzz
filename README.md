# Krikbuzz Live

A real-time cricket platform featuring ball-by-ball updates over native WebSockets, sequence-based reconnection replay, interactive over predictions, live leaderboards, moderated fan chat, and database-grounded AI match analysis.

> **Live PoC URL:** `https://krikbuzz-seven.vercel.app` (Phase 0 native `/ws` & `/api/health` verified)
> **Specification:** [BRIEF.md](./BRIEF.md) · **Plan:** [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) · **Tasks:** [TASKS.md](./TASKS.md)

---

## Current Status

| Phase | Area | Status |
|---|---|---|
| Phase 0 | Scaffold, `/api/health`, native WebSocket `/ws` PoC (local + live Vercel) | ✅ Verified |
| Phase 1 | Dark broadcast design system, Prisma 7 schema, JWT/bcrypt auth & RBAC | ✅ Local + unit tested |
| Phase 2 | Deterministic T20 cricket engine + scorecard/prediction scoring helpers | ✅ Local + unit tested |
| Phase 2b | Durable Postgres simulator + Redis lease | ⏳ Waiting for Supabase & Upstash env vars |
| Phase 3 | Redis Pub/Sub cross-instance bridge + browser reconnect hook | ⏳ Pending |
| Phase 4 | Matches, balls, predictions, leaderboard, chat + moderation APIs | ⏳ Pending |
| Phase 5 | AI Ask the Match (grounded), commentary enhancements, innings summary (G2) | ⏳ Pending |
| Phase 6 | Wicket push (B1), offline PWA scorecard (B2), voice Ask (B3) | ⏳ Pending |
| Phase 7–8 | Full UI pages, polish, 50-client load test, `ARCHITECTURE.md`, `WALKTHROUGH.md` | ⏳ Pending |

---

## Tech Stack

- **Frontend:** Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, Lucide React
- **Realtime:** Native WebSocket protocol (`@vercel/functions` `upgradeWebSocket` on Vercel, `ws` locally via `server.ts`) — **no Socket.IO**
- **Backend:** Next.js Route Handlers, Zod validation, HS256 JWT (`jose`), `bcryptjs`
- **Database & Cache:** Supabase PostgreSQL (Prisma 7 ORM), Upstash Redis (Pub/Sub + lease + rate limiting)
- **AI:** Gemini API (optional free tier) with deterministic fallbacks
- **Testing & CI:** Vitest, TypeScript (`tsc --noEmit`), ESLint, GitHub Actions

---

## Local Setup

### Prerequisites
- Node.js `>= 22.12.0`
- npm

### Install & run
```bash
npm install
cp .env.example .env.local   # fill in values when cloud services are ready
npm run dev                  # starts server.ts (Next.js + native /ws)
```

### Verification commands
```bash
npm run lint
npm run typecheck
npm test
npm run build
```

### Database commands (once `DATABASE_URL` and `DIRECT_URL` are set)
```bash
npx prisma validate
npx prisma generate
npx prisma migrate dev --name init
npx tsx prisma/seed.ts
```

### Smoke test (local or deployed)
```bash
npx tsx scripts/smoke.ts http://localhost:3000
npx tsx scripts/smoke.ts https://krikbuzz-seven.vercel.app
```

---

## Environment Variables

See [.env.example](./.env.example) for the full template. Never commit `.env.local` or real credentials.

| Variable | Required for | Notes |
|---|---|---|
| `DATABASE_URL` | Runtime DB | Supabase transaction pooler (`:6543`) |
| `DIRECT_URL` | Prisma migrations | Supabase direct/session URL (`:5432`) |
| `REDIS_URL` | Pub/Sub & leases | Upstash TCP/TLS URL (`rediss://...`) |
| `JWT_SECRET` | Auth | Long random secret (`>= 16` chars) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Seeding admin | Never hardcoded or accepted via signup |
| `GEMINI_API_KEY` | Optional AI | Deterministic fallbacks used when unset |
| `VAPID_*` | Wicket push (B1) | Generate with `npx web-push generate-vapid-keys` |
| `FRONTEND_ORIGIN` | Origin checks | e.g. `http://localhost:3000` or Vercel URL |

---

## Verified Test Results (Current Commit)

- `npx prisma validate` & `npx prisma generate`: exit `0`
- `npx tsc --noEmit`: exit `0`
- `npx eslint`: exit `0`
- `npm test` (`vitest run`): **5 files / 22 tests passed** (in-process WS max latency `5ms` over 143 deliveries)
- `npx next build`: exit `0`
- Live Vercel PoC (`https://krikbuzz-seven.vercel.app`):
  - `GET /api/health` → `{ "status": "ok" }`
  - `WS wss://krikbuzz-seven.vercel.app/ws?matchId=demo&since=0` → `hello,replay-complete` in `1321ms` (cold start)

---

## Known Limitations

- Vercel Hobby caps WebSocket function invocations at **300 seconds** (`maxDuration = 300`); clients automatically reconnect using `since=<lastSeq>`.
- Vercel Functions cannot run a permanent background `setInterval` simulator; the upcoming simulator ticks transactionally via a DB schedule + Redis lease while viewers are connected (or via admin `POST /api/matches/:id/simulate`).
- Free-tier Supabase projects pause after inactivity, and Upstash free tier has command quotas.
- Database-backed endpoints (`/api/auth/*`, future match/prediction/chat routes) require Supabase env vars to execute against live data.

---

## AI Usage Log

Built incrementally with AI coding assistance under human review. Generated code is verified with automated Vitest suites, TypeScript strict checking, ESLint, production `next build`, and live endpoint smoke tests.
