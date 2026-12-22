import { AskPanel } from "@/components/ask/ask-panel";
import { DEMO_MATCH_ID } from "@/server/cricket/teams";

export const metadata = { title: "Ask the Match AI — Krikbuzz Live" };

export default function AskPage() {
  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#35c9e8]">Ask the Match</p>
        <h1 className="mt-1 text-2xl font-bold text-white sm:text-3xl">Grounded match answers — by text or voice</h1>
        <p className="mt-1 max-w-2xl text-sm text-[#93a1b5]">
          Every number comes from persisted ball-by-ball data. Unsupported questions are declined rather than guessed.
        </p>
      </header>
      <AskPanel matchId={DEMO_MATCH_ID} />
    </div>
  );
}
