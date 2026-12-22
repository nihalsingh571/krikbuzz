"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Loader2, Pause, Play, RotateCcw, Shield, ShieldAlert, StepForward } from "lucide-react";
import { loadSession, onAuthChange, type ClientSession } from "@/lib/auth/client";
import { DEMO_MATCH_ID } from "@/server/cricket/teams";

type SimAction = "start" | "pause" | "step" | "reset-cycle";
type AuthGate = "checking" | "unauthenticated" | "forbidden" | "authorized";

export default function AdminPage() {
  const router = useRouter();
  const [session, setSession] = useState<ClientSession | null>(null);
  const [gate, setGate] = useState<AuthGate>("checking");
  const [redisMode, setRedisMode] = useState<string | null>(null);
  const [busy, setBusy] = useState<SimAction | null>(null);
  const [result, setResult] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    let active = true;

    async function verifyAccess() {
      const current = loadSession();
      if (!active) return;
      setSession(current);

      if (!current) {
        setGate("unauthenticated");
        router.replace("/login?next=/admin");
        return;
      }

      if (current.user.role !== "ADMIN") {
        setGate("forbidden");
        return;
      }

      // Server-side verification so a forged localStorage role can never unlock the UI.
      try {
        const res = await fetch("/api/admin/status", {
          headers: { Authorization: `Bearer ${current.token}` },
          cache: "no-store",
        });
        if (!active) return;
        if (res.status === 401) {
          setGate("unauthenticated");
          router.replace("/login?next=/admin");
          return;
        }
        if (res.status === 403 || !res.ok) {
          setGate("forbidden");
          return;
        }
        const data = (await res.json()) as { redisMode?: string };
        setRedisMode(data.redisMode ?? null);
        setGate("authorized");
      } catch {
        if (active) setGate("forbidden");
      }
    }

    void verifyAccess();
    const unsub = onAuthChange(() => {
      void verifyAccess();
    });
    return () => {
      active = false;
      unsub();
    };
  }, [router]);

  async function runAction(action: SimAction) {
    if (!session || gate !== "authorized") return;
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

  if (gate === "checking" || gate === "unauthenticated") {
    return (
      <div className="mx-auto max-w-xl py-10">
        <div className="kb-card flex items-center gap-3 p-6 text-sm text-[#93a1b5]">
          <Loader2 className="h-4 w-4 animate-spin text-[#b7f34a]" aria-hidden="true" />
          <span>
            {gate === "unauthenticated"
              ? "Redirecting to sign in..."
              : "Verifying administrator permissions..."}
          </span>
        </div>
      </div>
    );
  }

  if (gate === "forbidden") {
    return (
      <div className="mx-auto max-w-xl py-10">
        <section className="kb-card space-y-4 border-[#ff5c6c]/30 p-6 sm:p-8" role="alert">
          <div className="flex items-center gap-2.5 text-[#ff5c6c]">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
            <h1 className="text-xl font-bold">403 — Administrator Access Required</h1>
          </div>
          <p className="text-sm text-[#93a1b5]">
            Your account does not have the <span className="font-mono text-white">ADMIN</span> role.
            All simulator controls are strictly enforced server-side.
          </p>
          <div className="flex gap-3 pt-1">
            <Link
              href="/live"
              className="rounded-xl bg-[#b7f34a] px-4 py-2 text-xs font-bold text-[#080b10]"
            >
              Back to Live Centre
            </Link>
            <Link
              href="/login"
              className="rounded-xl border border-white/12 bg-white/5 px-4 py-2 text-xs font-semibold text-white"
            >
              Sign in as Admin
            </Link>
          </div>
        </section>
      </div>
    );
  }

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
          Verified server-side ADMIN session · Event bus:{" "}
          <span className="font-mono text-[#35c9e8]">{redisMode ?? "unknown"}</span>
        </p>
      </header>

      <section className="kb-card space-y-5 p-6">
        <p className="text-xs text-[#93a1b5]">
          Signed in as <strong className="text-white">{session?.user.email}</strong> (role:{" "}
          <span className="font-mono text-[#b7f34a]">ADMIN</span>)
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
