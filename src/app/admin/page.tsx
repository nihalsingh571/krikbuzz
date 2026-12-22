"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Loader2, Pause, Play, RotateCcw, Shield, StepForward } from "lucide-react";
import { loadSession, onAuthChange, type ClientSession } from "@/lib/auth/client";
import { DEMO_MATCH_ID } from "@/server/cricket/teams";

type SimAction = "start" | "pause" | "step" | "reset-cycle";

export default function AdminPage() {
  const [session, setSession] = useState<ClientSession | null>(null);
  const [busy, setBusy] = useState<SimAction | null>(null);
  const [result, setResult] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    const sync = () => setSession(loadSession());
    sync();
    return onAuthChange(sync);
  }, []);

  async function runAction(action: SimAction) {
    if (!session) return;
    setBusy(action);
    setResult(null);
    try {
      const res = await fetch(`/api/matches/${DEMO_MATCH_ID}/simulate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json()) as {
        status?: string;
        cycleId?: number;
        lastSeq?: number;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(data.error?.message ?? `Action failed (${res.status})`);
      }
      setResult({
        tone: "ok",
        text: `Simulator "${action}" succeeded — status: ${data.status}, cycle ${data.cycleId}, lastSeq ${data.lastSeq}.`,
      });
    } catch (err) {
      setResult({
        tone: "err",
        text: err instanceof Error ? err.message : "Request failed",
      });
    } finally {
      setBusy(null);
    }
  }

  const controls: readonly { action: SimAction; label: string; icon: typeof Play; desc: string }[] = [
    { action: "start", label: "Start", icon: Play, desc: "Resume durable ticking" },
    { action: "pause", label: "Pause", icon: Pause, desc: "Pause new deliveries" },
    { action: "step", label: "Queue Next Ball", icon: StepForward, desc: "Make next tick due now" },
    { action: "reset-cycle", label: "New Cycle", icon: RotateCcw, desc: "Increment cycleId (seq never resets)" },
  ];

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#b7f34a]">
          Operations
        </p>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold text-white sm:text-3xl">
          <Shield className="h-6 w-6 text-[#b7f34a]" aria-hidden="true" />
          Admin Simulator Console
        </h1>
        <p className="mt-1 text-sm text-[#93a1b5]">
          Protected server-side by ADMIN RBAC (`POST /api/matches/demo/simulate`).
        </p>
      </header>

      <section className="kb-card p-6 space-y-5">
        {!session ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-[#cfd8e3]">
            <span>Sign in with the seeded administrator account to control the match simulator.</span>
            <Link href="/login" className="rounded-lg bg-[#b7f34a] px-4 py-2 text-xs font-bold text-[#080b10]">
              Sign in
            </Link>
          </div>
        ) : (
          <>
            <p className="text-xs text-[#93a1b5]">
              Signed in as <strong className="text-white">{session.user.email}</strong> (role:{" "}
              <span className="font-mono text-[#35c9e8]">{session.user.role}</span>)
            </p>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {controls.map(({ action, label, icon: Icon, desc }) => (
                <button
                  key={action}
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void runAction(action)}
                  className="kb-card-hover flex flex-col items-start gap-2 rounded-xl border border-white/10 bg-[#080b10]/70 p-4 text-left disabled:opacity-50"
                >
                  <span className="inline-flex items-center gap-2 text-sm font-bold text-white">
                    {busy === action ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#b7f34a]" aria-hidden="true" />
                    ) : (
                      <Icon className="h-4 w-4 text-[#b7f34a]" aria-hidden="true" />
                    )}
                    {label}
                  </span>
                  <span className="text-xs text-[#93a1b5]">{desc}</span>
                </button>
              ))}
            </div>
          </>
        )}

        {result && (
          <p
            role="status"
            aria-live="polite"
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              result.tone === "ok"
                ? "border-[#b7f34a]/35 bg-[#b7f34a]/10 text-[#b7f34a]"
                : "border-[#ff5c6c]/35 bg-[#ff5c6c]/10 text-[#ff5c6c]"
            }`}
          >
            {result.text}
          </p>
        )}
      </section>
    </div>
  );
}
