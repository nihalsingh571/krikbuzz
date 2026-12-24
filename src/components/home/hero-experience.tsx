"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowRight, ShieldCheck, Zap } from "lucide-react";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  computeCardTilt,
  NEUTRAL_TILT,
  shouldPlayCinematicTransition,
  type CardTilt,
} from "@/lib/home/motion";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia(REDUCED_MOTION_QUERY);
  mq.addEventListener("change", onStoreChange);
  return () => mq.removeEventListener("change", onStoreChange);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

export interface HeroTeam {
  code: string;
  name: string;
}

export interface HeroExperienceProps {
  matchId: string;
  matchTitle: string;
  venue: string;
  teamA: HeroTeam;
  teamB: HeroTeam;
}

const ZOOM_DURATION_MS = 380;

/**
 * Interactive 3D Broadcast Hero & Featured Fixture Card.
 *
 * - Prefetches `/live` on mount so navigation feels instant.
 * - Mouse-responsive 3D card tilt + specular sheen (desktop pointers only;
 *   touch devices keep clean scrolling with no stuck tilt).
 * - Subtle floating motion + entrance reveal (both disabled under reduced motion).
 * - Cinematic zoom-toward-screen transition when clicking "Open Live Centre",
 *   while preserving native browser behaviour for Cmd/Ctrl/Shift/middle clicks.
 */
export function HeroExperience({
  matchId,
  matchTitle,
  venue,
  teamA,
  teamB,
}: HeroExperienceProps) {
  const router = useRouter();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [tilt, setTilt] = useState<CardTilt>(NEUTRAL_TILT);
  const [isHovering, setIsHovering] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot,
  );

  useEffect(() => {
    router.prefetch("/live");
    return () => {
      if (navTimerRef.current) clearTimeout(navTimerRef.current);
    };
  }, [router]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion || isLaunching || e.pointerType !== "mouse") return;
    const node = cardRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    setIsHovering(true);
    setTilt(computeCardTilt(e.clientX, e.clientY, rect, 8));
  };

  const handlePointerLeave = () => {
    setIsHovering(false);
    setTilt(NEUTRAL_TILT);
  };

  const handleOpenLiveClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!shouldPlayCinematicTransition(e, reducedMotion)) {
      return;
    }
    e.preventDefault();
    if (isLaunching) return;

    setTilt(NEUTRAL_TILT);
    setIsHovering(false);
    setIsLaunching(true);

    navTimerRef.current = setTimeout(() => {
      router.push("/live");
    }, ZOOM_DURATION_MS);
  };

  const cardTransform = isLaunching
    ? "perspective(1100px) scale(1.14) translate3d(0, -8px, 60px)"
    : `perspective(1100px) rotateX(${tilt.rotateX}deg) rotateY(${tilt.rotateY}deg) translateZ(0)`;

  return (
    <>
      <section className="kb-card kb-fade-in-up relative overflow-hidden p-6 sm:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#b7f34a]/10 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-[#35c9e8]/10 blur-3xl"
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
              Ultra-fast ball-by-ball updates, live over predictions, fan chat, and instant match
              insights powered by real-time data.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/live"
                onClick={handleOpenLiveClick}
                onMouseEnter={() => router.prefetch("/live")}
                onFocus={() => router.prefetch("/live")}
                className="inline-flex items-center gap-2 rounded-xl bg-[#b7f34a] px-5 py-2.5 text-sm font-bold text-[#080b10] shadow-[0_0_28px_rgba(183,243,74,0.22)] transition-transform hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f34a]"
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

          {/* 3D Interactive Featured Fixture Card */}
          <div
            className={`relative ${!isHovering && !isLaunching ? "kb-card-float" : ""}`}
            style={{ perspective: "1100px" }}
          >
            <div
              ref={cardRef}
              onPointerMove={handlePointerMove}
              onPointerLeave={handlePointerLeave}
              data-launching={isLaunching ? "true" : "false"}
              style={{
                transform: cardTransform,
                transformStyle: "preserve-3d",
                transition: isLaunching
                  ? `transform ${ZOOM_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow ${ZOOM_DURATION_MS}ms ease, border-color ${ZOOM_DURATION_MS}ms ease`
                  : isHovering
                    ? "transform 90ms ease-out, border-color 180ms ease"
                    : "transform 420ms cubic-bezier(0.22, 1, 0.36, 1), border-color 180ms ease",
              }}
              className={`relative overflow-hidden rounded-2xl border bg-[#080b10]/80 p-5 backdrop-blur-md will-change-transform ${
                isLaunching
                  ? "z-50 border-[#b7f34a]/70 shadow-[0_0_60px_rgba(183,243,74,0.35),0_20px_60px_rgba(0,0,0,0.9)]"
                  : isHovering
                    ? "border-[#35c9e8]/40 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.95),0_0_32px_rgba(53,201,232,0.14)]"
                    : "border-white/12 shadow-[0_18px_48px_-22px_rgba(0,0,0,0.9)]"
              }`}
            >
              {/* Specular cursor sheen overlay */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-2xl transition-opacity duration-200"
                style={{
                  opacity: isHovering && !reducedMotion ? 1 : 0,
                  background: `radial-gradient(280px circle at ${tilt.glareX}% ${tilt.glareY}%, rgba(183, 243, 74, 0.14), rgba(53, 201, 232, 0.06) 45%, transparent 72%)`,
                }}
              />

              <div className="relative z-10" style={{ transform: "translateZ(18px)" }}>
                <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-widest text-[#93a1b5]">
                  <span>Match ID: {matchId}</span>
                  <span>20 Overs</span>
                </div>

                <h2 className="mt-2 text-sm font-semibold text-white">{matchTitle}</h2>
                <p className="text-xs text-[#93a1b5]">{venue}</p>

                <div
                  className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-xl border border-white/10 bg-[#111720]/95 p-4 shadow-inner"
                  style={{ transform: "translateZ(12px)" }}
                >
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
          </div>
        </div>
      </section>

      {/* Cinematic transition veil while zooming into Live Match Centre */}
      {isLaunching && (
        <div
          aria-hidden="true"
          className="kb-launch-veil pointer-events-none fixed inset-0 z-50 bg-[#080b10]"
        />
      )}
    </>
  );
}
