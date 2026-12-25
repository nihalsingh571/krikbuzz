# Krikbuzz Live — Architecture

## 1. System Overview

Krikbuzz Live is served from **one public Vercel origin** (REST APIs, Next.js App Router UI, PWA assets, and native WebSockets on `/ws`). PostgreSQL (Supabase) is the single source of truth; Upstash Redis provides cross-instance Pub/Sub and distributed leases; AI features use deterministic local engines with optional LLM enhancement.

```mermaid
flowchart LR
  Browser["Browser / PWA (Next.js UI + sw.js)"]
  Browser -- "HTTPS /api/*" --> API["Vercel Functions (Next.js Route Handlers)"]
  Browser -- "WSS /ws?matchId&since" --> WS["Vercel Function (/ws upgradeWebSocket)"]
  API --> PG[("Supabase PostgreSQL\n(Prisma 7 + PrismaPg :6543)")]
  WS --> PG
  WS -- "Lease + Tick (while sockets > 0)" --> Redis[("Upstash Redis\n(ioredis TCP/TLS rediss://)")]
  WS <-- "SUBSCRIBE krikbuzz:match:*" --> Redis
  API -- "PUBLISH post-commit" --> Redis
  WS -. "fire-and-forget" .-> Push["Web Push (VAPID)"]
```

## 2. Component Responsibilities

| Layer | Key Files | Responsibility |
|---|---|---|
| Transport & Routing | `src/app/ws/route.ts`, `server.ts`, `src/app/api/**` | Native `/ws` via `@vercel/functions` `upgradeWebSocket` on Vercel and `ws` locally; REST Route Handlers with Zod validation. |
| Realtime Core | `src/server/realtime/{socket-session,hub,pubsub,runtime}.ts` | Race-free replay handshake, in-process fan-out, Redis Pub/Sub bridge (G1), active-socket simulator ticker. |
| Cricket Engine & Simulator | `src/server/cricket/{rng,teams,commentary,engine,scorecard,simulator,prisma-simulator-store}.ts` | Pure deterministic T20 delivery generator, `SELECT ... FOR UPDATE` row-locked commits, automatic over prediction scoring. |
| Auth & RBAC | `src/server/auth/{password,jwt,guard}.ts`, `src/lib/validation/auth.ts` | `bcryptjs` hashing, HS256 JWT (`jose`), strict server-side `requireAuth` / `requireAdmin`. |
| Interactive & AI | `src/server/predictions/service.ts`, `src/server/chat/rate-limit.ts`, `src/server/ai/{moderation,facts,ask,innings-summary}.ts` | Over-window locks, `10/3/0` scoring, 5/10s rate limiter, local moderation fallback, database-grounded Ask + 3-highlight summary. |
| Client & PWA | `src/lib/realtime/{client,use-match-stream}.ts`, `src/lib/cricket/insights.ts`, `src/components/home/*`, `src/lib/offline/scorecard-cache.ts`, `public/sw.js`, `src/app/manifest.ts` | Reconnecting WS client with windowed hydration & monotonic `lastSeq`, live Match Insights heuristics, 3D stadium homepage, offline scorecard cache with stale labelling, Web Push, Web Speech voice input. |

## 3. Database Model

```mermaid
erDiagram
  User ||--o{ Prediction : submits
  User ||--o{ ChatMessage : sends
  User ||--o{ NotificationSubscription : owns
  Match ||--o{ Innings : has
  Match ||--o{ Ball : records
  Match ||--|| SimulatorState : tracks
  Match ||--o{ Prediction : collects
  Match ||--o{ ChatMessage : hosts
  Match ||--o{ MatchSummary : caches
  Prediction ||--o| PredictionResult : scores
  Ball ||--o| WicketNotification : deduplicates
```

Key constraints:
- `Ball`: `UNIQUE(matchId, seq)` — monotonic sequence per match, **never resets** across demo cycles; `INDEX(matchId, cycleId, innings, over)`.
- `Prediction`: `UNIQUE(userId, matchId, cycleId, innings, over)` — one pick per fan per over per cycle; cycles never collide.
- `WicketNotification`: `UNIQUE(ballId)` — guarantees at most one Web Push blast per wicket across all serverless instances.
- `MatchSummary`: `UNIQUE(matchId, cycleId, innings)` — caches 3-highlight innings summaries.

## 4. WebSocket Lifecycle & Replay/Live Race Prevention

Handled in `src/server/realtime/socket-session.ts`:

```mermaid
sequenceDiagram
  participant C as Browser Client
  participant S as runMatchSession
  participant H as MatchHub (in-process)
  participant DB as Supabase Postgres

  C->>S: WSS /ws?matchId=demo&since=42
  S->>H: 1. Subscribe FIRST (mode = buffering)
  S->>C: hello (matchId demo, since 42)
  S->>DB: 2. SELECT balls WHERE seq > 42 ORDER BY seq ASC
  H-->>S: Live ball 45 arrives -> buffered
  DB-->>S: History [43, 44, 45]
  S->>C: 3. Send 43, 44, 45 + replay-complete (lastSeq 45)
  S->>S: 4. Flush buffer dropping seq <= 45 (mode = live)
  H-->>S: Live ball 46 -> emitted directly
```

Why this order prevents both **gaps** and **duplicates**:
- If we queried Postgres first and subscribed second, a ball committed between the query and subscribe would be lost forever.
- Subscribing first ensures any in-flight ball is in the history result, the buffer, or both — never neither. The monotonic `lastSent` cursor drops duplicates.
- **Gap repair:** if a live ball arrives with `seq > lastSent + 1` (e.g., dropped Redis pub/sub packet), the session queries Postgres for the missing range before emitting the newer ball.

## 5. Serverless-Safe Durable Simulator

Vercel Functions have no permanent Node.js process and Hobby caps WebSocket invocations at **300 seconds**.

1. **Active-socket ticker (`runtime.ts`):** When >=1 WebSocket connects for a match on an instance, that instance runs an immediate check plus a 2.5 s non-overlapping ticker; when the last socket closes, the timer and Redis subscription stop immediately.
2. **Atomic Redis lease (`pubsub.ts`):** Uses an atomic Lua acquire-or-renew script (`krikbuzz:sim:demo:lease`, 4 s TTL) so the current holder can renew across consecutive 2.5 s ticks without self-blocking while preventing other instances from racing. On transient Redis errors, it fails open to the Postgres row lock so live scoring never halts.
3. **Database row lock (`SELECT ... FOR UPDATE` on `simulator_state`):** Even if Redis fails or a lease expires mid-flight, Postgres serializes concurrent `advanceMatchOnce()` transactions, re-checks `nextBallAt <= now()`, inserts `seq = lastSeq + 1`, scores any completed over's predictions, and updates `nextBallAt`.
4. **Post-commit publish + local echo:** Events are published to Redis **only after** the Postgres transaction commits, and also fanned out locally via `publishAndTrack()` (deduplicated by `seq` if echoed via Redis) for minimal latency.
5. **Idle-gap clamp:** After long inactivity, `nextBallAt` resets to `now + intervalMs` instead of generating a backfill burst.

## 6. AI Grounding & Fallbacks (Google Gemini `gemini-3.1-flash-lite`)

All Gemini calls go through `src/server/ai/gemini.ts` strictly on the server (`x-goog-api-key` header, `AbortSignal.timeout`, per-bucket rate limits, and a 60s circuit breaker on HTTP `429` / 30s on `503`).

- **Per-ball commentary (`M6a`):** Deliveries commit and fan out immediately with a deterministic commentary line (`commentary.ts`) — zero LLM latency on the hot path. Post-commit (`runtime.ts`), `generateBallCommentaryWithAi()` asynchronously generates a contextual Gemini line (6 s timeout) validated by `verifyNumericGrounding()`, persists it to Postgres, and broadcasts a `{ type: "commentary", seq, commentary, source: "ai" }` update over `/ws`.
- **Chat moderation (`M5`):** `moderateChatMessage()` (`moderation.ts`) runs the 0 ms local regex filter first, then Gemini JSON moderation (6 s timeout) for subtle abuse/harassment/spam (`HTTP 422`), falling back cleanly to the local filter on timeout/quota/error.
- **Ask the Match (`M6b`):** `facts.ts` computes exact stats from persisted `Ball` rows. `answerMatchQuestionWithAi()` (`ask.ts`, 6.5 s timeout) sends ONLY those JSON facts to Gemini and validates every numeric token in the response with `verifyNumericGrounding()`. Any invented number, timeout, or error falls back to the deterministic grounded answer (`source: "ai-fallback"`).
- **Innings summary (`G2`):** `generateInningsSummaryWithAi()` (`innings-summary.ts`, 7.5 s timeout) produces exactly 3 grounded highlights (batting, bowling, match tempo) validated by Zod tuple + `verifyNumericGrounding()`, cached in `MatchSummary`, triggered automatically at innings completion, and displayed on `/live` (`InningsSummaryCard`).

## 7. Failure Scenarios & Trade-offs

| Failure | Behavior |
|---|---|
| Vercel Function hits 300s timeout | Socket closes cleanly; `MatchStreamClient` reconnects with jittered exponential backoff using `since=<lastSeq>` and replays missed balls with 0 duplicates. |
| Upstash Redis outage | `RedisEventBus` logs and falls back to local hub; Postgres history is unaffected; reconnect/gap-repair recovers every ball from Postgres. |
| AI provider unavailable / unconfigured | Deterministic commentary, local moderation word filter, grounded deterministic Ask answers, and deterministic 3-highlight summaries keep 100% of features working. |
| Browser goes offline | Service worker serves cached shell + last scorecard; `classifyFreshness()` marks it `Offline` / `Stale` with timestamp — never presented as live. |
| Free-tier limits | Supabase free tier pauses after prolonged inactivity; Upstash free tier has daily command quotas; demo ticks only while viewers are connected (or when admin calls `/simulate`). |

## 8. Scaling to 100,000 Concurrent Fans

1. **First bottleneck:** Postgres connection & read pressure during mass reconnect storms (thundering herd when 300s functions recycle) and Vercel serverless concurrency limits.
2. **Mitigations at scale:**
   - Dedicated stateless WebSocket gateway fleet (e.g., Rust/Go/Node behind L4 load balancer) subscribing to Redis Streams / NATS / Kafka instead of short-lived serverless functions.
   - Cache recent ball history (`seq` ring buffer) in Redis / edge CDN so reconnect replays hit memory instead of Postgres.
   - Single dedicated leader simulator worker per match (with Postgres advisory lock) publishing to the fan-out bus.
   - Jittered reconnect backoff (already implemented in `MatchStreamClient`) to smooth reconnect spikes.
