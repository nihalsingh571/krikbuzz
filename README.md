# Krikbuzz Live

**Krikbuzz Live** is a real-time cricket platform featuring ball-by-ball updates over native WebSockets, sequence-based reconnection replay, interactive over predictions, live leaderboards, moderated fan chat, database-grounded AI match analysis, live Match Insights, offline PWA scorecards, wicket push notifications, and voice-enabled match interaction.

- **Live Production App (Incognito-Ready):** [https://krikbuzz-ecru.vercel.app/](https://krikbuzz-ecru.vercel.app/)
- **Repository:** [https://github.com/nihalsingh571/krikbuzz](https://github.com/nihalsingh571/krikbuzz)
- **Documentation:** [ARCHITECTURE.md](./ARCHITECTURE.md) · [SUBMISSION_CHECKLIST.md](./SUBMISSION_CHECKLIST.md)

---

## Screenshots (Live Production)

### 3D Animated Match Centre Homepage
Interactive 3D mouse-responsive fixture card, animated stadium perspective grid and floodlights (`prefers-reduced-motion` aware), and cinematic zoom transition into the Live Match Centre.

![Krikbuzz Live 3D Homepage](./docs/screenshots/homepage-3d.jpg)

### Live Match Centre & Real-Time Wicket Push Notification (B1)
Live scoreboard, recent deliveries, ball-by-ball commentary, over summaries, and a real browser Web Push notification (`WICKET! S. Nair stumped`) delivered via Service Worker + VAPID from `krikbuzz-ecru.vercel.app`.

![Krikbuzz Live Match Centre with Wicket Push Notification](./docs/screenshots/live-centre-wicket-push.jpg)

### Live Match Insights
Real-time heuristic win probability, next-over projections (projected runs, boundary chance, wicket risk), and runs-per-over bar chart with wicket indicators computed directly from the live stream.

![Krikbuzz Live Match Insights](./docs/screenshots/match-insights.png)

### Live Ball-by-Ball Commentary & Over Summaries
Real-time scorecard with live overs, run rate, projected T20 total, recent deliveries strip, ball-by-ball commentary feed, and per-over summaries.

![Krikbuzz Live Ball-by-Ball Commentary](./docs/screenshots/live-commentary.png)

### Ask the Match AI (Text & Voice)
Database-grounded match Q&A powered by Gemini (`gemini-3.1-flash-lite`) with numeric hallucination guards, deterministic fallbacks, and browser voice input/readout.

![Krikbuzz Live Ask the Match AI](./docs/screenshots/ask-the-match.jpg)

---

## Feature Status

| Requirement | Description | Automated Tests | Production (`krikbuzz-ecru.vercel.app`) |
|---|---|---|---|
| **M1 — Auth & Roles** | Signup, login, `bcryptjs` hashing, HS256 JWT (`jose`), server-enforced `FAN` / `ADMIN` RBAC (`401`/`403`) | ✅ `auth.test.ts` (6), `production-fixes.test.ts` | ✅ Live |
| **M2 — Live Cricket Engine** | Always-live T20 demo (`id: demo`), monotonic `seq` (never resets), `cycleId` isolation, Postgres `SELECT ... FOR UPDATE`, 2.5s cadence | ✅ `engine.test.ts` (7), `simulator-concurrency.test.ts` (3), `over-scoring.test.ts` | ✅ Live (continuous cycles persisted in Supabase) |
| **M3 — Native WebSocket Realtime** | Native `/ws?matchId=<id>&since=<seq>` (no Socket.IO), subscribe-and-buffer race prevention, reconnect replay, dedupe, stall watchdog | ✅ `socket-session.test.ts` (6), `reconnect.test.ts` (2), 50-client local test (`max 18ms`) | ✅ Live |
| **M4 — Predictions & Leaderboard** | Next-over run buckets (`0-5`, `6-10`, `11+`), window lock, `UNIQUE(userId, matchId, cycleId, innings, over)`, `10 / 3 / 0` server scoring | ✅ `phase4.test.ts` (9), `over-scoring.test.ts` | ✅ Live |
| **M5 — Fan Chat & Moderation** | Realtime match chat, 5 msgs / 10s rate limit (`HTTP 429`), Gemini AI moderation (`HTTP 422`) + deterministic local regex fallback | ✅ `phase4.test.ts`, `gemini-integration.test.ts` (9) | ✅ Live |
| **M6 — Grounded AI Commentary & Ask** | Async Gemini `gemini-3.1-flash-lite` ball commentary (never blocks feed) + Postgres-grounded Ask the Match with `verifyNumericGrounding()` & fallbacks | ✅ `ai-grounding.test.ts` (7), `gemini-integration.test.ts` (9) | ✅ Live |
| **M7 — Product Quality** | Responsive dark broadcast UI (`#080B10`, `#111720`, `#B7F34A`, `#35C9E8`), skeletons, empty/error states, ARIA & keyboard accessibility | ✅ `tsc`, `eslint`, `next build` | ✅ Live |
| **G1 — Redis Pub/Sub Scaling** | Upstash Redis TCP/TLS (`ioredis`) cross-instance fan-out + atomic Lua lease renewal + Postgres tail-poll recovery | ✅ `two-instance.test.ts` (2), `production-fixes.test.ts` | ✅ Live |
| **G2 — AI Innings Summary** | Exactly 3 grounded highlights (batting, bowling, tempo) generated at innings completion, cached in Postgres, shown on `/live` | ✅ `ai-grounding.test.ts`, `gemini-integration.test.ts` | ✅ Live |
| **B1 — Wicket Push Notifications** | VAPID Web Push + Service Worker (`/sw.js`), `UNIQUE(ballId)` + browser tag dedupe, automatic `404`/`410` pruning | ✅ `phase6-bonuses.test.ts` (6), `push-notifications.test.ts` (5) | ✅ Live (verified in Chrome screenshot above) |
| **B2 — Offline PWA Scorecard** | Installable PWA (`manifest.ts`, `/icons/[size]`, `public/sw.js`), `localStorage` snapshot cache, explicit Offline/Stale banner with timestamp | ✅ `phase6-bonuses.test.ts` | ✅ Live |
| **B3 — Voice Ask the Match** | Web Speech API microphone input + `speechSynthesis` readout + full text fallback | ✅ `phase6-bonuses.test.ts` | ✅ Live |
| **Bonus Polish** | Live Match Insights (win probability, next-over projections, runs-per-over chart) & 3D animated homepage | ✅ `match-insights.test.ts` (5), `home-3d.test.ts` (5) | ✅ Live |

**Total automated test suite:** 16 test files · **79 passing tests** (CI verified on GitHub Actions).

---

## Tech Stack

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Lucide React
- **Realtime:** Native WebSocket protocol (`@vercel/functions` `upgradeWebSocket` on Vercel; `ws` locally via `server.ts`) — **no Socket.IO**
- **Backend:** Next.js Route Handlers, Zod validation, HS256 JWT (`jose`), `bcryptjs`, `web-push`
- **Database & Cache:** Supabase PostgreSQL (Prisma 7 + `@prisma/adapter-pg` + `pg`), Upstash Redis (`ioredis` TCP/TLS `rediss://`)
- **AI:** Google Gemini (`gemini-3.1-flash-lite` via server-side `v1beta` REST, `x-goog-api-key`, `AbortSignal.timeout`, per-bucket rate limits, 429 circuit breaker, numeric hallucination guard) + deterministic fallbacks for every AI feature
- **Testing & CI:** Vitest, TypeScript (`tsc --noEmit`), ESLint, GitHub Actions

---

## Demo Access & Test Logins

The live deployment at [https://krikbuzz-ecru.vercel.app/](https://krikbuzz-ecru.vercel.app/) works directly in an **incognito browser window** with no login required to view the live match, ball-by-ball commentary, Match Insights, leaderboard, or Ask the Match AI.

- **Fan account (self-service):** Visit `/signup` and register any email/password/name (takes ~5 seconds). Signup always assigns the `FAN` role on the server — client-supplied roles are rejected. Use this account to submit over predictions (`/predictions`) and post in Fan Zone chat (`/chat`).
- **Admin account (`/admin` and `POST /api/matches/:id/simulate`):** Seeded exclusively via server environment variables (`ADMIN_EMAIL` and `ADMIN_PASSWORD` in `prisma/seed.ts`). Production admin credentials are **never committed** to this repository; evaluators running locally can set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env.local` and run the seed script below.

---

## Local Setup

### Prerequisites
- Node.js `>= 22.12.0`
- npm
- PostgreSQL database (Supabase or local Postgres) and optional Upstash Redis / Gemini API key / VAPID keys

### 1. Clone & install
```bash
git clone https://github.com/nihalsingh571/krikbuzz.git
cd krikbuzz
npm install
```

### 2. Configure environment variables
Copy [`.env.example`](./.env.example) to `.env.local` and populate your values (never commit `.env.local`):
```bash
cp .env.example .env.local
```

Key variables (see [`.env.example`](./.env.example) for the complete list):
- `DATABASE_URL` — Supabase Transaction Pooler (`:6543?pgbouncer=true`) for runtime queries
- `DIRECT_URL` — Supabase Direct connection (`:5432`) for Prisma migrations
- `REDIS_URL` — Upstash Redis TCP/TLS (`rediss://...`) for G1 Pub/Sub & leases (falls back locally if unset)
- `JWT_SECRET` — Random 48+ byte secret for HS256 JWT signing
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — Seeded admin account credentials
- `GEMINI_API_KEY` — Optional Google Gemini API key (deterministic fallbacks operate automatically if unset)
- `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` — Optional Web Push keys (generate with `npx web-push generate-vapid-keys`)

### 3. Run database migrations & seed
```bash
npx prisma generate
node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy
node --env-file=.env.local node_modules/tsx/dist/cli.mjs prisma/seed.ts
```

### 4. Start the local server (Next.js + native `/ws`)
```bash
npm run dev
```
Open `http://localhost:3000`.

### 5. Run verification & load tests
```bash
npm run typecheck      # tsc --noEmit
npm run lint           # eslint .
npm test               # vitest run (16 files, 79 tests)
npm run build          # prisma generate && next build

# Smoke test & 50-client concurrent WebSocket test
npx tsx scripts/smoke.ts http://localhost:3000
npx tsx scripts/load-test.ts --url http://localhost:3000 --clients 50 --duration 12
```

---

## Required API & WebSocket Endpoints

All mandatory endpoints and contracts are preserved verbatim on the single public origin:

| Method & Path | Auth | Contract / Behavior |
|---|---|---|
| `GET /api/health` | Public | Returns `{ "status": "ok" }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `{ token, user }` (always `FAN`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `{ token, user }` |
| `GET /api/matches` | Public | Lists matches with live score, `lastSeq`, `cycleId`, `simulatorStatus` |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ balls: [...] }` with `seq > since` in ascending order |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Native WebSocket stream (`hello`, replayed `ball`s, `replay-complete`, live `ball`/`chat`/`commentary`) |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket: "0-5" \| "6-10" \| "11+" }` |
| `GET /api/matches/:id/leaderboard` | Public | Server-computed rankings from persisted `PredictionResult` rows |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` — 5 msgs/10s (`429`), AI + regex moderation (`422`) |
| `POST /api/matches/:id/ask` | Public | `{ question }` → `{ answer, intent, grounded: true, source }` |
| `GET /api/matches/:id/summary` | Public | Cached 3-highlight innings summary (G2) |
| `POST /api/matches/:id/simulate` | `ADMIN` | Server-enforced admin simulator control (`401`/`403` for non-admins) |
| `GET /api/push/public-key` · `POST/DELETE /api/push/subscribe` | Public / Optional Bearer | Web Push VAPID public key & subscription management (B1) |

---

## Known Limitations

- **Vercel Hobby 300s WebSocket limit:** Individual WebSocket function invocations cap at 300 seconds (`maxDuration = 300`). `MatchStreamClient` reconnects automatically with jittered exponential backoff using `since=<lastSeq>` and replays any missed balls without duplicates.
- **No permanent background worker on Vercel:** The demo simulator advances transactionally via Redis atomic lease + Postgres `SELECT ... FOR UPDATE` while at least one viewer socket is connected (or when an admin invokes `POST /api/matches/:id/simulate`).
- **Free-tier quotas:** Supabase free tier pauses after prolonged inactivity, Upstash free tier has daily command limits, and Gemini free tier enforces per-minute request quotas (handled gracefully by our 60s circuit breaker and deterministic fallbacks).

---

## AI Usage Log

This project was built incrementally with AI coding assistance under human architectural direction, code review, and live verification:

- **Where AI assisted:** Scaffolding Next.js route handlers, Prisma schema & migrations, pure TypeScript cricket engine/insights calculations, dark broadcast UI components, 3D canvas stadium background, unit/integration tests, and documentation drafts.
- **What was independently verified by engineering checks:**
  - Every commit was gated by `tsc --noEmit`, `eslint`, Vitest (79 tests across 16 files), production `next build`, and GitHub Actions CI.
  - Database connectivity (`SELECT 1` on Supabase `:6543` and `:5432`), Prisma migrations, and idempotent seeding were verified against live Supabase.
  - Redis `PING`, Pub/Sub, and atomic Lua lease renewal were verified against live Upstash Redis.
  - Gemini `gemini-3.1-flash-lite` live API responses were tested across moderation (including fixing a 3s timeout that caused subtle-abuse fallback), grounded Ask the Match, async commentary, 3-highlight innings summaries, and free-tier 429 circuit-breaker fallback.
  - End-to-end production WebSockets, Match Insights, 3D homepage, and real Chrome Web Push wicket notifications (including fixing a `web-push` ESM default-import bug caught by unit tests) were verified live on `https://krikbuzz-ecru.vercel.app/`.
  - Secret hygiene was verified across `.gitignore`, `.next/static/` build bundles (0 leaks), and full Git history.
