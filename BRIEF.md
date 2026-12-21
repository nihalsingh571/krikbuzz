# Krikbuzz Live — Project Brief & Authoritative Contract

> **Purpose:** Authoritative specification for **Krikbuzz Live**, a real-time cricket platform built for competition evaluation (**50% working application + 50% 20-minute AI technical walkthrough**). Every mandatory route, field, rule, bonus feature, and deployment constraint is recorded here so nothing is renamed, omitted, or weakened.

---

## 1. Mandatory API & WebSocket Contracts

All public endpoints are served from **one public Vercel origin** (e.g., `https://krikbuzz-seven.vercel.app`). Evaluators must never need a separate backend URL.

| Endpoint | Auth | Request | Response |
|---|---|---|---|
| `GET /api/health` | Public | — | `{ "status": "ok" }` |
| `POST /api/auth/signup` | Public | `{ "email": "...", "password": "...", "name": "..." }` | `{ "token": "...", "user": { ... } }` (`201`). **Never accepts `role` from client.** |
| `POST /api/auth/login` | Public | `{ "email": "...", "password": "..." }` | `{ "token": "...", "user": { ... } }` (`200`) |
| `GET /api/matches` | Public | — | Match list including `demo` |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Query `since` (integer) | `{ "balls": [...] }` — every ball with `seq > since`, ascending |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Query `matchId`, `since` | Native WebSocket (`ws` protocol; **no Socket.IO**). Ball event: `{ "type": "ball", "seq": <int>, "matchId": "<id>", "cycleId": <int>, "delivery": { ... }, "persistedAt": "<ISO>" }` |
| `POST /api/matches/:id/predictions` | Bearer (`FAN`/`ADMIN`) | `{ "innings": 1, "over": 1, "bucket": "0-5" \| "6-10" \| "11+" }` | Persisted prediction |
| `GET /api/matches/:id/leaderboard` | Public | — | Server-computed rankings from persisted prediction results |
| `POST /api/matches/:id/chat` | Bearer (`FAN`/`ADMIN`) | `{ "text": "..." }` | Persisted chat message; `429` if rate-limited (>5 msgs / 10s); `422` if moderated/blocked |
| `POST /api/matches/:id/ask` | Public / Bearer | `{ "question": "..." }` | `{ "answer": "..." }` — grounded strictly in persisted match facts |
| `POST /api/matches/:id/simulate` | Bearer (`ADMIN` only) | Action payload (`start` / `pause` / `reset-cycle` / `step`) | Updated simulator state; `401` unauthenticated, `403` non-admin |

---

## 2. Mandatory Features (M1–M7)

> **Audit note:** The original prompt explicitly numbers `M1`–`M6` in §6; `M7` below explicitly tracks the mandatory deployment, testing, and security acceptance gate from §§9–10 so `M1–M7` are all traceable.

### M1. Authentication & Roles
- Signup and login with bcrypt password hashing and HS256 JWT Bearer tokens.
- Two roles: `FAN` and `ADMIN`.
- Server-enforced authorization (`requireAuth`, `requireAdmin`).
- Admin seeded strictly from `ADMIN_EMAIL` / `ADMIN_PASSWORD` environment variables.
- Signup strictly rejects/ignores any client-supplied `role`.

### M2. Live Cricket Engine
- Realistic T20 demo match with match ID `demo` and two innings.
- Generates at least one delivery every 3 seconds while active (2.5 s target).
- Loops demo cycles indefinitely with a unique `cycleId` per cycle.
- `seq` is strictly increasing per match and **never resets** across cycles.
- Persists every delivery to PostgreSQL.
- Correctly handles legal deliveries, wides, no-balls, byes, leg-byes, wickets, free-hit runout rule, boundaries, extras, innings transitions, overs (from legal balls), and run rates (CRR/RRR).
- Deterministic and replayable given `(cycleSeed, seq)`.
- Concurrency-safe: crashes or duplicate invocations cannot produce duplicate `seq` values or deliveries.

### M3. Realtime Delivery & Recovery
- Native WebSockets on `/ws?matchId=<id>&since=<seq>` (NOT Socket.IO).
- Target fan-out latency `< 1s` under tested conditions.
- Clients track latest received `seq` and recover all missed deliveries on reconnect.
- Guaranteed ordering and deduplication by `seq`.
- **Replay/live race prevention:**
  1. Subscribe to live hub and buffer incoming events.
  2. Query historical deliveries with `seq > since` from PostgreSQL.
  3. Replay missing deliveries in ascending order.
  4. Flush buffered live events, dropping `seq <= lastSent`.
  5. Switch to live streaming with gap repair on unexpected `seq` jumps.

### M4. Predictions & Leaderboard
- Predict total-run bucket (`0-5`, `6-10`, `11+`) for the next over.
- Prediction window opens during the current over and locks when the target over starts.
- Unique constraint: `(userId, matchId, cycleId, innings, over)`.
- Scoring rules:
  - Exact bucket: **10 points**
  - Adjacent bucket: **3 points**
  - Otherwise: **0 points**
- Leaderboard calculated strictly from persisted prediction results; never trusts client scores.

### M5. Fan Chat & Moderation
- Realtime match-specific chat backed by PostgreSQL persistence.
- Rate limit: maximum **5 messages per user per 10 seconds** (`HTTP 429`).
- AI moderation for abusive content (`HTTP 422` when blocked).
- Deterministic local word-filter fallback when AI provider is unavailable.
- Input validation on length and content.

### M6. AI Commentary & Ask the Match
- **Ball commentary:** concise single line per delivery, using only delivery facts. Never blocks persistence or WebSocket fan-out; uses deterministic templates when AI is unavailable. Avoids one LLM call per ball.
- **Ask the Match:** answers factual questions (top scorer, wickets fallen, current run rate, top wicket-taker, runs in last over, current partnership) using database queries and deterministic math. LLM may classify/phrase only; must not invent statistics. Clearly states when available match data does not support a question.

### M7. Verification, Security & Single-Origin Deployment
- Unit, API, auth/RBAC, WebSocket reconnect/replay, simulator concurrency, prediction scoring, chat moderation/rate-limit, AI grounding, and offline PWA tests.
- 50-client concurrent WebSocket test against the deployed URL with measured (never fabricated) latency results (target `< 1s`).
- Security hygiene: Zod input validation, server-side authorization, no mass assignment, no secrets in Git/browser bundles, origin checks, rate limiting.
- Single public Vercel URL serving both frontend, REST APIs, and native `/ws`.

---

## 3. Bonus Features (30 Points Total)

### Explicit Bonuses (B1–B3)
- **B1. Wicket push notifications:** opt-in permission prompt, Web Push + service worker notification on wicket with match context, deduplicated per ball (`WicketNotification.ballId` unique), graceful handling when denied.
- **B2. Offline PWA scorecard:** installable PWA manifest + service worker caching app shell and latest scorecard, displays last-updated timestamp, clearly marks stale/offline data, recovers fresh data on reconnect.
- **B3. Voice Ask the Match:** browser speech recognition converts spoken question into `POST /api/matches/:id/ask`, displays recognized transcript, reads answer aloud via speech synthesis, falls back cleanly to text input.

### Architecture Bonuses (G1–G2)
- **G1. Redis Pub/Sub:** cross-instance event fan-out via Upstash Redis. PostgreSQL remains source of truth; Redis loss must not corrupt match history. Verified with a two-instance test.
- **G2. AI innings summary:** at innings completion, generate **exactly 3 highlights** covering key batting, bowling, and match events grounded in persisted stats. Cached per `(matchId, cycleId, innings)` with deterministic fallback.

---

## 4. Deployment & Serverless Constraints

- **Stack:** Next.js App Router, React, TypeScript, Tailwind CSS 4, Lucide React, Zod, JWT (`jose`) + bcrypt, Prisma ORM, Supabase PostgreSQL, Upstash Redis, Gemini API (optional free tier), GitHub Actions CI.
- **Single public URL:** hosted on Vercel (`upgradeWebSocket` from `@vercel/functions` on Fluid compute serves `/ws` directly on the same origin).
- **No permanent Node.js processes or in-memory match state.**
- **No infinite `setInterval` simulator inside a Vercel Function.** Simulator uses a DB-backed schedule (`SimulatorState`) + Redis lease + row lock (`SELECT ... FOR UPDATE`) + unique `(matchId, seq)` constraint.
- **Function max duration:** Hobby plan caps WebSocket invocations at **300 seconds** (`maxDuration = 300`); clients reconnect automatically with `since=<lastSeq>`.
- **Zero committed secrets:** all credentials live in `.env.local` (gitignored) or Vercel environment variables. Never put secrets in `NEXT_PUBLIC_*`.
- **Free-tier honesty:** document free-tier availability limits, cold starts, and quotas accurately. Never fabricate benchmark numbers or claim untested features are complete.

---

## 5. Required Documentation & Deliverables

- `BRIEF.md` (this file)
- `IMPLEMENTATION_PLAN.md`
- `TASKS.md`
- `README.md`
- `ARCHITECTURE.md` (Phase 8)
- `WALKTHROUGH.md` (Phase 8 — 20-minute technical walkthrough prep)
- `SUBMISSION_CHECKLIST.md` (Phase 8)
- Clean, genuine Git commit history on `https://github.com/nihalsingh571/krikbuzz.git`
