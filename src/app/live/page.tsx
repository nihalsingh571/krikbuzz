import { InningsSummaryCard } from "@/components/live/innings-summary-card";
import { LiveScorecard } from "@/components/live/live-scorecard";
import { WicketAlertsToggle } from "@/components/notifications/wicket-alerts-toggle";
import { DEMO_MATCH_ID, DEMO_MATCH_TITLE, DEMO_VENUE } from "@/server/cricket/teams";

export const metadata = { title: "Live Match Centre — Krikbuzz Live" };

export default function LivePage() {
  return (
    <div className="space-y-6">
      <header className="kb-fade-in-up flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#b7f34a]">Live Match Centre</p>
          <h1 className="mt-1 text-2xl font-bold text-white sm:text-3xl">{DEMO_MATCH_TITLE}</h1>
          <p className="text-sm text-[#93a1b5]">{DEMO_VENUE} · T20</p>
        </div>
        <WicketAlertsToggle />
      </header>
      <div className="kb-fade-in-up-delay space-y-6">
        <LiveScorecard matchId={DEMO_MATCH_ID} />
        <InningsSummaryCard matchId={DEMO_MATCH_ID} />
      </div>
    </div>
  );
}
