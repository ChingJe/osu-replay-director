/**
 * The display's refresh rate, measured, and the frame rate the studio's preview draws at, which
 * is that rate up to `PREVIEW_MAX_RATE`. The preview does not follow the export's frame rate (a
 * video made at 30 fps is still previewed smoothly); the export's rate stays the grid for editing.
 *
 * The rate is measured from animation frame gaps, started when the app boots so that it is known
 * by the time a studio opens. Until it is known the preview assumes 60; a window that gets no
 * animation frames (hidden, throttled) measures nothing, which is not remembered: it is measured
 * again when the window becomes visible.
 */

/** The rates displays commonly run at; a measured rate is snapped to the nearest one. Never below 60: a slower preview is choppy. */
export const DISPLAY_RATES: readonly number[] = [60, 72, 75, 90, 100, 120, 144, 165, 180, 240];
/**
 * The most the preview draws per second, whatever the display runs at. A 144 or 240 Hz display
 * would multiply the work of every preview frame by 2.4 to 4 for a smoothness most projects do
 * not need, so the preview stays at 60 until a setting lets the user ask for more.
 */
export const PREVIEW_MAX_RATE = 60;
/** The rate assumed until one is measured. */
const FALLBACK_RATE = 60;
/** How many animation frame gaps are measured. */
const SAMPLES = 24;
/** How few gaps still make a reading; fewer are a window that was throttled. */
const MIN_SAMPLES = 8;
/** How long one measuring may take, ms. */
const PROBE_LIMIT_MS = 600;

/**
 * The display rate from the gaps between animation frames, ms; null when there are too few to
 * tell. A stall only makes a gap longer, so the fast end of the gaps is read (their 20th
 * percentile), not the median.
 */
export function rateFromIntervals(intervals: readonly number[]): number | null {
  const usable = intervals.filter((gap) => gap > 0 && Number.isFinite(gap)).sort((a, b) => a - b);
  if (usable.length < MIN_SAMPLES) return null;
  const gap = usable[Math.floor((usable.length - 1) * 0.2)]!;
  const hz = 1000 / gap;
  let best = DISPLAY_RATES[0]!;
  for (const rate of DISPLAY_RATES) if (Math.abs(rate - hz) < Math.abs(best - hz)) best = rate;
  return best;
}

let measured: number | null = null;
let probing: Promise<void> | null = null;
let waitingForVisible = false;

/** The rate the end-to-end tests pinned, in builds made for them; null otherwise. */
function pinned(): number | null {
  return __ORD_TEST_HOOKS__ ? (window.__ordTestPreviewRate ?? null) : null;
}

/** The display's refresh rate as far as it is known: the measured one, 60 until there is one. */
export function currentDisplayRate(): number {
  return pinned() ?? measured ?? FALLBACK_RATE;
}

/** The frame rate the preview draws at: the display's rate, at most `PREVIEW_MAX_RATE`. */
export function previewRateOf(displayRate: number): number {
  return Math.min(displayRate, PREVIEW_MAX_RATE);
}

/** Measures the rate once; does nothing when it is known or being measured. */
export function startDisplayProbe(): Promise<void> {
  if (measured !== null) return Promise.resolve();
  probing ??= measure().finally(() => {
    probing = null;
  });
  return probing;
}

function measure(): Promise<void> {
  return new Promise<void>((resolve) => {
    const gaps: number[] = [];
    let last: number | null = null;
    let frame = 0;
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      clearTimeout(limit);
      cancelAnimationFrame(frame);
      const rate = rateFromIntervals(gaps);
      if (rate === null) measureWhenVisible();
      else measured = rate;
      resolve();
    };
    const limit = setTimeout(finish, PROBE_LIMIT_MS);
    const step = (time: number): void => {
      if (last !== null) gaps.push(time - last);
      last = time;
      if (gaps.length >= SAMPLES) finish();
      else frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  });
}

/** A measuring that got no frames is made again when the window shows. */
function measureWhenVisible(): void {
  if (waitingForVisible) return;
  waitingForVisible = true;
  const again = (): void => {
    if (document.visibilityState !== 'visible') return;
    document.removeEventListener('visibilitychange', again);
    waitingForVisible = false;
    void startDisplayProbe();
  };
  document.addEventListener('visibilitychange', again);
}
