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
import { MatchInsights } from "./match-insights";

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
  const projectedScore =
    snap.legalBalls === 0
      ? null
      : snap.wickets >= 10 || snap.legalBalls >= 120
        ? snap.runs
        : Math.max(snap.runs, Math.round(crr * 20));

  return (
    <div className="space-y-6">
    <section aria-label="Live scorecard" className="kb-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-white">
          Scorecard · Innings {snap.innings}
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
            <dt className="text-[11px] uppercase tracking-wider text-[#93a1b5]">Proj</dt>
            <dd className="font-mono font-semibold text-white">
              {projectedScore !== null ? projectedScore : "—"}
            </dd>
          </div>
        </dl>
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
        <div className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2">
          <div>
            <dt className="text-[#93a1b5]">Striker</dt>
            <dd className="font-semibold text-white">{snap.batter}</dd>
          </div>
          {snap.strikerStats && (
            <dd
              className="font-mono text-sm font-bold text-[#b7f34a]"
              aria-label={`${snap.batter}: ${snap.strikerStats.runs} runs off ${snap.strikerStats.balls} balls`}
            >
              {snap.strikerStats.runs}
              <span className="ml-1 text-xs font-normal text-[#93a1b5]">
                ({snap.strikerStats.balls})
              </span>
            </dd>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2">
          <div>
            <dt className="text-[#93a1b5]">Non-striker</dt>
            <dd className="font-semibold text-white">{snap.nonStriker}</dd>
          </div>
          {snap.nonStrikerStats && (
            <dd
              className="font-mono text-sm font-bold text-white"
              aria-label={`${snap.nonStriker}: ${snap.nonStrikerStats.runs} runs off ${snap.nonStrikerStats.balls} balls`}
            >
              {snap.nonStrikerStats.runs}
              <span className="ml-1 text-xs font-normal text-[#93a1b5]">
                ({snap.nonStrikerStats.balls})
              </span>
            </dd>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2">
          <div>
            <dt className="text-[#93a1b5]">Bowler</dt>
            <dd className="font-semibold text-white">{snap.bowler}</dd>
          </div>
          {snap.bowlerStats && (
            <dd
              className="text-right font-mono text-xs text-[#93a1b5]"
              aria-label={`${snap.bowler}: ${snap.bowlerStats.overs} overs, ${snap.bowlerStats.runsConceded} runs, ${snap.bowlerStats.wickets} wickets`}
            >
              <span className="font-semibold text-[#35c9e8]">{snap.bowlerStats.overs}</span> ov
              <span className="mx-1 text-white/25">·</span>
              <span className="font-semibold text-white">{snap.bowlerStats.runsConceded}</span>
              <span className="text-[#93a1b5]">-</span>
              <span className="font-semibold text-[#ff5c6c]">{snap.bowlerStats.wickets}</span>
            </dd>
          )}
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

      {/* Ball-by-ball commentary feed & over summaries (when live stream has deliveries) */}
      {stream.balls.length > 0 && (
        <div className="mt-6 grid gap-5 border-t border-white/8 pt-5 lg:grid-cols-[1.4fr_1fr]">
          <div>
            <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-[#93a1b5]">
              Ball-by-Ball Commentary
            </h3>
            <ol className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {[...stream.balls]
                .reverse()
                .slice(0, 18)
                .map((b) => {
                  const d = b.delivery;
                  const tone = d.isWicket
                    ? "border-[#ff5c6c]/35 bg-[#ff5c6c]/8"
                    : d.runsBat >= 4
                      ? "border-[#b7f34a]/30 bg-[#b7f34a]/6"
                      : "border-white/8 bg-[#080b10]/60";
                  return (
                    <li key={b.seq} className={`rounded-xl border px-3 py-2 text-xs ${tone}`}>
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[#93a1b5]">
                        <span>
                          Over {d.over}.{d.ballInOver} · {d.bowler} to {d.batter}
                        </span>
                        <span className="font-bold text-white">
                          {d.totalRuns}/{d.totalWickets}
                        </span>
                      </div>
                      <p className="mt-1 text-[#e6edf5]">{d.commentary}</p>
                    </li>
                  );
                })}
            </ol>
          </div>

          <div>
            <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-[#93a1b5]">
              Over Summaries
            </h3>
            <ul className="space-y-2">
              {Object.values(
                stream.balls.reduce<
                  Record<string, { key: string; innings: number; over: number; runs: number; wickets: number }>
                >((acc, b) => {
                  const k = `${b.cycleId}-${b.delivery.innings}-${b.delivery.over}`;
                  const entry = acc[k] ?? {
                    key: k,
                    innings: b.delivery.innings,
                    over: b.delivery.over + 1,
                    runs: 0,
                    wickets: 0,
                  };
                  entry.runs += b.delivery.runsBat + b.delivery.runsExtra;
                  if (b.delivery.isWicket) entry.wickets += 1;
                  acc[k] = entry;
                  return acc;
                }, {}),
              )
                .reverse()
                .slice(0, 8)
                .map((o) => (
                  <li
                    key={o.key}
                    className="flex items-center justify-between rounded-xl border border-white/8 bg-[#080b10]/60 px-3 py-2 text-xs"
                  >
                    <span className="font-mono text-[#93a1b5]">
                      Inn {o.innings} · Over {o.over}
                    </span>
                    <span className="font-mono font-semibold text-white">
                      {o.runs} runs · {o.wickets} wkt{o.wickets === 1 ? "" : "s"}
                    </span>
                  </li>
                ))}
            </ul>
          </div>
        </div>
      )}
    </section>
    <MatchInsights balls={stream.balls} />
    </div>
  );
}
