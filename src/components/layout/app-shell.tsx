"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  MessageSquare,
  Shield,
  Sparkles,
  Target,
  Trophy,
  Tv,
  LogIn,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "Match Centre", icon: Tv },
  { href: "/live", label: "Live", icon: Activity },
  { href: "/predictions", label: "Predictions", icon: Target },
  { href: "/leaderboard", label: "Leaderboard", icon: Trophy },
  { href: "/chat", label: "Fan Zone", icon: MessageSquare },
  { href: "/ask", label: "Ask AI", icon: Sparkles },
  { href: "/admin", label: "Admin", icon: Shield },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-white/8 bg-[#080b10]/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#b7f34a]"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#b7f34a] text-[#080b10] font-black text-sm tracking-tight shadow-[0_0_24px_rgba(183,243,74,0.3)]">
              KB
            </span>
            <span className="flex flex-col leading-none">
              <span className="text-sm font-bold tracking-wide text-white">
                KRIKBUZZ <span className="text-[#b7f34a]">LIVE</span>
              </span>
              <span className="text-[10px] font-medium uppercase tracking-[0.18em] text-[#93a1b5]">
                Broadcast Engine
              </span>
            </span>
          </Link>

          <nav aria-label="Primary navigation" className="hidden items-center gap-1 lg:flex">
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f34a] ${
                    active
                      ? "bg-[#b7f34a]/12 text-[#b7f34a] border border-[#b7f34a]/30"
                      : "text-[#93a1b5] hover:bg-white/5 hover:text-white border border-transparent"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {label}
                </Link>
              );
            })}
          </nav>

          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:border-[#b7f34a]/40 hover:bg-[#b7f34a]/10 hover:text-[#b7f34a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f34a]"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            Sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>

      <footer className="border-t border-white/8 bg-[#080b10]/90">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-2 px-4 py-5 text-xs text-[#93a1b5] sm:flex-row sm:items-center sm:px-6">
          <p>
            Krikbuzz Live · Real-time cricket platform with sequence-based WebSocket replay.
          </p>
          <p className="font-mono text-[11px] text-[#93a1b5]/80">
            /ws?matchId=demo · /api/health
          </p>
        </div>
      </footer>
    </div>
  );
}
