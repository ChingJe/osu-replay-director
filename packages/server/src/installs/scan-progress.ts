/** Progress reports of a scan of a local osu! installation, and their throttling. */

/** The steps of a scan; `done` and `total` count the step's own units. */
export type ScanPhase =
  'detect' | 'osuDb' | 'songs' | 'skins' | 'replays' | 'lazerCopy' | 'lazerRead';

export interface ScanProgress {
  phase: ScanPhase;
  done: number;
  total: number;
}

export type ProgressListener = (progress: ScanProgress) => void;

/** At most one report per this many milliseconds, so the renderer is not flooded. */
export const PROGRESS_INTERVAL_MS = 100;

/**
 * Wraps `listener` so that it hears at most one report per `intervalMs`.
 * Reports in between are dropped, except that the first report of a new
 * phase and the last one of a phase (`done === total`) always go through, so
 * the listener never misses where a step starts or that it finished.
 */
export function throttleProgress(
  listener: ProgressListener,
  intervalMs = PROGRESS_INTERVAL_MS,
  now: () => number = () => performance.now(),
): ProgressListener {
  let lastPhase: ScanPhase | null = null;
  let lastTime = Number.NEGATIVE_INFINITY;
  return (progress) => {
    const time = now();
    const boundary = progress.phase !== lastPhase || progress.done >= progress.total;
    if (!boundary && time - lastTime < intervalMs) return;
    lastPhase = progress.phase;
    lastTime = time;
    listener(progress);
  };
}
