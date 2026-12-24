/**
 * Pure 3D motion & navigation helpers for the Krikbuzz Live homepage.
 * Kept framework-agnostic so tilt math and link-preservation rules are
 * directly unit-testable.
 */

export interface CardTilt {
  rotateX: number;
  rotateY: number;
  glareX: number;
  glareY: number;
}

export const NEUTRAL_TILT: CardTilt = {
  rotateX: 0,
  rotateY: 0,
  glareX: 50,
  glareY: 50,
};

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Computes bounded 3D tilt angles (`rotateX`, `rotateY`) and glare coordinates
 * (0–100%) from a pointer position relative to the card bounding box.
 */
export function computeCardTilt(
  clientX: number,
  clientY: number,
  rect: RectLike,
  maxDeg = 8,
): CardTilt {
  if (rect.width <= 0 || rect.height <= 0 || maxDeg <= 0) {
    return NEUTRAL_TILT;
  }

  const rawX = (clientX - rect.left) / rect.width;
  const rawY = (clientY - rect.top) / rect.height;
  const clampedX = Math.max(0, Math.min(1, rawX));
  const clampedY = Math.max(0, Math.min(1, rawY));

  // Center at (0.5, 0.5) -> [-1, 1]
  const normX = (clampedX - 0.5) * 2;
  const normY = (clampedY - 0.5) * 2;

  // Moving pointer right tilts right edge back (positive rotateY);
  // moving pointer down tilts bottom edge back (negative rotateX).
  const rotateY = Number((normX * maxDeg).toFixed(2));
  const rotateX = Number((-normY * maxDeg).toFixed(2));

  return {
    rotateX,
    rotateY,
    glareX: Math.round(clampedX * 100),
    glareY: Math.round(clampedY * 100),
  };
}

export interface ClickEventLike {
  button?: number;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  defaultPrevented?: boolean;
}

/**
 * Returns true when a link click should be left untouched so native browser
 * behaviour works (open in new tab, context click, modifier click, etc.).
 */
export function isModifiedClick(event: ClickEventLike): boolean {
  if (event.defaultPrevented) return true;
  if (typeof event.button === "number" && event.button !== 0) return true;
  return Boolean(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
}

/**
 * Decides whether clicking "Open Live Centre" should play the cinematic 3D
 * zoom transition before calling `router.push("/live")`.
 */
export function shouldPlayCinematicTransition(
  event: ClickEventLike,
  prefersReducedMotion: boolean,
): boolean {
  if (prefersReducedMotion) return false;
  return !isModifiedClick(event);
}
