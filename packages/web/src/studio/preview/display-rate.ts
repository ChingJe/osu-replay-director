/**
 * The frame rate the studio's preview draws at: the display's refresh rate, so that every
 * animation frame shows a new picture. It does not follow the export's frame rate (a video made
 * at 30 fps is still previewed smoothly); the export's rate stays the grid for editing.
 */

/** The rates displays commonly run at; a measured rate is snapped to the nearest one. */
export const DISPLAY_RATES: readonly number[] = [
  24, 30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 240,
];
/** The rate assumed when it cannot be measured (a hidden window gets no animation frames). */
export const FALLBACK_RATE = 60;
/** How many animation frame intervals are measured. */
const SAMPLES = 24;
/** How long the measuring may take, ms. */
const PROBE_LIMIT_MS = 600;

/**
 * The display rate from the gaps between animation frames, ms. A stall only makes a gap longer,
 * so the fast end of the gaps is read (their 20th percentile), not the median.
 */
export function rateFromIntervals(intervals: readonly number[]): number {
  const usable = intervals.filter((gap) => gap > 0 && Number.isFinite(gap)).sort((a, b) => a - b);
  if (usable.length === 0) return FALLBACK_RATE;
  const gap = usable[Math.floor((usable.length - 1) * 0.2)]!;
  const hz = 1000 / gap;
  let best = DISPLAY_RATES[0]!;
  for (const rate of DISPLAY_RATES) if (Math.abs(rate - hz) < Math.abs(best - hz)) best = rate;
  return best;
}

let probe: Promise<number> | null = null;

/** The display's refresh rate, measured once per window (the fallback when no frames come). */
export function displayRate(): Promise<number> {
  probe ??= new Promise<number>((resolve) => {
    const gaps: number[] = [];
    let last: number | null = null;
    const finish = (): void => {
      clearTimeout(limit);
      resolve(rateFromIntervals(gaps));
    };
    const limit = setTimeout(finish, PROBE_LIMIT_MS);
    const step = (time: number): void => {
      if (last !== null) gaps.push(time - last);
      last = time;
      if (gaps.length >= SAMPLES) finish();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  return probe;
}
