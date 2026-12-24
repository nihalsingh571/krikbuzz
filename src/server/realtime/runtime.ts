import { randomUUID } from "node:crypto";
import type { BallEvent } from "@/lib/realtime/protocol";
import { generateBallCommentaryWithAi } from "@/server/ai/commentary-ai";
import { computeInningsFacts } from "@/server/ai/facts";
import { isGeminiConfigured } from "@/server/ai/gemini";
import { generateInningsSummaryWithAi } from "@/server/ai/innings-summary";
import {
  PrismaBallHistory,
  PrismaSimulatorStore,
} from "@/server/cricket/prisma-simulator-store";
import { advanceMatchOnce, type SimulatorStore } from "@/server/cricket/simulator";
import { DEMO_TEAMS } from "@/server/cricket/teams";
import { getDb } from "@/server/db";
import { createPrismaWicketNotifierDeps, isPushConfigured } from "@/server/push/web-push";
import { notifyWicket } from "@/server/push/wicket";
import { MatchHub } from "./hub";
import { createEventBus, type MatchEventBus } from "./pubsub";
import type { BallHistory, SessionDeps } from "./socket-session";

/**
 * Per-instance realtime singletons (hub, event bus, history source, and
 * active-socket simulator ticker).
 *
 * Serverless-safe reliability guarantees:
 * - No permanent background worker is assumed.
 * - While >= 1 WebSocket is connected to a match on this instance, we subscribe
 *   to the MatchEventBus (Redis Pub/Sub when REDIS_URL is set) and run a 2.5s
 *   non-overlapping tick loop guarded by a Redis lease + Postgres row lock.
 * - Redis event recovery: if no live ball has arrived via Pub/Sub for >6s while
 *   viewers are connected (e.g., silent Redis sub drop or another instance held
 *   the lease), we tail Postgres (`ballsSince`) and fan out any missed balls to
 *   local sockets so the scoreboard never freezes.
 * - When the last WebSocket for a match disconnects, both the Pub/Sub subscription
 *   and the tick timer stop immediately.
 */
export interface RealtimeRuntime {
  instanceId: string;
  hub: MatchHub;
  bus: MatchEventBus;
  history: BallHistory;
  store: SimulatorStore | null;
  sessionDeps: SessionDeps;
}

const g = globalThis as unknown as { __krikbuzzRealtime?: RealtimeRuntime };

/**
 * Pure helper exported for unit testing: tails Postgres when a match has active
 * viewers and no ball event has arrived via Redis Pub/Sub within `staleMs`.
 */
export async function recoverMissedBallsIfStale(params: {
  matchId: string;
  history: BallHistory;
  hub: MatchHub;
  lastSeenSeq: number;
  lastEventAt: number;
  now?: number;
  staleMs?: number;
}): Promise<{ recovered: number; newLastSeq: number }> {
  const now = params.now ?? Date.now();
  const staleMs = params.staleMs ?? 6_000;
  if (now - params.lastEventAt < staleMs) {
    return { recovered: 0, newLastSeq: params.lastSeenSeq };
  }
  const missed = await params.history.ballsSince(params.matchId, params.lastSeenSeq);
  let maxSeq = params.lastSeenSeq;
  for (const ball of missed) {
    if (ball.seq > maxSeq) {
      maxSeq = ball.seq;
      params.hub.publish(ball);
    }
  }
  return { recovered: missed.length, newLastSeq: maxSeq };
}

export function getRealtimeRuntime(): RealtimeRuntime {
  if (!g.__krikbuzzRealtime) {
    const instanceId = randomUUID();
    const hub = new MatchHub();
    const bus = createEventBus(hub);
    const hasDb = Boolean(process.env.DATABASE_URL);
    const history: BallHistory = hasDb ? new PrismaBallHistory() : new MemoryBallLog();
    const store: SimulatorStore | null = hasDb ? new PrismaSimulatorStore() : null;

    const busUnsubs = new Map<string, () => Promise<void>>();
    const tickers = new Map<string, ReturnType<typeof setInterval>>();
    const inFlightTicks = new Set<string>();
    const lastSeenSeq = new Map<string, number>();
    const lastEventAt = new Map<string, number>();

    const publishAndTrack = (event: Parameters<MatchHub["publish"]>[0]) => {
      if (event.type === "ball") {
        const prev = lastSeenSeq.get(event.matchId) ?? 0;
        if (event.seq > prev) lastSeenSeq.set(event.matchId, event.seq);
        lastEventAt.set(event.matchId, Date.now());
      }
      hub.publish(event);
    };

    const onOpen = (matchId: string) => {
      if (!lastEventAt.has(matchId)) lastEventAt.set(matchId, Date.now());

      // Subscribe to cross-instance bus once per active match on this instance.
      if (!busUnsubs.has(matchId) && bus.kind !== "local") {
        void bus
          .subscribe(matchId, publishAndTrack)
          .then((unsub) => {
            if (hub.connectionCount(matchId) > 0) busUnsubs.set(matchId, unsub);
            else void unsub();
          })
          .catch((err) => console.error("[runtime] bus subscribe failed", err));
      }

      // Start non-overlapping active-socket ticker only when Postgres is configured.
      if (store && !tickers.has(matchId)) {
        const tick = async () => {
          if (hub.connectionCount(matchId) === 0 || inFlightTicks.has(matchId)) return;
          inFlightTicks.add(matchId);
          try {
            const outcome = await advanceMatchOnce({
              matchId,
              store,
              bus,
              holderId: instanceId,
              onBallCommitted: async (ball) => {
                // 1. Wicket Web Push (B1) — fire-and-forget
                if (ball.delivery.isWicket && isPushConfigured()) {
                  await notifyWicket(ball, createPrismaWicketNotifierDeps()).catch((err) =>
                    console.error("[runtime] wicket push failed", err),
                  );
                }

                // 2. Non-blocking AI ball commentary enrichment (M6a)
                if (isGeminiConfigured()) {
                  const enriched = await generateBallCommentaryWithAi(ball).catch(() => null);
                  if (enriched && enriched.source === "ai") {
                    await getDb()
                      .ball.update({
                        where: { matchId_seq: { matchId: ball.matchId, seq: ball.seq } },
                        data: { commentary: enriched.commentary },
                      })
                      .catch((err) => console.error("[runtime] commentary DB update failed", err));
                    await bus
                      .publish({
                        type: "commentary",
                        matchId: ball.matchId,
                        seq: ball.seq,
                        commentary: enriched.commentary,
                        source: "ai",
                      })
                      .catch(() => {});
                  }
                }
              },
            });

            if (outcome.advanced && outcome.ball) {
              // Fan out locally immediately (socket-session deduplicates by seq if
              // Redis Pub/Sub also echoes the same ball back to this instance).
              publishAndTrack(outcome.ball);

              // 3. Fire-and-forget G2 innings summary generation at innings completion
              const phase = outcome.state.engineState.phase;
              if (phase === "innings_break" || phase === "completed") {
                const finishedInnings = outcome.ball.delivery.innings;
                const finishedCycle = outcome.ball.cycleId;
                const battingTeam = DEMO_TEAMS[outcome.state.engineState.battingTeamIdx].name;
                const target = finishedInnings === 2 ? outcome.state.engineState.target : null;
                void (async () => {
                  const db = getDb();
                  const existing = await db.matchSummary.findUnique({
                    where: {
                      matchId_cycleId_innings: {
                        matchId,
                        cycleId: finishedCycle,
                        innings: finishedInnings,
                      },
                    },
                  });
                  if (existing) return;
                  const balls = await db.ball.findMany({
                    where: { matchId, cycleId: finishedCycle, innings: finishedInnings },
                    orderBy: { seq: "asc" },
                  });
                  if (balls.length === 0) return;
                  const facts = computeInningsFacts(balls, { target, totalOvers: 20 });
                  const summary = await generateInningsSummaryWithAi(facts, battingTeam);
                  await db.matchSummary.upsert({
                    where: {
                      matchId_cycleId_innings: {
                        matchId,
                        cycleId: finishedCycle,
                        innings: finishedInnings,
                      },
                    },
                    update: {},
                    create: {
                      matchId,
                      cycleId: finishedCycle,
                      innings: finishedInnings,
                      highlights: summary.highlights,
                      source: summary.source,
                    },
                  });
                })().catch((err) => console.error("[runtime] G2 innings summary failed", err));
              }
            } else {
              // If another instance held the lease or Redis sub silently dropped,
              // tail Postgres so local viewers never freeze.
              const prevSeq = lastSeenSeq.get(matchId) ?? outcome.state.lastSeq;
              const rec = await recoverMissedBallsIfStale({
                matchId,
                history,
                hub,
                lastSeenSeq: prevSeq,
                lastEventAt: lastEventAt.get(matchId) ?? 0,
              });
              if (rec.recovered > 0) {
                lastSeenSeq.set(matchId, rec.newLastSeq);
                lastEventAt.set(matchId, Date.now());
              }
            }
          } catch (err) {
            console.error("[runtime] simulator tick failed", err);
          } finally {
            inFlightTicks.delete(matchId);
          }
        };
        const timer = setInterval(() => void tick(), 2500);
        tickers.set(matchId, timer);
        // Fire an immediate check when the first viewer connects so cold-started
        // instances do not wait 2.5s before advancing a due delivery.
        void tick();
      }
    };

    const onClose = (matchId: string) => {
      if (hub.connectionCount(matchId) > 0) return;
      const timer = tickers.get(matchId);
      if (timer) {
        clearInterval(timer);
        tickers.delete(matchId);
      }
      const unsub = busUnsubs.get(matchId);
      if (unsub) {
        busUnsubs.delete(matchId);
        void unsub();
      }
    };

    g.__krikbuzzRealtime = {
      instanceId,
      hub,
      bus,
      history,
      store,
      sessionDeps: { hub, history, onOpen, onClose },
    };
  }
  return g.__krikbuzzRealtime;
}

/** In-memory history store used only when DATABASE_URL is not configured. */
export class MemoryBallLog implements BallHistory {
  private balls = new Map<string, BallEvent[]>();

  append(ball: BallEvent) {
    const list = this.balls.get(ball.matchId) ?? [];
    list.push(ball);
    this.balls.set(ball.matchId, list);
  }

  async ballsSince(matchId: string, since: number): Promise<BallEvent[]> {
    return (this.balls.get(matchId) ?? [])
      .filter((b) => b.seq > since)
      .sort((a, b) => a.seq - b.seq);
  }
}
