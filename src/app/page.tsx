import Link from "next/link";
import { ArrowRight, Radio, Sparkles, Target, Trophy } from "lucide-react";
import { HeroExperience } from "@/components/home/hero-experience";
import { StadiumBackground } from "@/components/home/stadium-background";
import { DEMO_MATCH_ID, DEMO_MATCH_TITLE, DEMO_TEAMS, DEMO_VENUE } from "@/server/cricket/teams";

const FEATURES = [
  {
    title: "Native WebSocket Replay",
    desc: "Seamlessly catch up on past balls without missing live action or seeing duplicate updates.",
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
    desc: "Track your score in real time against other fans as each over settles.",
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
    <>
      <StadiumBackground />
      <div className="relative z-10 space-y-8">
        {/* Interactive 3D Broadcast Hero */}
        <HeroExperience
          matchId={DEMO_MATCH_ID}
          matchTitle={DEMO_MATCH_TITLE}
          venue={DEMO_VENUE}
          teamA={{ code: teamA.code, name: teamA.name }}
          teamB={{ code: teamB.code, name: teamB.name }}
        />

        {/* Capabilities Grid */}
        <section
          aria-label="Platform features"
          className="kb-fade-in-up-delay grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {FEATURES.map(({ title, desc, href, icon: Icon, accent }) => (
            <Link
              key={href}
              href={href}
              className="kb-card kb-card-hover flex flex-col justify-between p-5 backdrop-blur-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f34a]"
            >
              <div className="space-y-3">
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5">
                  <Icon className={`h-5 w-5 ${accent}`} aria-hidden="true" />
                </div>
                <h3 className="text-sm font-semibold text-white">{title}</h3>
                <p className="text-xs leading-relaxed text-[#93a1b5]">{desc}</p>
              </div>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-[#b7f34a]">
                View replay tech <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </span>
            </Link>
          ))}
        </section>
      </div>
    </>
  );
}
