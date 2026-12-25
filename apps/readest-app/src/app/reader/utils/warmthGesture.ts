/**
 * Pure helpers for the right-edge swipe-to-adjust-warmth gesture and the
 * multiply-blend color-temperature overlay.
 *
 * Mirrors `brightnessGesture.ts` on the opposite edge (right 10% of the
 * viewport). Warmth is stored in [0, 100], where 0 is neutral (no overlay) and
 * 100 is warm amber (~2700K) using `mix-blend-mode: multiply` so OLED pure
 * blacks remain off and dark text stays crisp.
 */

export const WARMTH_GESTURE_EDGE_RATIO = 0.1;
export const WARMTH_GESTURE_ACTIVATION_PX = 18;

const clampWarmth = (v: number): number => {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, v));
};

/**
 * True when `clientX` falls within the right edge strip of the view.
 */
export const isInRightEdge = (
  clientX: number,
  viewWidth: number,
  edgeRatio = WARMTH_GESTURE_EDGE_RATIO,
  edgeInset = 0,
): boolean => viewWidth > 0 && clientX >= viewWidth * (1 - edgeRatio) - edgeInset;

/** True when movement is vertical-dominant and past the activation threshold. */
export const shouldActivate = (
  deltaX: number,
  deltaY: number,
  threshold = WARMTH_GESTURE_ACTIVATION_PX,
): boolean => Math.abs(deltaY) >= threshold && Math.abs(deltaY) > Math.abs(deltaX);

/**
 * New warmth value (0-100) after dragging `deltaY` px from `startValue`.
 *
 * Up (negative `deltaY`) increases warmth; a full view-height drag spans the
 * entire 0-100 range linearly.
 */
export const computeWarmth = (
  startValue: number,
  deltaY: number,
  viewHeight: number,
): number => {
  const start = clampWarmth(startValue);
  if (viewHeight <= 0) return start;
  return clampWarmth(start - (deltaY / viewHeight) * 100);
};

/**
 * Multiply-blend RGB tint for a warmth level in [0, 100].
 *
 * Returns `null` when warmth is 0 so callers can skip rendering the overlay
 * entirely. At 100%, produces `rgb(255, 190, 115)` (~2700K warm amber).
 */
export const warmthToMultiplyColor = (warmth: number): string | null => {
  const clamped = clampWarmth(warmth);
  if (clamped <= 0) return null;
  const t = clamped / 100;
  const g = Math.round(255 - 65 * t);
  const b = Math.round(255 - 140 * t);
  return `rgb(255, ${g}, ${b})`;
};
