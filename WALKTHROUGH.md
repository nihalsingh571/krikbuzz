# Krikbuzz Live — 20-Minute Technical Walkthrough Guide

> Everything in this guide maps directly to the actual files and verified test results in this repository.

## Suggested 20-Minute Pacing
- **0–3 min:** Product demo (Home → Live Match Centre → Predictions → Leaderboard → Fan Chat → Ask AI with Voice → Admin Console).
- **3–7 min:** System architecture, single-origin Vercel topology, Prisma 7 + `PrismaPg` data model.
- **7–12 min:** Native `/ws` protocol, race-free replay handshake, durable `SELECT ... FOR UPDATE` simulator, prediction window locking & scoring.
- **12–16 min:** Grounded AI (facts calculator + hallucination guard), G1 Redis Pub/Sub, G2 Innings Summary, B1–B3 bonuses.
- **16–20 min:** Security/RBAC, failure handling, scaling to 100,000 fans, honest free-tier trade-offs.

---

## 3-Minute Product Demo Script
1. **Home (`/`)**: Show dark broadcast design system (`#080B10` / `#111720` / `#B7F34A` / `#35C9E8`), `demo` T20 fixture, and single-origin `/ws` + `/api/health`.
2. **Live Match Centre (`/live`)**: Show live score, overs, CRR, recent deliveries, ball-by-ball commentary, over summaries, connection status badge, and **Enable wicket alerts** (B1). Toggle browser offline to show cached scorecard with explicit **Offline / Last ball recorded** banner (B2).
3. **Predictions (`/predictions`) & Leaderboard (`/leaderboard`)**: Pick `0-5`, `6-10`, or `11+` for the next open over; explain `10/3/0` scoring and `(userId, matchId, cycleId, innings, over)` uniqueness.
4. **Fan Zone (`/chat`)**: Send a clean reaction, trigger a moderated word (`422`), and demonstrate the 5 msgs/10s rate limit (`429`).
5. **Ask the Match (`/ask`)**: Ask *"Who is the top scorer?"* (or tap mic for B3 voice input) and *"What will the weather be tomorrow?"* to show grounded refusal.
6. **Admin (`/admin`)**: Show `403` for a `FAN` account and simulator controls (`start`, `pause`, `step`, `reset-cycle`) for `ADMIN`.

---

## Key Files & Functions Map
- **WebSocket transport:** `src/app/ws/route.ts` (Vercel `upgradeWebSocket`), `server.ts` (local `ws`)
- **Race-free session:** `runMatchSession()` in `src/server/realtime/socket-session.ts`
- **Redis Pub/Sub (G1):** `RedisEventBus` / `LocalEventBus` in `src/server/realtime/pubsub.ts`
- **Deterministic engine:** `generateNextDelivery()` in `src/server/cricket/engine.ts`
- **Durable simulator:** `advanceMatchOnce()` in `src/server/cricket/simulator.ts` + `PrismaSimulatorStore` in `src/server/cricket/prisma-simulator-store.ts`
- **Auth & RBAC:** `requireAuth()` / `requireAdmin()` in `src/server/auth/guard.ts`, `signupSchema` in `src/lib/validation/auth.ts`
- **Predictions:** `evaluatePredictionWindow()` & `computePredictionScore()` in `src/server/predictions/service.ts`
- **Grounded AI:** `computeInningsFacts()` (`src/server/ai/facts.ts`), `answerMatchQuestion()` & `verifyNumericGrounding()` (`src/server/ai/ask.ts`), `buildDeterministicInningsSummary()` (`src/server/ai/innings-summary.ts`)
- **Bonuses:** `notifyWicket()` (`src/server/push/wicket.ts`), `classifyFreshness()` (`src/lib/offline/scorecard-cache.ts`), `normaliseTranscript()` (`src/lib/voice/speech.ts`)

---

## 15 Technical Walkthrough Questions & Code-Grounded Answers

### 1. Why native WebSockets rather than Socket.IO?
`BRIEF.md` mandates the native `ws` protocol at `/ws?matchId=<id>&since=<seq>`. Native WebSockets avoid Socket.IO's custom framing/polling overhead, work directly with `@vercel/functions` `upgradeWebSocket` in `src/app/ws/route.ts` and `ws` in `server.ts`, and let any standard WebSocket client or load-test script connect without a proprietary SDK.

### 2. How does replay work after reconnect?
`MatchStreamClient` (`src/lib/realtime/client.ts`) persists its monotonic `lastSeq` in memory and `localStorage`. On disconnect (including Vercel's 300 s Hobby timeout), it reconnects with jittered exponential backoff to `/ws?matchId=<id>&since=<lastSeq>`. The server queries Postgres (`balls WHERE matchId = ? AND seq > since ORDER BY seq ASC`) and replays every missed delivery in order.

### 3. How do you avoid the replay/live race?
In `runMatchSession()` (`src/server/realtime/socket-session.ts`):
1. Subscribe to `MatchHub` **first** in `"buffering"` mode.
2. Query Postgres for `seq > since`.
3. Send history in ascending order, advancing `lastSent`.
4. Sort and flush the buffer, dropping any event with `seq <= lastSent`, then switch to `"live"` mode.
Because subscription precedes the DB read, no committed ball can fall through a gap; because `lastSent` is strictly monotonic, no ball is emitted twice. Tested in `tests/unit/socket-session.test.ts`.

### 4. How do you prevent duplicate deliveries?
Three layers:
1. **Redis lease** (`SET krikbuzz:sim:demo:lease <instanceId> NX PX 4000`) stops multiple instances from racing unnecessarily.
2. **Postgres row lock** (`SELECT ... FOR UPDATE` on `simulator_state` in `PrismaSimulatorStore.withLock`) serializes concurrent transactions and re-checks `nextBallAt <= now()`.
3. **Database constraint** `UNIQUE(matchId, seq)` on `balls` makes duplicate sequence numbers structurally impossible. Verified with 20 racing callers in `tests/unit/simulator-concurrency.test.ts`.

### 5. How do you calculate legal overs?
In `src/server/cricket/engine.ts` and `src/server/cricket/scorecard.ts`: wides and no-balls set `isLegal = false` and do **not** increment `legalBalls` (byes and leg-byes are legal). Overs are formatted purely from `legalBalls`: `Math.floor(legalBalls / 6) + "." + (legalBalls % 6)`. Over completion triggers strictly when `isLegal && legalBalls % 6 === 0`.

### 6. How are predictions locked and scored?
`evaluatePredictionWindow()` (`src/server/predictions/service.ts`) allows predictions only for the **next** over (`currentOver + 1`, or over 1 before ball 1) and rejects started/future overs with `HTTP 409`. Uniqueness is enforced by `UNIQUE(userId, matchId, cycleId, innings, over)`. When the 6th legal ball of an over commits inside `PrismaSimulatorStore`, `scorePredictionsInTx()` sums actual runs for that over and inserts `PredictionResult` rows: **10 pts** exact bucket, **3 pts** adjacent bucket, **0 pts** otherwise.

### 7. How does AI avoid hallucinating match statistics?
`computeInningsFacts()` (`src/server/ai/facts.ts`) computes all stats deterministically from persisted `Ball` rows (excluding leg-byes/byes from bowler runs and run-outs from bowler wickets). `answerMatchQuestion()` formats answers strictly from those facts and refuses unsupported intents. `verifyNumericGrounding()` checks that every numeric token in a candidate response appears in the DB fact set.

### 8. What happens when the AI provider is unavailable?
Nothing breaks: per-ball commentary uses deterministic templates (`commentary.ts`), chat moderation falls back to `moderateTextLocal()` (`moderation.ts`), Ask the Match runs fully deterministically (`ask.ts`), and innings summaries fall back to `buildDeterministicInningsSummary()` (`innings-summary.ts`).

### 9. What happens when Redis fails?
Postgres remains the source of truth. In `src/server/realtime/pubsub.ts`, `RedisEventBus.publish()` catches errors and falls back to the local `MatchHub`; `tryAcquireLease()` returns `false` to avoid uncoordinated storms. Clients that miss a cross-instance event recover via `runMatchSession()` gap repair (`seq > lastSent + 1` triggers a Postgres read) or reconnect replay. Verified in `tests/realtime/two-instance.test.ts`.

### 10. What happens when a Vercel Function terminates?
The pinned WebSocket closes cleanly (e.g., at Hobby's 300 s `maxDuration`). `MatchStreamClient` transitions to `"reconnecting"`, backs off with jitter, reconnects to a fresh instance with `since=<lastSeq>`, and replays any missed balls from Postgres. No match state is lost because zero match state lives in function memory.

### 11. How would you support 100,000 fans?
Move WebSocket fan-out off short-lived serverless functions onto a dedicated stateless WebSocket gateway tier behind an L4 load balancer, backed by Redis Streams/Kafka for broadcast and a Redis ring buffer for recent-ball replays so reconnects do not hit Postgres. Keep a single leader simulator per match writing to Postgres.

### 12. What is the first bottleneck?
Postgres connection/read load during synchronized reconnect storms (when serverless functions recycle) and Vercel serverless concurrency limits on long-lived WebSocket invocations.

### 13. What security measures protect the admin role?
- `signupSchema` (`src/lib/validation/auth.ts`) uses Zod `.strict()` and omits `role`; `POST /api/auth/signup` hardcodes `role: "FAN"` — client-supplied roles return `400`.
- Admin is seeded strictly from `ADMIN_EMAIL` / `ADMIN_PASSWORD` env vars (`prisma/seed.ts`).
- `POST /api/matches/:id/simulate` calls `requireAdmin(request)` (`src/server/auth/guard.ts`), verifying the HS256 JWT signature (`jose`) and returning `401` if unauthenticated or `403` if `role !== "ADMIN"`.

### 14. How do offline scorecards behave?
`public/sw.js` caches the app shell and `GET /api/matches*` responses (attaching `x-krikbuzz-offline: 1` when serving cached data offline). `LiveScorecard` (`src/components/live/live-scorecard.tsx`) snapshots every ball to `localStorage` (`scorecard-cache.ts`). When offline or disconnected, `classifyFreshness()` returns `"offline"` or `"stale"` and renders an amber warning banner with the last recorded timestamp — stale data is never labelled live.

### 15. How are wicket notifications deduplicated?
Two layers:
1. **Server-side:** `WicketNotification` has `UNIQUE(ballId)`. `PrismaWicketNotifierDeps.claimBall()` inserts a row first; if Postgres returns `P2002`, another instance already claimed that wicket and push is skipped.
2. **Browser-side:** `public/sw.js` passes `tag: "wicket-<matchId>-<seq>"` with `renotify: false`, so the browser replaces rather than stacks notifications for the same ball. Verified in `tests/unit/phase6-bonuses.test.ts`.
