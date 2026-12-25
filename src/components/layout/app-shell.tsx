"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity,
  LogIn,
  LogOut,
  MessageSquare,
  Shield,
  Sparkles,
  Target,
  Trophy,
  Tv,
} from "lucide-react";
import { clearSession, loadSession, onAuthChange, type ClientSession } from "@/lib/auth/client";
import { StadiumBackground } from "@/components/home/stadium-background";

const NAV_ITEMS = [
  { href: "/", label: "Match Centre", short: "Home", icon: Tv, adminOnly: false },
  { href: "/live", label: "Live", short: "Live", icon: Activity, adminOnly: false },
  { href: "/predictions", label: "Predictions", short: "Predict", icon: Target, adminOnly: false },
  { href: "/leaderboard", label: "Leaderboard", short: "Ranks", icon: Trophy, adminOnly: false },
  { href: "/chat", label: "Fan Zone", short: "Chat", icon: MessageSquare, adminOnly: false },
  { href: "/ask", label: "Ask AI", short: "Ask", icon: Sparkles, adminOnly: false },
  { href: "/admin", label: "Admin", short: "Admin", icon: Shield, adminOnly: true },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [session, setSession] = useState<ClientSession | null>(null);

  useEffect(() => {
    const sync = () => setSession(loadSession());
    sync();
    return onAuthChange(sync);
  }, []);

  const visibleNav = NAV_ITEMS.filter(
    (item) => !item.adminOnly || session?.user.role === "ADMIN",
  );

  const footerCopy = (() => {
    if (pathname === "/predictions") {
      return {
        tagline: "Krikbuzz Live. Real-time ball-by-ball cricket predictions and commentary.",
        status: "API Status: Operational",
      };
    }
    if (pathname === "/leaderboard") {
      return {
        tagline: "Krikbuzz Live · Real-time cricket scores and commentary.",
        status: "System status: Normal",
      };
    }
    if (pathname === "/chat") {
      return {
        tagline: "Krikbuzz Live · Fast, live ball-by-ball cricket updates.",
        status: "System Operational",
      };
    }
    return {
      tagline: "Krikbuzz Live · Real-time cricket scores and commentary.",
      status: "System Operational",
    };
  })();

  return (
    <>
      <StadiumBackground />
      <div className="relative z-10 flex min-h-screen flex-col">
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
            {visibleNav.map(({ href, label, icon: Icon }) => {
              const active = pathname === href && !(pathname === "/" && href === "/");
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

          {session ? (
            <div className="flex items-center gap-2">
              <span className="hidden text-xs text-[#93a1b5] sm:inline">
                <strong className="text-white">{session.user.name}</strong>
                {session.user.role === "ADMIN" && (
                  <span className="ml-1.5 rounded bg-[#b7f34a]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#b7f34a]">
                    ADMIN
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={() => clearSession()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:border-[#ff5c6c]/40 hover:text-[#ff5c6c]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign out
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#b7f34a] px-3.5 py-1.5 text-xs font-bold text-[#080b10] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f34a]"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              Sign in
            </Link>
          )}
        </div>

        {/* Mobile / tablet horizontal navigation strip */}
        <nav
          aria-label="Mobile navigation"
          className="flex items-center gap-1 overflow-x-auto border-t border-white/6 px-3 py-1.5 lg:hidden"
        >
          {visibleNav.map(({ href, short, icon: Icon }) => {
            const active = pathname === href && !(pathname === "/" && href === "/");
            return (
              <Link
                key={href}
                href={href}
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium ${
                  active
                    ? "bg-[#b7f34a]/15 text-[#b7f34a]"
                    : "text-[#93a1b5] hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {short}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>

      <footer className="border-t border-white/8 bg-[#080b10]/90">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-2 px-4 py-5 text-xs text-[#93a1b5] sm:flex-row sm:items-center sm:px-6">
          <p>{footerCopy.tagline}</p>
          <p className="font-mono text-[11px] text-[#93a1b5]/80">{footerCopy.status}</p>
        </div>
      </footer>
      </div>
    </>
  );
}
