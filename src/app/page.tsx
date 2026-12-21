import Link from "next/link";
import { ArrowRight, Radio, ShieldCheck, Sparkles, Target, Trophy, Zap } from "lucide-react";
import { StatusBadge } from "@/components/ui/status-badge";
import { DEMO_MATCH_ID, DEMO_MATCH_TITLE, DEMO_TEAMS, DEMO_VENUE } from "@/server/cricket/teams";

const FEATURES = [
  {
    title: "Native WebSocket Replay",
    desc: "Subscribe-and-buffer handshake eliminates the replay/live race condition with monotonic seq deduplication.",
    href: "/live",
    icon: Radio,
    accent: "text-[#b7f34a]",
  },
  {
    title: "Over Predictions",
    desc: "Pick the run bucket (0–5, 6–10, 11+) for the next over. 10 pts exact, 3 pts adjacent, 0 otherwise.",
    href: "/predictions",
    icon: Target,
    accent: "text-[#35c9e8]",
  },
  {
    title: "Live Leaderboard",
    desc: "Server-computed rankings from persisted prediction results with per-cycle isolation.",
    href: "/leaderboard",
    icon: Trophy,
    accent: "text-[#b7f34a]",
  },
  {
    title: "Grounded Match AI",
    desc: "Ask questions answered directly from Postgres facts with deterministic templates when the LLM is offline.",
    href: "/ask",
    icon: Sparkles,
    accent: "text-[#35c9e8]",
  },
];

export default function HomePage() {
  const [teamA, teamB] = DEMO_TEAMS;

  return (
    <div className="space-y-8">
      {/* Broadcast Hero */}
      <section className="kb-card relative overflow-hidden p-6 sm:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#b7f34a]/8 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-[#35c9e8]/8 blur-3xl"
        />

        <div className="relative z-10 grid gap-8 lg:grid-cols-[1.35fr_1fr] lg:items-center">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone="lime" label="T20 Demo Fixture" pulse />
              <StatusBadge tone="cyan" label="Native WS /ws" />
            </div>

            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-5xl sm:leading-[1.08]">
              Real-time cricket, engineered for{" "}
              <span className="text-[#b7f34a]">zero missed balls</span>.
            </h1>

            <p className="max-w-xl text-sm leading-relaxed text-[#93a1b5] sm:text-base">
              Ball-by-ball broadcast delivery over native WebSockets with durable Postgres
              sequencing, interactive over predictions, moderated fan chat, and database-grounded
              AI analysis.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/live"
                className="inline-flex items-center gap-2 rounded-xl bg-[#b7f34a] px-5 py-2.5 text-sm font-bold text-[#080b10] transition-transform hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f34a]"
              >
                Open Live Centre
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/ask"
                className="inline-flex items-center gap-2 rounded-xl border border-white/12 bg-white/5 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:border-[#35c9e8]/40 hover:text-[#35c9e8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#35c9e8]"
              >
                Ask the Match AI
              </Link>
            </div>
          </div>

          {/* Featured Fixture Card (honest pre-stream state) */}
          <div className="rounded-2xl border border-white/10 bg-[#080b10]/70 p-5 backdrop-blur-sm">
            <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-widest text-[#93a1b5]">
              <span>Match ID: {DEMO_MATCH_ID}</span>
              <span>20 Overs</span>
            </div>

            <h2 className="mt-2 text-sm font-semibold text-white">{DEMO_MATCH_TITLE}</h2>
            <p className="text-xs text-[#93a1b5]">{DEMO_VENUE}</p>

            <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-xl border border-white/8 bg-[#111720] p-4">
              <div>
                <p className="font-mono text-xl font-bold text-white">{teamA.code}</p>
                <p className="text-[11px] text-[#93a1b5]">{teamA.name}</p>
              </div>
              <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] font-bold text-[#93a1b5]">
                VS
              </span>
              <div className="text-right">
                <p className="font-mono text-xl font-bold text-white">{teamB.code}</p>
                <p className="text-[11px] text-[#93a1b5]">{teamB.name}</p>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 text-xs text-[#93a1b5]">
              <span className="inline-flex items-center gap-1.5">
                <Zap className="h-3.5 w-3.5 text-[#b7f34a]" aria-hidden="true" />
                2.5s deterministic engine ready
              </span>
              <span className="inline-flex items-center gap-1 text-[#35c9e8]">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Phase 1
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Grid */}
      <section aria-label="Platform features" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map(({ title, desc, href, icon: Icon, accent }) => (
          <Link
            key={href}
            href={href}
            className="kb-card kb-card-hover flex flex-col justify-between p-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f34a]"
          >
            <div className="space-y-3">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5">
                <Icon className={`h-5 w-5 ${accent}`} aria-hidden="true" />
              </div>
              <h3 className="text-sm font-semibold text-white">{title}</h3>
              <p className="text-xs leading-relaxed text-[#93a1b5]">{desc}</p>
            </div>
            <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-[#b7f34a]">
              Explore <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </span>
          </Link>
        ))}
      </section>
    </div>
  );
}
