# Krikbuzz Live — Implementation Plan

> Status legend: ⬜ not started · 🟨 in progress · ✅ done **and tested** · ⚠️ blocked
> Nothing is marked ✅ unless a test or a recorded manual verification proves it.

## 1. Repository assessment (2026-12-22)

| Item | Finding |
|---|---|
| Local workspace `krikbuzz/` | Empty. No source, no `BRIEF.md`. |
| Remote `github.com/nihalsingh571/krikbuzz` | Cloned successfully — **empty repository, zero commits**. |
| Git | Workspace was *not* its own repo (a parent repo at the user home dir pointing at `Sudoku.git` was detected). A dedicated repo is initialised inside `krikbuzz/` so nothing leaks into the parent repo. |
| `BRIEF.md` | **Not provided.** Until it arrives, the master prompt's §5 contract is treated as authoritative. When it arrives every row of §3 below is re-checked against it. |
| Tooling | Node 20.12.1, npm 10.5.2, Docker 29.6, git 2.45. No pnpm → npm is used. |

**Conclusion:** greenfield build. Architecture and folder structure are established first.

## 2. Deployment feasibility (verified against current Vercel docs, Dec 2026)

* Vercel Functions support **native WebSockets** on Fluid compute (GA). A Next.js App Router
  route handler returns `upgradeWebSocket((ws) => …)` from `@vercel/functions`.
  → `src/app/ws/route.ts` serves **`/ws` on the same origin**. No rewrite, no proxy, no second URL.
* Each socket is **pinned to one function instance** and is **closed at the function's max
  duration** (Hobby: 300 s). Clients therefore *must* reconnect — this is exactly the
  `since=<seq>` replay path, so a forced disconnect every ≤5 min is a normal, tested event.
* Instances do not share memory → cross-instance fan-out needs **Redis Pub/Sub** (G1 becomes
  load-bearing, not decorative).
* `next dev` does not provide the upgrade hook. Local dev/tests use a small custom Node server
  (`server.ts`, `ws` library) that calls **the same** transport-agnostic socket handler as the
  Vercel route. Only the 10-line adapter differs.
* Vercel Hobby cron = once per day → useless as a 2.5 s ticker. See simulator design below.

## 3. Requirement matrix and requirement → file mapping

| ID | Requirement | Implementation (planned paths) | Tests | Status |
|---|---|---|---|---|
| API-1 | `GET /api/health` → `{status:"ok"}` | `src/app/api/health/route.ts` | `tests/api/health.test.ts` | 🟨 |
| M1 | signup/login, bcrypt, JWT, fan/admin, seeded admin, no client role | `src/app/api/auth/{signup,login}/route.ts`, `src/server/auth/*`, `prisma/seed.ts` | `tests/api/auth.test.ts` | ⬜ |
| API-2 | `GET /api/matches` | `src/app/api/matches/route.ts` | `tests/api/matches.test.ts` | ⬜ |
| API-3 | `GET /api/matches/:id/balls?since=` ascending, `seq > since` | `src/app/api/matches/[id]/balls/route.ts`, `src/server/repo/balls.ts` | `tests/api/balls.test.ts` | ⬜ |
| M2 | T20 two-innings demo `demo`, ≤3 s/ball (2.5 s target), loops, seq never resets, `cycleId`, extras/wickets/innings rules, deterministic & replayable, no duplicates | `src/server/cricket/engine.ts` (pure), `src/server/cricket/simulator.ts` (durable tick), `src/server/cricket/scorecard.ts` | `tests/unit/engine.test.ts`, `tests/db/simulator-concurrency.test.ts` | ⬜ |
| M3 | native WS `/ws?matchId&since`, fan-out <1 s, replay, ordering, dedupe, race-free | `src/app/ws/route.ts`, `server.ts`, `src/server/realtime/{socket-session,hub,pubsub}.ts`, `src/lib/realtime/client.ts` | `tests/realtime/*.test.ts`, `scripts/load-test.ts` | ⬜ |
| API-4 / M4 | `POST /api/matches/:id/predictions`, buckets `0-5|6-10|11+`, window/lock, unique `(userId,matchId,cycleId,innings,over)`, 10/3/0 scoring | `src/server/predictions/*`, route | `tests/unit/scoring.test.ts`, `tests/api/predictions.test.ts` | ⬜ |
| API-5 | `GET /api/matches/:id/leaderboard` | route + `src/server/predictions/leaderboard.ts` | `tests/api/leaderboard.test.ts` | ⬜ |
| API-6 / M5 | `POST /api/matches/:id/chat`, persist, realtime, 5 msg/10 s → 429, moderation → 422, local fallback filter | `src/server/chat/*`, `src/server/ai/moderation.ts` | `tests/api/chat.test.ts` | ⬜ |
| API-7 / M6 | `POST /api/matches/:id/ask` → `{answer}` grounded; per-ball commentary never blocks pipeline | `src/server/ai/{ask,intents,facts,commentary,gemini}.ts` | `tests/unit/ask-grounding.test.ts` | ⬜ |
| API-8 | `POST /api/matches/:id/simulate` admin only | route + `src/server/cricket/simulator.ts` | `tests/api/simulate.test.ts` | ⬜ |
| B1 | Wicket web-push, opt-in, dedupe per ball | `public/sw.js`, `src/server/push/*`, `src/components/notifications/*` | `tests/unit/push-dedupe.test.ts` | ⬜ |
| B2 | Installable offline PWA scorecard, stale labelling | `src/app/manifest.ts`, `public/sw.js`, `src/lib/offline/*` | `tests/e2e/offline.spec.ts` | ⬜ |
| B3 | Voice ask (SpeechRecognition + speechSynthesis) with text fallback | `src/components/ask/voice-*.tsx` | `tests/unit/voice.test.tsx` | ⬜ |
| G1 | Redis Pub/Sub cross-instance, Postgres = truth, Redis loss safe | `src/server/realtime/pubsub.ts` | `tests/realtime/two-instance.test.ts` | ⬜ |
| G2 | AI innings summary, exactly 3 highlights, cached, fallback | `src/server/ai/innings-summary.ts` | `tests/unit/innings-summary.test.ts` | ⬜ |
| UI | 8 pages, broadcast dark theme, a11y, skeleton/empty/error/offline states | `src/app/(pages)/*`, `src/components/*` | Playwright smoke | ⬜ |
| OPS | Docker, CI, `.env.example`, Vercel deploy, smoke + 50-client test | `docker-compose.yml`, `.github/workflows/ci.yml`, `scripts/*` | CI | ⬜ |
| DOCS | README, ARCHITECTURE, WALKTHROUGH, SUBMISSION_CHECKLIST | repo root | review | ⬜ |

## 4. Architecture

```mermaid
flowchart LR
  B["Browser (Next.js UI, SW/PWA)"] -- "HTTPS /api/*" --> V["Vercel Functions (Next.js route handlers)"]
  B -- "WSS /ws?matchId&since" --> W["Vercel Function instance (upgradeWebSocket)"]
  V --> PG[("Supabase Postgres — source of truth")]
  W --> PG
  W -- "lease + tick" --> R[("Upstash Redis")]
  W <-- "SUBSCRIBE match:*" --> R
  V -- "PUBLISH after commit" --> R
  V -. "optional" .-> G["Gemini API (classify / phrase / moderate)"]
```

### Simulator (durable, serverless-safe ticking)
* `SimulatorState` row per match: `lastSeq`, `cycleId`, `cycleSeed`, `nextBallAt`, `status`.
* **Who ticks?** Any instance holding live sockets runs a short loop *only while it has
  connections*. Each loop iteration tries `SET sim:demo:lease <instanceId> NX PX 4000`; only
  the lease holder calls `advance()`. So the demo starts automatically when the first viewer
  arrives and idles (costing nothing) when nobody is watching.
* **Why duplicates are impossible:** `advance()` runs in one Postgres transaction that
  `SELECT … FOR UPDATE`s the state row, re-checks `nextBallAt <= now()`, inserts the ball with
  `seq = lastSeq + 1` (DB `UNIQUE(matchId, seq)`), and updates state. Redis lease = efficiency;
  row lock + unique constraint = correctness (survives Redis failure or split-brain).
* **Deterministic:** the next ball is a pure function `engine.next(state, rng(cycleSeed, seq))`.
  Same seed ⇒ same match ⇒ replayable unit tests.
* After commit → `PUBLISH match:demo <ball json>`. Fan-out never waits for AI; commentary is a
  deterministic template written in the same transaction.
* Long idle gap → no backfill storm: `nextBallAt` is reset to `now` (documented).
* Admin `POST /simulate` = `{action: "start"|"pause"|"reset-cycle"|"step"}`.

### Realtime session (race-free replay)
1. Validate `matchId`, `since`; attach to the in-process hub **first**, buffering events.
2. Query `balls WHERE matchId AND seq > since ORDER BY seq`.
3. Send history; `lastSent = max seq`.
4. Flush buffer, dropping `seq <= lastSent`; switch to direct live mode with the same filter.
5. Gap detection: if a live event has `seq > lastSent + 1`, re-query the gap from Postgres.
6. Redis down ⇒ hub falls back to 1 s Postgres polling (degraded but correct).
Client keeps `lastSeq` (memory + localStorage), reconnects with jittered exponential backoff.

### Data model (Prisma)
`User(id, email unique, name, passwordHash, role enum FAN|ADMIN)` ·
`Match(id "demo", teams, status)` · `Innings(matchId, cycleId, number, battingTeam, runs, wickets, legalBalls, target)` ·
`Ball(id, matchId, seq, cycleId, innings, over, ballInOver, batter, bowler, runs, extras, extraType, isWicket, wicketKind, commentary, createdAt; UNIQUE(matchId, seq); INDEX(matchId, cycleId, innings, over))` ·
`SimulatorState(matchId PK, lastSeq, cycleId, cycleSeed, nextBallAt, status, engineState JSON)` ·
`Prediction(userId, matchId, cycleId, innings, over, bucket; UNIQUE(userId,matchId,cycleId,innings,over))` ·
`PredictionResult(predictionId unique, points, actualRuns)` ·
`ChatMessage(matchId, userId, text, createdAt; INDEX(matchId, createdAt))` ·
`MatchSummary(matchId, cycleId, innings, highlights JSON, source; UNIQUE(...))` ·
`NotificationSubscription(endpoint unique, keys, userId?)` · `WicketNotification(ballId unique)` (push dedupe).

## 5. Phases & dependencies

| Phase | Deliverable | Depends on | Gate |
|---|---|---|---|
| 0 Feasibility | scaffold, `/api/health`, local WS PoC, **deployed** WS PoC | Vercel/Supabase/Upstash accounts | deployed `/ws` echo + reconnect replay |
| 1 Foundation | design tokens, Prisma schema, auth, roles | 0 | auth tests green |
| 2 Engine | pure engine + durable simulator | 1 | engine + concurrency tests |
| 3 Realtime | session, hub, pubsub, client hook | 2 | disconnect/replay/no-dup tests, 2-instance test |
| 4 Interactive | predictions, leaderboard, chat, rate-limit, moderation | 3 | API tests |
| 5 AI | commentary templates, Ask, grounding validator, innings summary | 2 | grounding tests |
| 6 Bonus | push, PWA offline, voice | 3–5 | Playwright offline test, manual push proof |
| 7 Polish | responsive, motion, a11y, states | all | Lighthouse/axe pass |
| 8 Verify | deployed regression, 50-client test, docs, checklist | all | SUBMISSION_CHECKLIST all ✅ |

## 6. Critical risks

| Risk | Mitigation |
|---|---|
| WS dropped at function max duration (300 s Hobby) | replay-by-`seq` reconnect is the core design; tested with forced disconnects |
| Demo only advances while someone is connected | documented trade-off; first viewer auto-starts it; admin `step/start` also available |
| Upstash free tier command quota (lease polling + pub/sub) | lease TTL 4 s, ticker only while sockets exist, one subscriber connection per instance; measure usage |
| Supabase pooler + Prisma transactions | use pooled `DATABASE_URL` (pgbouncer) for runtime, `DIRECT_URL` for migrations; test `FOR UPDATE` path on real pooler |
| Gemini free-tier limits / outage | AI never in hot path; deterministic templates, intent regex, word filter fallbacks |
| `upgradeWebSocket` API shape differs from docs | verified at install time; adapter isolated in one file |
| Missing `BRIEF.md` | re-audit contract when provided |
| Free tiers sleep (Supabase pauses after inactivity) | documented; keep-alive via health checks only if within ToS |

## 7. Required from the project owner (blocking Phase 0 deploy)
1. `BRIEF.md` (original).
2. Vercel account linked to the GitHub repo.
3. Supabase project → `DATABASE_URL` (pooler, port 6543) and `DIRECT_URL` (5432).
4. Upstash Redis database → `REDIS_URL` (`rediss://…`).
5. Gemini API key (free tier).
6. Chosen admin email/password (set only as Vercel env vars, never committed).
