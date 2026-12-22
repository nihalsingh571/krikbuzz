"use client";

import { useEffect, useMemo, useState } from "react";
import { CloudOff, Radio, RefreshCw, WifiOff } from "lucide-react";
import { useMatchStream } from "@/lib/realtime/use-match-stream";
import {
  classifyFreshness,
  formatRelative,
  loadSnapshot,
  saveSnapshot,
  snapshotFromBalls,
  type ScorecardSnapshot,
} from "@/lib/offline/scorecard-cache";
import { useOnlineStatus } from "@/lib/offline/use-online-status";
import { calculateRunRate, formatOvers } from "@/server/cricket/scorecard";
import { StatusBadge } from "@/components/ui/status-badge";

/**
 * Live scorecard with offline fallback (B2).
 * - Live data comes from the /ws stream.
 * - Every new ball is snapshotted to localStorage.
 * - When offline or disconnected, the last snapshot is shown with an explicit
 *   "Offline"/"Stale" badge and "last updated" time — never presented as live.
 */
export function LiveScorecard({ matchId }: { matchId: string }) {
  const stream = useMatchStream(matchId);
  const online = useOnlineStatus();
  const [cached, setCached] = useState<ScorecardSnapshot | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Load the persisted snapshot after mount (localStorage is client-only).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from client storage
    setCached(loadSnapshot(window.localStorage, matchId));
  }, [matchId]);

  const liveSnap = useMemo(() => snapshotFromBalls(stream.balls), [stream.balls]);

  useEffect(() => {
    if (liveSnap) saveSnapshot(window.localStorage, liveSnap);
  }, [liveSnap]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  const snap = liveSnap ?? cached;
  const freshness = classifyFreshness({
    connectionLive: stream.connection === "live",
    online,
    persistedAt: liveSnap?.persistedAt ?? null,
    now,
  });

  const connectionBadge = (() => {
    if (!online) return <StatusBadge tone="danger" label="Offline" />;
    switch (stream.connection) {
      case "live":
        return <StatusBadge tone="lime" label="Live" pulse />;
      case "replaying":
        return <StatusBadge tone="cyan" label="Catching up" />;
      case "connecting":
      case "reconnecting":
        return <StatusBadge tone="muted" label="Reconnecting" pulse />;
      default:
        return <StatusBadge tone="muted" label="Disconnected" />;
    }
  })();

  if (!snap) {
    return (
      <section aria-label="Live scorecard" className="kb-card p-6" aria-busy={online}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Scorecard</h2>
          {connectionBadge}
        </div>
        {online ? (
          <div className="mt-6 space-y-3" aria-hidden="true">
            <div className="h-10 w-40 animate-pulse rounded-lg bg-white/5" />
            <div className="h-4 w-64 animate-pulse rounded bg-white/5" />
            <div className="h-4 w-52 animate-pulse rounded bg-white/5" />
          </div>
        ) : (
          <p className="mt-6 flex items-center gap-2 text-sm text-[#93a1b5]">
            <CloudOff className="h-4 w-4" aria-hidden="true" />
            You&apos;re offline and no scorecard has been saved on this device yet.
          </p>
        )}
      </section>
    );
  }

  const overs = formatOvers(snap.legalBalls);
  const crr = calculateRunRate(snap.runs, snap.legalBalls);

  return (
    <section aria-label="Live scorecard" className="kb-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-white">
          Scorecard · Innings {snap.innings} · Cycle {snap.cycleId}
        </h2>
        {connectionBadge}
      </div>

      {freshness !== "live" && (
        <div
          role="status"
          className="mt-4 flex items-start gap-2 rounded-xl border border-[#ffb648]/30 bg-[#ffb648]/10 px-3 py-2 text-xs text-[#ffb648]"
        >
          {freshness === "offline" ? (
            <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>
            {freshness === "offline" ? "Offline — showing saved scorecard." : "Not live — this may be out of date."}{" "}
            Last ball recorded {formatRelative(snap.persistedAt, now)} (
            <time dateTime={snap.persistedAt}>{new Date(snap.persistedAt).toLocaleTimeString()}</time>).
          </span>
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-end gap-x-6 gap-y-2">
        <p className="font-mono text-5xl font-bold tracking-tight text-white" aria-label={`${snap.runs} runs for ${snap.wickets} wickets`}>
          {snap.runs}
          <span className="text-[#93a1b5]">/</span>
          {snap.wickets}
        </p>
        <dl className="flex gap-5 pb-1 text-sm">
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-[#93a1b5]">Overs</dt>
            <dd className="font-mono font-semibold text-white">{overs}</dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-[#93a1b5]">CRR</dt>
            <dd className="font-mono font-semibold text-[#35c9e8]">{crr.toFixed(2)}</dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-[#93a1b5]">Seq</dt>
            <dd className="font-mono font-semibold text-white">{snap.seq}</dd>
          </div>
        </dl>
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
        <div className="rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2">
          <dt className="text-[#93a1b5]">Striker</dt>
          <dd className="font-semibold text-white">{snap.batter}</dd>
        </div>
        <div className="rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2">
          <dt className="text-[#93a1b5]">Non-striker</dt>
          <dd className="font-semibold text-white">{snap.nonStriker}</dd>
        </div>
        <div className="rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2">
          <dt className="text-[#93a1b5]">Bowler</dt>
          <dd className="font-semibold text-white">{snap.bowler}</dd>
        </div>
      </dl>

      <div className="mt-4">
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#93a1b5]">Recent deliveries</h3>
        <ol className="flex flex-wrap gap-1.5" aria-label="Recent deliveries, oldest first">
          {snap.recent.map((r) => (
            <li
              key={r.seq}
              className={`flex h-8 min-w-8 items-center justify-center rounded-full border px-2 font-mono text-xs font-bold ${
                r.label === "W"
                  ? "border-[#ff5c6c]/40 bg-[#ff5c6c]/15 text-[#ff5c6c]"
                  : r.label === "4" || r.label === "6"
                    ? "border-[#b7f34a]/40 bg-[#b7f34a]/15 text-[#b7f34a]"
                    : "border-white/10 bg-white/5 text-white"
              }`}
            >
              {r.label}
            </li>
          ))}
        </ol>
      </div>

      <p className="mt-4 flex items-start gap-2 text-sm text-[#cfd8e3]">
        <Radio className="mt-0.5 h-4 w-4 shrink-0 text-[#b7f34a]" aria-hidden="true" />
        <span aria-live={freshness === "live" ? "polite" : "off"}>{snap.lastCommentary}</span>
      </p>
    </section>
  );
}
