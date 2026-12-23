"use client";

import { useEffect, useState } from "react";
import { RefreshCw, Sparkles } from "lucide-react";

interface SummaryData {
  innings: number;
  cycleId: number;
  highlights: string[];
  source: string;
}

/**
 * Displays the 3 grounded AI/deterministic innings highlights (G2) on /live.
 */
export function InningsSummaryCard({ matchId }: { matchId: string }) {
  const [innings, setInnings] = useState<1 | 2>(1);
  const [data, setData] = useState<SummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [empty, setEmpty] = useState(false);

  async function loadSummary(targetInnings: 1 | 2) {
    setLoading(true);
    setEmpty(false);
    try {
      const res = await fetch(
        `/api/matches/${encodeURIComponent(matchId)}/summary?innings=${targetInnings}`,
        { cache: "no-store" },
      );
      if (res.status === 404) {
        setData(null);
        setEmpty(true);
        return;
      }
      if (!res.ok) {
        setData(null);
        setEmpty(true);
        return;
      }
      const json = (await res.json()) as SummaryData;
      if (Array.isArray(json.highlights) && json.highlights.length === 3) {
        setData(json);
      } else {
        setData(null);
        setEmpty(true);
      }
    } catch {
      setData(null);
      setEmpty(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch(`/api/matches/${encodeURIComponent(matchId)}/summary?innings=${innings}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setData(null);
          setEmpty(true);
          return;
        }
        const json = (await res.json()) as SummaryData;
        if (Array.isArray(json.highlights) && json.highlights.length === 3) {
          setData(json);
          setEmpty(false);
        } else {
          setData(null);
          setEmpty(true);
        }
      })
      .catch(() => {
        if (active) {
          setData(null);
          setEmpty(true);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [matchId, innings]);

  return (
    <section aria-label="Innings summary highlights" className="kb-card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#35c9e8]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-white">Innings Summary — 3 Key Highlights</h2>
          {data && (
            <span className="rounded-full border border-[#35c9e8]/30 bg-[#35c9e8]/10 px-2 py-0.5 font-mono text-[10px] uppercase text-[#35c9e8]">
              {data.source}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {([1, 2] as const).map((inn) => (
            <button
              key={inn}
              type="button"
              onClick={() => setInnings(inn)}
              aria-pressed={innings === inn}
              className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                innings === inn
                  ? "border-[#b7f34a]/50 bg-[#b7f34a]/15 text-[#b7f34a]"
                  : "border-white/10 bg-white/5 text-[#93a1b5] hover:text-white"
              }`}
            >
              Innings {inn}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void loadSummary(innings)}
            disabled={loading}
            aria-label="Refresh innings summary"
            className="inline-flex items-center rounded-lg border border-white/10 bg-white/5 p-1.5 text-[#93a1b5] hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="mt-4 space-y-2.5" aria-busy="true">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-8 animate-pulse rounded-lg bg-white/5" />
          ))}
        </div>
      ) : empty || !data ? (
        <p className="mt-4 text-xs text-[#93a1b5]">
          No summary recorded yet for Innings {innings}. Highlights generate automatically as deliveries progress and at innings completion.
        </p>
      ) : (
        <ol className="mt-4 grid gap-3 md:grid-cols-3">
          {data.highlights.map((item, idx) => (
            <li
              key={idx}
              className="rounded-xl border border-white/8 bg-[#080b10]/70 p-3.5 text-xs leading-relaxed text-[#e6edf5]"
            >
              <span className="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider text-[#b7f34a]">
                Highlight 0{idx + 1}
              </span>
              {item}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
