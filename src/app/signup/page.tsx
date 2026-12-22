"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Loader2, UserPlus } from "lucide-react";
import { saveSession, type ClientUser } from "@/lib/auth/client";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: ClientUser;
        error?: { message?: string };
      };
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error?.message ?? `Signup failed (${res.status})`);
      }
      saveSession({ token: data.token, user: data.user });
      router.push("/live");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create account");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-6">
      <div className="kb-card p-6 sm:p-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#35c9e8]">
          Join the Stands
        </p>
        <h1 className="mt-1 text-2xl font-bold text-white">Create your fan account</h1>
        <p className="mt-1 text-sm text-[#93a1b5]">
          Compete on the prediction leaderboard and chat live during every over.
        </p>

        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="signup-name" className="block text-xs font-semibold text-[#cfd8e3]">
              Display Name
            </label>
            <input
              id="signup-name"
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nihal"
              className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#080b10] px-3.5 py-2.5 text-sm text-white placeholder:text-[#93a1b5]/60 focus:border-[#35c9e8]/60 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="signup-email" className="block text-xs font-semibold text-[#cfd8e3]">
              Email
            </label>
            <input
              id="signup-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@example.com"
              className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#080b10] px-3.5 py-2.5 text-sm text-white placeholder:text-[#93a1b5]/60 focus:border-[#35c9e8]/60 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="signup-password" className="block text-xs font-semibold text-[#cfd8e3]">
              Password (min 8 chars)
            </label>
            <input
              id="signup-password"
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#080b10] px-3.5 py-2.5 text-sm text-white placeholder:text-[#93a1b5]/60 focus:border-[#35c9e8]/60 focus:outline-none"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-xl border border-[#ff5c6c]/30 bg-[#ff5c6c]/10 px-3 py-2 text-xs text-[#ff5c6c]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#b7f34a] px-4 py-2.5 text-sm font-bold text-[#080b10] transition-opacity disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <UserPlus className="h-4 w-4" aria-hidden="true" />}
            Create account
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-[#93a1b5]">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-[#b7f34a] hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
