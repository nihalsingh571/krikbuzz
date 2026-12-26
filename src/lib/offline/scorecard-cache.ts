import type { BallEvent } from "@/lib/realtime/protocol";
import { formatOvers } from "@/server/cricket/scorecard";

/** Minimal storage surface (window.localStorage in the browser, a Map in tests). */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface LiveBatterLine {
  runs: number;
  balls: number;
}

export interface LiveBowlerLine {
  overs: string;
  legalBalls: number;
  runsConceded: number;
  wickets: number;
}

export interface ScorecardSnapshot {
  matchId: string;
  seq: number;
  cycleId: number;
  innings: 1 | 2;
  runs: number;
  wickets: number;
  legalBalls: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  strikerStats?: LiveBatterLine;
  nonStrikerStats?: LiveBatterLine;
  bowlerStats?: LiveBowlerLine;
  lastCommentary: string;
  /** Recent deliveries (newest last) for the offline "this over" strip. */
  recent: { seq: number; label: string }[];
  /** When the underlying ball was persisted on the server. */
  persistedAt: string;
  /** When this device last saved the snapshot. */
  savedAt: string;
}

const KEY = (matchId: string) => `krikbuzz:scorecard:${matchId}`;
const VERSION = 1;

export function ballLabel(ball: BallEvent): string {
  const d = ball.delivery;
  if (d.isWicket) return "W";
  if (d.extraType === "wide") return `${d.runsExtra}wd`;
  if (d.extraType === "noball") return `${d.runsBat + d.runsExtra}nb`;
  if (d.extraType === "bye") return `${d.runsExtra}b`;
  if (d.extraType === "legbye") return `${d.runsExtra}lb`;
  return String(d.runsBat);
}

export function snapshotFromBalls(balls: BallEvent[], now: Date = new Date()): ScorecardSnapshot | null {
  if (balls.length === 0) return null;
  const latest = balls[balls.length - 1];
  const d = latest.delivery;

  const strikerStats: LiveBatterLine = { runs: 0, balls: 0 };
  const nonStrikerStats: LiveBatterLine = { runs: 0, balls: 0 };
  let bowlerLegalBalls = 0;
  let bowlerRunsConceded = 0;
  let bowlerWickets = 0;

  for (const b of balls) {
    if (b.cycleId !== latest.cycleId || b.delivery.innings !== d.innings) continue;
    const bd = b.delivery;

    if (bd.batter === d.batter) {
      strikerStats.runs += bd.runsBat;
      if (bd.isLegal) strikerStats.balls += 1;
    } else if (bd.batter === d.nonStriker) {
      nonStrikerStats.runs += bd.runsBat;
      if (bd.isLegal) nonStrikerStats.balls += 1;
    }

    if (bd.bowler === d.bowler) {
      if (bd.isLegal) bowlerLegalBalls += 1;
      if (bd.extraType !== "bye" && bd.extraType !== "legbye") {
        bowlerRunsConceded += bd.runsBat + bd.runsExtra;
      }
      if (bd.isWicket && bd.wicketKind !== "runout") {
        bowlerWickets += 1;
      }
    }
  }

  return {
    matchId: latest.matchId,
    seq: latest.seq,
    cycleId: latest.cycleId,
    innings: d.innings,
    runs: d.totalRuns,
    wickets: d.totalWickets,
    legalBalls: d.legalBalls,
    batter: d.batter,
    nonStriker: d.nonStriker,
    bowler: d.bowler,
    strikerStats,
    nonStrikerStats,
    bowlerStats: {
      overs: formatOvers(bowlerLegalBalls),
      legalBalls: bowlerLegalBalls,
      runsConceded: bowlerRunsConceded,
      wickets: bowlerWickets,
    },
    lastCommentary: d.commentary,
    recent: balls.slice(-12).map((b) => ({ seq: b.seq, label: ballLabel(b) })),
    persistedAt: latest.persistedAt,
    savedAt: now.toISOString(),
  };
}

/** Persists only if the snapshot is newer (higher seq) than what is stored. */
export function saveSnapshot(store: KeyValueStore, snap: ScorecardSnapshot): boolean {
  const existing = loadSnapshot(store, snap.matchId);
  if (existing && existing.seq >= snap.seq) return false;
  try {
    store.setItem(KEY(snap.matchId), JSON.stringify({ v: VERSION, snap }));
    return true;
  } catch {
    return false; // quota / private mode
  }
}

export function loadSnapshot(store: KeyValueStore, matchId: string): ScorecardSnapshot | null {
  try {
    const raw = store.getItem(KEY(matchId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { v?: number; snap?: ScorecardSnapshot };
    if (parsed.v !== VERSION || !parsed.snap || parsed.snap.matchId !== matchId) return null;
    return parsed.snap;
  } catch {
    return null;
  }
}

export type Freshness = "live" | "stale" | "offline";

/**
 * Never present stale data as live: data is "live" only while the socket is
 * live AND the last ball is recent; otherwise it is explicitly labelled.
 */
export function classifyFreshness(params: {
  connectionLive: boolean;
  online: boolean;
  persistedAt: string | null;
  now?: number;
  staleAfterMs?: number;
}): Freshness {
  if (!params.online) return "offline";
  const staleAfter = params.staleAfterMs ?? 30_000;
  const now = params.now ?? Date.now();
  if (!params.connectionLive || !params.persistedAt) return "stale";
  return now - Date.parse(params.persistedAt) > staleAfter ? "stale" : "live";
}

export function formatRelative(iso: string, now: number = Date.now()): string {
  const diff = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}
