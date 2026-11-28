// Pure logic for the auto-hiding tab bar. No UI, so it can run on the UI thread (worklets) and in plain tests.
// `translate` is how far the bar has slid down: 0 is fully shown, `max` is fully hidden.

export type HideState = {
  translate: number;
  lastY: number;
  direction: -1 | 0 | 1; // 1 = content moving up under the finger (scrolling down the page)
  run: number; // distance travelled in the current direction
};

export type HideStep = { state: HideState; forceShow: boolean };

// Movement under this many points in one direction is ignored.
export const HIDE_THRESHOLD = 9;
// Within this share of the travel around the middle, the release direction decides instead of the nearest end.
export const MIDDLE_BAND = 0.1;

export const initialHideState: HideState = { translate: 0, lastY: 0, direction: 0, run: 0 };

export function clamp(value: number, min: number, max: number): number {
  'worklet';
  return Math.min(Math.max(value, min), max);
}

export function stepHide(
  state: HideState,
  offsetY: number,
  contentHeight: number,
  viewHeight: number,
  max: number,
  threshold?: number,
): HideStep {
  'worklet';
  const limit = threshold ?? HIDE_THRESHOLD;
  const maxY = contentHeight - viewHeight;
  // Content that fits on screen never scrolls, so the bar stays put.
  if (maxY <= 0) return { state: { translate: 0, lastY: 0, direction: 0, run: 0 }, forceShow: state.translate !== 0 };
  // Rubber-band overscroll is clamped away, so a bounce has no movement.
  const y = clamp(offsetY, 0, maxY);
  if (y <= 0 || y >= maxY) {
    return { state: { translate: 0, lastY: y, direction: 0, run: 0 }, forceShow: state.translate !== 0 };
  }
  const delta = y - state.lastY;
  if (delta === 0) return { state: { ...state, lastY: y }, forceShow: false };
  const direction: 1 | -1 = delta > 0 ? 1 : -1;
  const sameRun = direction === state.direction;
  const run = (sameRun ? state.run : 0) + Math.abs(delta);
  // The first `threshold` points of a run do nothing; after that the bar follows the finger one to one.
  const counted = run <= limit ? 0 : Math.min(Math.abs(delta), run - limit);
  const translate = clamp(state.translate + direction * counted, 0, max);
  return { state: { translate, lastY: y, direction, run }, forceShow: false };
}

// True when everything fits on screen, so there is nothing to scroll and the bar must be shown.
export function fitsOnScreen(contentHeight: number, viewHeight: number): boolean {
  'worklet';
  return viewHeight > 0 && contentHeight <= viewHeight;
}

// Where the bar should come to rest when the finger lifts or the scroll stops.
export function settleTarget(translate: number, max: number, direction: -1 | 0 | 1): number {
  'worklet';
  if (translate <= 0) return 0;
  if (translate >= max) return max;
  const middle = max / 2;
  if (Math.abs(translate - middle) <= max * MIDDLE_BAND && direction !== 0) return direction > 0 ? max : 0;
  return translate > middle ? max : 0;
}
