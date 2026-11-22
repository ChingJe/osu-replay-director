/**
 * The settings that trade memory for speed (part of the prefs, see `prefs.ts`). Both belong to
 * this computer: how much memory it has and what its encoder keeps up with are not the user's
 * on another one. Each is one of a few steps, so that a malformed value falls back to the
 * default rather than to something that cannot work.
 */

/** The studio's memory limit steps, MB: what its decoded video frames and sound windows may hold. */
export const STUDIO_MEMORY_STEPS_MB = [512, 768, 1024, 1536, 2048, 3072, 4096] as const;

/** How many frames may be on their way to ffmpeg at once, in the steps offered. */
export const FFMPEG_FRAMES_IN_FLIGHT_STEPS = [1, 2, 3, 4, 6, 8, 12, 16] as const;

export interface PerformancePrefs {
  /**
   * The memory the studio's preview may keep of decoded video frames and sound windows, MB. When
   * it is full, what is farthest from the playhead is let go of first, so a lower limit means
   * more decoding after a jump back.
   */
  readonly studioMemoryMb: number;
  /**
   * The frames that may be on their way to ffmpeg at once. Each takes a buffer (about 3 MB at
   * 1080p, 12 MB at 4K); more of them hide the time a frame takes to be answered, up to the point
   * where ffmpeg itself is the slowest part.
   */
  readonly ffmpegFramesInFlight: number;
}

export const DEFAULT_PERFORMANCE_PREFS: PerformancePrefs = Object.freeze({
  studioMemoryMb: 1536,
  ffmpegFramesInFlight: 3,
});

/** `value` when it is one of `steps`, else `fallback`. */
function step(steps: readonly number[], value: unknown, fallback: number): number {
  return typeof value === 'number' && steps.includes(value) ? value : fallback;
}

/** The stored form: each field that is missing or not one of the steps takes its default. */
export function parsePerformancePrefs(value: unknown): PerformancePrefs {
  const source =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  return {
    studioMemoryMb: step(
      STUDIO_MEMORY_STEPS_MB,
      source.studioMemoryMb,
      DEFAULT_PERFORMANCE_PREFS.studioMemoryMb,
    ),
    ffmpegFramesInFlight: step(
      FFMPEG_FRAMES_IN_FLIGHT_STEPS,
      source.ffmpegFramesInFlight,
      DEFAULT_PERFORMANCE_PREFS.ffmpegFramesInFlight,
    ),
  };
}
