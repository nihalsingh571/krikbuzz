import { describe, expect, it } from "vitest";
import {
  computeCardTilt,
  isModifiedClick,
  NEUTRAL_TILT,
  shouldPlayCinematicTransition,
} from "@/lib/home/motion";

describe("3D homepage motion helpers", () => {
  const rect = { left: 100, top: 200, width: 400, height: 200 };

  it("returns neutral tilt at the center of the card", () => {
    const tilt = computeCardTilt(300, 300, rect, 8);
    expect(Math.abs(tilt.rotateX)).toBe(0);
    expect(Math.abs(tilt.rotateY)).toBe(0);
    expect(tilt.glareX).toBe(50);
    expect(tilt.glareY).toBe(50);
  });

  it("tilts proportionally at corners and clamps out-of-bounds coordinates", () => {
    const topRight = computeCardTilt(900, 50, rect, 8);
    expect(topRight.rotateY).toBe(8);
    expect(topRight.rotateX).toBe(8);
    expect(topRight.glareX).toBe(100);
    expect(topRight.glareY).toBe(0);

    const bottomLeft = computeCardTilt(-50, 900, rect, 8);
    expect(bottomLeft.rotateY).toBe(-8);
    expect(bottomLeft.rotateX).toBe(-8);
    expect(bottomLeft.glareX).toBe(0);
    expect(bottomLeft.glareY).toBe(100);
  });

  it("handles degenerate zero-dimension rects safely", () => {
    expect(computeCardTilt(10, 10, { left: 0, top: 0, width: 0, height: 100 })).toEqual(
      NEUTRAL_TILT,
    );
  });

  it("preserves native browser link behaviour for modified and non-left clicks", () => {
    expect(isModifiedClick({ button: 0 })).toBe(false);
    expect(isModifiedClick({ button: 1 })).toBe(true); // middle-click new tab
    expect(isModifiedClick({ button: 0, ctrlKey: true })).toBe(true);
    expect(isModifiedClick({ button: 0, metaKey: true })).toBe(true);
    expect(isModifiedClick({ button: 0, shiftKey: true })).toBe(true);
    expect(isModifiedClick({ button: 0, altKey: true })).toBe(true);
    expect(isModifiedClick({ button: 0, defaultPrevented: true })).toBe(true);
  });

  it("disables cinematic zoom transition when prefers-reduced-motion is active", () => {
    expect(shouldPlayCinematicTransition({ button: 0 }, false)).toBe(true);
    expect(shouldPlayCinematicTransition({ button: 0 }, true)).toBe(false);
    expect(shouldPlayCinematicTransition({ button: 0, metaKey: true }, false)).toBe(false);
  });
});
