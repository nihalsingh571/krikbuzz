"use client";

import { memo, useMemo } from "react";
import { BarChart3, Flame, ShieldAlert, TrendingUp } from "lucide-react";
import type { BallEvent } from "@/lib/realtime/protocol";
import { computeMatchInsights } from "@/lib/cricket/insights";

/**
 * Live Match Insights panel:
 * 1. Heuristic Win Probability (always sums to 100%, clearly labelled as estimate)
 * 2. Next-Over Projections (projected runs, boundary probability, wicket risk)
 * 3. Runs-per-Over Bar Chart (lime for high-scoring overs >=12, cyan for normal, wicket markers)
 *
 * Purely derived from the existing WebSocket ball stream — zero extra API or LLM calls.
 */
export const MatchInsights = memo(function MatchInsights({
  balls,
}: {
  balls: readonly BallEvent[];
}) {
  const insights = useMemo(() => computeMatchInsights(balls), [balls]);

  if (!insights) {
    return (
      <section aria-label="Match insights" className="kb-card p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-[#b7f34a]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-white">Match Insights</h2>
        </div>
        <p className="mt-3 text-xs text-[#93a1b5]">
          Live win probability, next-over projections, and the runs-per-over chart will appear as soon as deliveries arrive.
        </p>
      </section>
    );
  }

  const [battingTeam, bowlingTeam] = insights.winProbability;

  return (
    <section aria-label="Match insights" className="kb-card space-y-6 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-[#b7f34a]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-white">
            Match Insights · Innings {insights.innings}
          </h2>
        </div>
        <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[10px] font-medium text-[#93a1b5]">
          Live heuristic estimates
        </span>
      </div>

      {/* 1. Win Probability */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#93a1b5]">
            Estimated Win Probability
          </h3>
          {insights.target !== null && !insights.isMatchCompleted && (
            <span className="font-mono text-[11px] text-[#35c9e8]">
              Need {insights.runsNeeded} off {insights.ballsRemaining} balls (Target {insights.target})
            </span>
          )}
          {insights.isMatchCompleted && (
            <span className="font-mono text-[11px] text-[#b7f34a]">Match completed</span>
          )}
        </div>

        <div className="flex items-center justify-between text-xs font-semibold">
          <span className="flex items-center gap-1.5 text-white">
            <span className="inline-block h-2 w-2 rounded-full bg-[#b7f34a]" aria-hidden="true" />
            {battingTeam.name}{" "}
            <span className="font-mono text-[#b7f34a]">{battingTeam.probability}%</span>
          </span>
          <span className="flex items-center gap-1.5 text-white">
            <span className="font-mono text-[#35c9e8]">{bowlingTeam.probability}%</span>{" "}
            {bowlingTeam.name}
            <span className="inline-block h-2 w-2 rounded-full bg-[#35c9e8]" aria-hidden="true" />
          </span>
        </div>

        <div
          role="img"
          aria-label={`Estimated win probability: ${battingTeam.name} ${battingTeam.probability} percent, ${bowlingTeam.name} ${bowlingTeam.probability} percent`}
          className="flex h-3 w-full overflow-hidden rounded-full bg-white/10"
        >
          <div
            className="h-full bg-[#b7f34a] transition-[width] duration-500 ease-out"
            style={{ width: `${battingTeam.probability}%` }}
          />
          <div
            className="h-full bg-[#35c9e8] transition-[width] duration-500 ease-out"
            style={{ width: `${bowlingTeam.probability}%` }}
          />
        </div>

        <p className="text-[11px] text-[#93a1b5]">
          Heuristic estimate based on live score, wickets, remaining balls, and recent form — not a guaranteed outcome or trained ML model.
        </p>
      </div>

      {/* 2. Next-Over Predictions */}
      <div className="space-y-2.5 border-t border-white/8 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#93a1b5]">
            Next-Over Projections (Estimate)
          </h3>
          <span className="text-[11px] text-[#93a1b5]">
            Blended with T20 baselines ({insights.nextOver.sampleBalls} recent balls)
          </span>
        </div>

        <dl className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-white/8 bg-[#080b10]/70 p-3.5">
            <dt className="flex items-center gap-1.5 text-[11px] text-[#93a1b5]">
              <BarChart3 className="h-3.5 w-3.5 text-[#b7f34a]" aria-hidden="true" />
              Projected Runs
            </dt>
            <dd className="mt-1 font-mono text-2xl font-bold text-white">
              {insights.nextOver.projectedRuns.toFixed(1)}
            </dd>
          </div>

          <div className="rounded-xl border border-white/8 bg-[#080b10]/70 p-3.5">
            <dt className="flex items-center gap-1.5 text-[11px] text-[#93a1b5]">
              <Flame className="h-3.5 w-3.5 text-[#35c9e8]" aria-hidden="true" />
              Boundary Chance
            </dt>
            <dd className="mt-1 font-mono text-2xl font-bold text-[#35c9e8]">
              {insights.nextOver.boundaryProbability}%
            </dd>
          </div>

          <div className="rounded-xl border border-white/8 bg-[#080b10]/70 p-3.5">
            <dt className="flex items-center gap-1.5 text-[11px] text-[#93a1b5]">
              <ShieldAlert className="h-3.5 w-3.5 text-[#ff5c6c]" aria-hidden="true" />
              Wicket Risk
            </dt>
            <dd className="mt-1 font-mono text-2xl font-bold text-[#ff5c6c]">
              {insights.nextOver.wicketRisk}%
            </dd>
          </div>
        </dl>
      </div>

      {/* 3. Runs-per-Over Chart */}
      <div className="space-y-3 border-t border-white/8 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#93a1b5]">
            Runs per Over · Innings {insights.innings}
          </h3>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#93a1b5]">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#b7f34a]" aria-hidden="true" />
              High (12+)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#35c9e8]" aria-hidden="true" />
              Normal
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#ff5c6c]" aria-hidden="true" />
              Wicket
            </span>
          </div>
        </div>

        <div
          role="list"
          aria-label={`Runs per over bar chart for innings ${insights.innings}`}
          className="flex h-40 items-end gap-1.5 overflow-x-auto rounded-xl border border-white/8 bg-[#080b10]/70 px-3 pb-3 pt-6"
        >
          {insights.oversChart.map((bar) => {
            const heightPct = Math.max(8, Math.round((bar.runs / insights.maxOverRuns) * 100));
            return (
              <div
                key={bar.over}
                role="listitem"
                aria-label={`Over ${bar.over}: ${bar.runs} runs, ${bar.wickets} wicket${bar.wickets === 1 ? "" : "s"}`}
                className="flex h-full min-w-7 flex-1 flex-col items-center justify-end gap-1"
              >
                <span className="font-mono text-[10px] font-semibold text-white">
                  {bar.runs}
                </span>
                <div className="relative flex w-full max-w-8 flex-1 items-end justify-center">
                  <div
                    className={`w-full rounded-t-md transition-[height] duration-300 ease-out ${
                      bar.isHighScoring ? "bg-[#b7f34a]" : "bg-[#35c9e8]"
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                  {bar.wickets > 0 && (
                    <span
                      title={`${bar.wickets} wicket${bar.wickets === 1 ? "" : "s"} in over ${bar.over}`}
                      className="absolute -top-2 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[#ff5c6c] px-0.5 font-mono text-[9px] font-bold text-[#080b10]"
                    >
                      {bar.wickets > 1 ? bar.wickets : "W"}
                    </span>
                  )}
                </div>
                <span className="font-mono text-[10px] text-[#93a1b5]">{bar.over}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
});
