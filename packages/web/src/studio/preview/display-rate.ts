/**
 * The display's refresh rate, measured, and the frame rate the studio's preview and the player
 * draw at, which the Performance setting "Preview frame rate" chooses: 30, 60, the export's, or
 * the display's. The export's rate is the grid for editing whatever the preview draws at.
 *
 * The rate is measured from animation frame gaps, started when the app boots so that it is known
 * by the time a studio opens, and again when the window is found on another display. Until it is
 * known the preview assumes 60; a window that gets no animation frames (hidden, throttled)
 * measures nothing, which is not remembered: it is measured again when the window becomes
 * visible.
 */

import type { PreviewRateChoice } from '../../prefs/performance-prefs.ts';

/**
 * The rates displays commonly run at; a measured rate is snapped to the nearest one. The list
 * starts at 60: a display below that is rare, and a slower preview is the user's choice (30 fps
 * in the setting), not something to find by measuring.
 */
export const DISPLAY_RATES: readonly number[] = [60, 72, 75, 90, 100, 120, 144, 165, 180, 240];
/** The rate assumed until one is measured, and what "match the export" falls back to without an export. */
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

/**
 * The frame rate to draw at for the user's `choice`: a fixed 30 or 60, `displayRate` for
 * "display", and `exportFps` for "export". `exportFps` is null where there is no export (the
 * player), which then takes 60.
 */
export function previewRateOf(
  choice: PreviewRateChoice,
  displayRate: number,
  exportFps: number | null,
): number {
  if (choice === 'display') return displayRate;
  if (choice === 'export') return exportFps ?? FALLBACK_RATE;
  return choice;
}

/** Measures the rate once; does nothing when it is known or being measured. */
export function startDisplayProbe(): Promise<void> {
  if (measured !== null) return Promise.resolve();
  return probeOnce(false);
}

/** Measures again, the window having moved to another display; the rate known stays when nothing is read. */
function remeasureDisplay(): Promise<void> {
  return probeOnce(true);
}

function probeOnce(known: boolean): Promise<void> {
  probing ??= measure(known).finally(() => {
    probing = null;
  });
  return probing;
}

function measure(known: boolean): Promise<void> {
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
      if (rate !== null) measured = rate;
      else if (!known) measureWhenVisible();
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

/** How often the window's display is looked at, ms. */
const WATCH_EVERY_MS = 1000;

/** What tells one display from another to the page: its size, the room left on it, where it sits and its scale. */
function displayPlace(): string {
  const display = screen as Screen & { availLeft?: number; availTop?: number };
  return [
    display.width,
    display.height,
    display.availWidth,
    display.availHeight,
    display.availLeft ?? 0,
    display.availTop ?? 0,
    devicePixelRatio,
  ].join(',');
}

/**
 * Measures the display again when the window is found on another one (a window dragged to a
 * monitor with another refresh rate), once it has rested there for a moment. The page is told
 * nothing when a display's refresh rate changes, and the screen's `change` event does not fire
 * between two displays of the same size, so what the page can see of its screen is looked at
 * every second while the window is visible. Returns the function that stops it.
 */
export function watchDisplayChanges(): () => void {
  let place = displayPlace();
  let settling = false;
  const timer = setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    const now = displayPlace();
    if (now !== place) {
      place = now;
      settling = true;
    } else if (settling) {
      settling = false;
      void remeasureDisplay();
    }
  }, WATCH_EVERY_MS);
  return () => clearInterval(timer);
}
