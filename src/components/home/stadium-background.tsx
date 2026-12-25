"use client";

import { useEffect, useRef } from "react";

/** Single adjustable speed multiplier for floodlights, perspective grid, and depth motes. */
export const STADIUM_SPEED_MULTIPLIER = 2.5;

interface LightBeam {
  anchorX: number; // 0..1 viewport width
  anchorY: number; // 0..1 viewport height
  baseAngle: number;
  sweepAmp: number;
  sweepSpeed: number;
  phase: number;
  color: string;
  spread: number;
}

interface DepthMote {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
  tint: "lime" | "cyan";
}

const BEAMS: readonly LightBeam[] = [
  {
    anchorX: 0.12,
    anchorY: -0.04,
    baseAngle: Math.PI * 0.34,
    sweepAmp: 0.14,
    sweepSpeed: 0.24,
    phase: 0,
    color: "183, 243, 74", // #b7f34a
    spread: 0.22,
  },
  {
    anchorX: 0.88,
    anchorY: -0.04,
    baseAngle: Math.PI * 0.66,
    sweepAmp: 0.13,
    sweepSpeed: 0.2,
    phase: 1.9,
    color: "53, 201, 232", // #35c9e8
    spread: 0.22,
  },
  {
    anchorX: 0.5,
    anchorY: -0.08,
    baseAngle: Math.PI * 0.5,
    sweepAmp: 0.08,
    sweepSpeed: 0.16,
    phase: 3.4,
    color: "53, 201, 232",
    spread: 0.28,
  },
];

function createMotes(count: number): DepthMote[] {
  const motes: DepthMote[] = [];
  for (let i = 0; i < count; i += 1) {
    // Deterministic pseudo-random distribution so initial frame is clean & balanced.
    const seed = (i + 1) * 2654435761;
    const fx = ((seed >>> 0) % 1000) / 1000;
    const fy = (((seed * 31) >>> 0) % 1000) / 1000;
    motes.push({
      x: fx,
      y: fy,
      r: 0.9 + (i % 3) * 0.55,
      vy: -0.008 - (i % 4) * 0.004,
      vx: ((i % 2 === 0 ? 1 : -1) * (0.003 + (i % 3) * 0.002)),
      alpha: 0.14 + (i % 4) * 0.06,
      tint: i % 3 === 0 ? "lime" : "cyan",
    });
  }
  return motes;
}

/**
 * Immersive animated cricket stadium background for the homepage.
 *
 * Features:
 * - Perspective stadium outfield/pitch grid lines receding toward the horizon
 * - Subtle sweeping floodlight cones in Krikbuzz lime (#B7F34A) and cyan (#35C9E8)
 * - Soft depth motes and horizon atmospheric glow
 * - DPR-clamped canvas rendering, visibility pause, and full cleanup on unmount
 * - Strictly `pointer-events-none` and `aria-hidden` so it never blocks interaction
 * - Renders a single static frame when `prefers-reduced-motion: reduce` is active
 */
export function StadiumBackground({
  speedMultiplier = STADIUM_SPEED_MULTIPLIER,
}: {
  speedMultiplier?: number;
} = {}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;
    let width = 0;
    let height = 0;
    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    const motes = createMotes(26);

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = (t: number, dt: number) => {
      ctx.clearRect(0, 0, width, height);

      const horizonY = height * 0.44;
      const vanishX = width * 0.5;

      // 1. Subtle stadium horizon aura
      const horizonGlow = ctx.createRadialGradient(
        vanishX,
        horizonY,
        10,
        vanishX,
        horizonY,
        Math.max(width, height) * 0.62,
      );
      horizonGlow.addColorStop(0, "rgba(53, 201, 232, 0.08)");
      horizonGlow.addColorStop(0.42, "rgba(183, 243, 74, 0.045)");
      horizonGlow.addColorStop(1, "rgba(8, 11, 16, 0)");
      ctx.fillStyle = horizonGlow;
      ctx.fillRect(0, 0, width, height);

      // 2. Sweeping stadium floodlight cones
      for (const beam of BEAMS) {
        const ox = width * beam.anchorX;
        const oy = height * beam.anchorY;
        const angle =
          beam.baseAngle + Math.sin(t * beam.sweepSpeed + beam.phase) * beam.sweepAmp;
        const length = Math.hypot(width, height) * 0.92;

        const leftAngle = angle - beam.spread;
        const rightAngle = angle + beam.spread;

        const grad = ctx.createRadialGradient(ox, oy, 8, ox, oy, length);
        grad.addColorStop(0, `rgba(${beam.color}, 0.13)`);
        grad.addColorStop(0.35, `rgba(${beam.color}, 0.045)`);
        grad.addColorStop(1, `rgba(${beam.color}, 0)`);

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ox + Math.cos(leftAngle) * length, oy + Math.sin(leftAngle) * length);
        ctx.lineTo(ox + Math.cos(rightAngle) * length, oy + Math.sin(rightAngle) * length);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.restore();
      }

      // 3. Perspective stadium grid (below horizon)
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, horizonY, width, height - horizonY);
      ctx.clip();

      const gridHeight = height - horizonY;
      const scrollOffset = reducedMotion ? 0 : (t * 0.22) % 1;

      // Horizontal depth rings with exponential perspective spacing
      const hLines = 13;
      for (let i = 0; i < hLines; i += 1) {
        const progress = (i + scrollOffset) / hLines;
        const eased = progress * progress;
        const y = horizonY + eased * gridHeight;
        const alpha = 0.03 + eased * 0.14;
        ctx.strokeStyle = `rgba(53, 201, 232, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // Converging radial pitch/outfield lines
      const vLines = 14;
      for (let i = -vLines; i <= vLines; i += 1) {
        const spreadFactor = i / vLines;
        const bottomX = vanishX + spreadFactor * width * 1.35;
        const isPitchLane = Math.abs(i) <= 1;
        const alpha = isPitchLane ? 0.15 : 0.075;
        ctx.strokeStyle = isPitchLane
          ? `rgba(183, 243, 74, ${alpha})`
          : `rgba(147, 161, 181, ${alpha})`;
        ctx.lineWidth = isPitchLane ? 1.15 : 0.85;
        ctx.beginPath();
        ctx.moveTo(vanishX, horizonY);
        ctx.lineTo(bottomX, height);
        ctx.stroke();
      }

      // Subtle elliptical stadium boundary ring in perspective
      ctx.strokeStyle = "rgba(183, 243, 74, 0.1)";
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.ellipse(vanishX, horizonY + gridHeight * 0.52, width * 0.44, gridHeight * 0.34, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Fade grid smoothly into top horizon and bottom edge
      const maskGrad = ctx.createLinearGradient(0, horizonY, 0, height);
      maskGrad.addColorStop(0, "rgba(8, 11, 16, 0.92)");
      maskGrad.addColorStop(0.22, "rgba(8, 11, 16, 0)");
      maskGrad.addColorStop(0.85, "rgba(8, 11, 16, 0)");
      maskGrad.addColorStop(1, "rgba(8, 11, 16, 0.78)");
      ctx.fillStyle = maskGrad;
      ctx.fillRect(0, horizonY, width, gridHeight);
      ctx.restore();

      // 4. Subtle ambient depth motes
      for (const m of motes) {
        if (!reducedMotion) {
          m.x = (m.x + m.vx * dt + 1) % 1;
          m.y = (m.y + m.vy * dt + 1) % 1;
        }
        const px = m.x * width;
        const py = m.y * height;
        ctx.beginPath();
        ctx.arc(px, py, m.r, 0, Math.PI * 2);
        ctx.fillStyle =
          m.tint === "lime"
            ? `rgba(183, 243, 74, ${m.alpha})`
            : `rgba(53, 201, 232, ${m.alpha})`;
        ctx.fill();
      }
    };

    const tick = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      const scaledDt = dt * speedMultiplier;
      elapsed += scaledDt;
      drawFrame(elapsed, scaledDt);
      if (!reducedMotion && !document.hidden) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const startOrRenderStatic = () => {
      window.cancelAnimationFrame(rafId);
      if (reducedMotion) {
        drawFrame(0.6, 0);
      } else if (!document.hidden) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      startOrRenderStatic();
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        window.cancelAnimationFrame(rafId);
      } else {
        startOrRenderStatic();
      }
    };

    const onResize = () => {
      resize();
      if (reducedMotion) drawFrame(0.6, 0);
    };

    resize();
    startOrRenderStatic();

    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    motionQuery.addEventListener("change", onMotionChange);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      motionQuery.removeEventListener("change", onMotionChange);
    };
  }, [speedMultiplier]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
