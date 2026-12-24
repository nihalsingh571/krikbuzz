"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Trophy } from "lucide-react";
import { DEMO_MATCH_ID } from "@/server/cricket/teams";

interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  predictions: number;
  exactHits: number;
}

export default function LeaderboardPage() {
  const [rows, setRows] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchBoard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/matches/${DEMO_MATCH_ID}/leaderboard`, {
        cache: "no-store",
      });
      const data = (await res.json()) as {
        leaderboard?: LeaderboardEntry[];
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(data.error?.message ?? `Failed (${res.status})`);
      setRows(data.leaderboard ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load leaderboard");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch(`/api/matches/${DEMO_MATCH_ID}/leaderboard`, { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json()) as {
          leaderboard?: LeaderboardEntry[];
          error?: { message?: string };
        };
        if (!res.ok) throw new Error(data.error?.message ?? `Failed (${res.status})`);
        if (active) setRows(data.leaderboard ?? []);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Could not load leaderboard");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#b7f34a]">
            Standings
          </p>
          <h1 className="mt-1 text-2xl font-bold text-white sm:text-3xl">Prediction Leaderboard</h1>
          <p className="mt-1 text-sm text-[#93a1b5]">
            Updated automatically after each match.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchBoard()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3.5 py-2 text-xs font-semibold text-white hover:border-[#b7f34a]/40 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          Refresh
        </button>
      </header>

      <section className="kb-card overflow-hidden">
        {loading ? (
          <div className="space-y-3 p-6" aria-busy="true">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-10 animate-pulse rounded-lg bg-white/5" />
            ))}
          </div>
        ) : error ? (
          <div className="p-6 text-sm text-[#ff5c6c]" role="alert">
            {error}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-10 text-center">
            <Trophy className="h-8 w-8 text-[#93a1b5]/60" aria-hidden="true" />
            <p className="text-sm font-semibold text-white">No scored predictions yet</p>
            <p className="max-w-sm text-xs text-[#93a1b5]">
              Submit an over prediction on the Predictions page. Points appear automatically once an over completes.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/8 bg-white/[0.03] text-[11px] uppercase tracking-wider text-[#93a1b5]">
                <tr>
                  <th className="px-5 py-3">Rank</th>
                  <th className="px-5 py-3">Fan</th>
                  <th className="px-5 py-3 text-right">Exact Hits</th>
                  <th className="px-5 py-3 text-right">Picks</th>
                  <th className="px-5 py-3 text-right">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8">
                {rows.map((r) => (
                  <tr key={r.userId} className="hover:bg-white/[0.02]">
                    <td className="px-5 py-3.5 font-mono font-bold text-[#b7f34a]">#{r.rank}</td>
                    <td className="px-5 py-3.5 font-semibold text-white">{r.name}</td>
                    <td className="px-5 py-3.5 text-right font-mono text-[#35c9e8]">{r.exactHits}</td>
                    <td className="px-5 py-3.5 text-right font-mono text-[#93a1b5]">{r.predictions}</td>
                    <td className="px-5 py-3.5 text-right font-mono font-bold text-white">{r.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {!loading && !error && rows.length > 0 && rows.length < 5 && (
        <section className="kb-card p-5 text-xs text-[#93a1b5]">
          <p className="font-semibold text-white">How scoring works</p>
          <p className="mt-1 leading-relaxed">
            Predict the next over&apos;s run range on the Predictions page to climb the standings:
            10 points for an exact range match, 3 points for an adjacent range, and 0 otherwise.
          </p>
        </section>
      )}
    </div>
  );
}
