"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Lock, Target } from "lucide-react";
import { loadSession, onAuthChange, type ClientSession } from "@/lib/auth/client";
import { useMatchStream } from "@/lib/realtime/use-match-stream";
import { StatusBadge } from "@/components/ui/status-badge";
import { DEMO_MATCH_ID } from "@/server/cricket/teams";

type Bucket = "0-5" | "6-10" | "11+";

const BUCKETS: readonly { value: Bucket; label: string; hint: string }[] = [
  { value: "0-5", label: "0 – 5 runs", hint: "Tight over / wicket pressure" },
  { value: "6-10", label: "6 – 10 runs", hint: "Steady rotation + a boundary" },
  { value: "11+", label: "11+ runs", hint: "Big hitting / expensive over" },
];

export default function PredictionsPage() {
  const stream = useMatchStream(DEMO_MATCH_ID);
  const [session, setSession] = useState<ClientSession | null>(null);
  const [selected, setSelected] = useState<Bucket>("6-10");
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    const sync = () => setSession(loadSession());
    sync();
    return onAuthChange(sync);
  }, []);

  const latest = stream.latestBall?.delivery;
  const currentInnings: 1 | 2 = latest?.innings ?? 1;
  const targetOver = latest ? Math.min(20, Math.floor(latest.legalBalls / 6) + 2) : 1;

  async function submitPrediction() {
    if (!session) return;
    setSubmitting(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/matches/${DEMO_MATCH_ID}/predictions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          innings: currentInnings,
          over: targetOver,
          bucket: selected,
        }),
      });
      const data = (await res.json()) as {
        prediction?: { innings: number; over: number; bucket: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(data.error?.message ?? `Could not submit (${res.status})`);
      }
      setStatusMsg({
        tone: "ok",
        text: `Locked in: ${selected} runs for Innings ${currentInnings}, Over ${targetOver}.`,
      });
    } catch (err) {
      setStatusMsg({
        tone: "err",
        text: err instanceof Error ? err.message : "Prediction failed",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#b7f34a]">
            Over Predictions
          </p>
          <h1 className="mt-1 text-2xl font-bold text-white sm:text-3xl">
            Predict the next over&apos;s run bucket
          </h1>
          <p className="mt-1 text-sm text-[#93a1b5]">
            10 pts exact · 3 pts adjacent bucket · 0 otherwise. One pick per over per cycle.
          </p>
        </div>
        <StatusBadge
          tone="cyan"
          label={`Innings ${currentInnings} · Over ${targetOver} Open`}
        />
      </header>

      <section className="kb-card p-6 space-y-5">
        <div className="grid gap-3 sm:grid-cols-3">
          {BUCKETS.map((b) => {
            const active = selected === b.value;
            return (
              <button
                key={b.value}
                type="button"
                onClick={() => setSelected(b.value)}
                aria-pressed={active}
                className={`rounded-xl border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f34a] ${
                  active
                    ? "border-[#b7f34a]/60 bg-[#b7f34a]/12 text-white"
                    : "border-white/10 bg-[#080b10]/70 text-[#cfd8e3] hover:border-white/25"
                }`}
              >
                <p className="font-mono text-lg font-bold text-white">{b.label}</p>
                <p className="mt-1 text-xs text-[#93a1b5]">{b.hint}</p>
              </button>
            );
          })}
        </div>

        {!session ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-[#cfd8e3]">
            <span className="inline-flex items-center gap-2">
              <Lock className="h-4 w-4 text-[#35c9e8]" aria-hidden="true" />
              Sign in as a fan to lock in predictions and earn leaderboard points.
            </span>
            <Link
              href="/login"
              className="rounded-lg bg-[#b7f34a] px-3.5 py-1.5 text-xs font-bold text-[#080b10]"
            >
              Sign in
            </Link>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submitPrediction()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#b7f34a] px-5 py-2.5 text-sm font-bold text-[#080b10] disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Target className="h-4 w-4" aria-hidden="true" />
              )}
              Lock Prediction ({selected})
            </button>
            <span className="text-xs text-[#93a1b5]">
              Signed in as <strong className="text-white">{session.user.name}</strong>
            </span>
          </div>
        )}

        {statusMsg && (
          <p
            role="status"
            aria-live="polite"
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              statusMsg.tone === "ok"
                ? "border-[#b7f34a]/35 bg-[#b7f34a]/10 text-[#b7f34a]"
                : "border-[#ff5c6c]/35 bg-[#ff5c6c]/10 text-[#ff5c6c]"
            }`}
          >
            {statusMsg.tone === "ok" && <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />}
            {statusMsg.text}
          </p>
        )}
      </section>
    </div>
  );
}
