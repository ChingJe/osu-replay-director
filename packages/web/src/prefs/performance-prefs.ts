/**
 * The settings that trade memory and work for speed (part of the prefs, see `prefs.ts`). All of
 * them belong to this computer: how much memory it has, what its encoder keeps up with and how
 * fast it draws are not the user's on another one. Each is one of a few steps, so that a
 * malformed value falls back to the default rather than to something that cannot work.
 */

/** The studio's memory limit steps, MB: what its decoded video frames and sound windows may hold. */
export const STUDIO_MEMORY_STEPS_MB = [512, 768, 1024, 1536, 2048, 3072, 4096] as const;

/** The library pictures' memory steps, MB: the decoded thumbnails and covers kept for scrolling back. */
export const LIBRARY_PICTURE_STEPS_MB = [32, 64, 128, 256, 512] as const;

/** How many frames may be on their way to ffmpeg at once, in the steps offered. */
export const FFMPEG_FRAMES_IN_FLIGHT_STEPS = [1, 2, 3, 4, 6, 8, 12, 16] as const;

/** ffmpeg's encoder threads, in the steps offered: 0 lets ffmpeg decide (one per core or more). */
export const FFMPEG_THREADS_STEPS = [0, 1, 2, 4, 6, 8, 12, 16] as const;

/**
 * What the preview and the player draw at: a fixed rate, the export's (in the studio; the player
 * has no export and takes 60) or the display's.
 */
export const PREVIEW_RATE_CHOICES = [30, 60, 'export', 'display'] as const;
export type PreviewRateChoice = (typeof PREVIEW_RATE_CHOICES)[number];

export interface PerformancePrefs {
  /**
   * The memory the studio's preview may keep of decoded video frames and sound windows, MB. When
   * it is full, what is farthest from the playhead is let go of first, so a lower limit means
   * more decoding after a jump back.
   */
  readonly studioMemoryMb: number;
  /**
   * The memory the library's decoded pictures (the list's thumbnails and the Top plays covers)
   * may hold, MB. A picture costs width × height × 4 bytes: at scale 1 a row thumbnail 37 KB, a
   * grid card 230 KB, a banner about 0.2 MB (four times as much at scale 2). When it is full the least recently used go first, so a lower
   * limit means a picture decodes again (about 20-45 ms) when the list scrolls back to it.
   */
  readonly libraryPictureCacheMb: number;
  /**
   * The frames that may be on their way to ffmpeg at once. Each takes a buffer (about 3 MB at
   * 1080p, 12 MB at 4K). More hide the time ffmpeg takes to answer a frame, which matters only
   * while the pipeline and not the encoder is the slowest part: measured with x264 at 1080p60,
   * 1 to 16 gave the same speed within the noise of the runs, so the default stays at 3.
   */
  readonly ffmpegFramesInFlight: number;
  /**
   * The threads ffmpeg's encoder may use, or 0 to let ffmpeg choose. Most of ffmpeg's own memory
   * comes from its automatic thread count: measured with x264 (medium) at 1080p60 on 20 threads,
   * automatic took 1.2 GB and 24 s for 40 s of video, 8 threads 0.63 GB and 26 s, 4 threads 0.53
   * GB and 34 s, 2 threads 0.48 GB and 52 s. So fewer threads trade speed for memory.
   */
  readonly ffmpegThreads: number;
  /**
   * The frame rate of the studio's preview and of the player. It changes only how often the
   * picture is drawn: the export always draws every frame of its own rate. A higher rate is
   * smoother and costs proportionally more drawing work.
   */
  readonly previewRate: PreviewRateChoice;
}

export const DEFAULT_PERFORMANCE_PREFS: PerformancePrefs = Object.freeze({
  studioMemoryMb: 1536,
  libraryPictureCacheMb: 128,
  ffmpegFramesInFlight: 3,
  ffmpegThreads: 0,
  previewRate: 60,
});

/** `value` when it is one of `steps`, else `fallback`. */
function step(steps: readonly number[], value: unknown, fallback: number): number {
  return typeof value === 'number' && steps.includes(value) ? value : fallback;
}

/** `value` when it is one of the preview rate choices, else `fallback`. */
function rateChoice(value: unknown, fallback: PreviewRateChoice): PreviewRateChoice {
  return PREVIEW_RATE_CHOICES.find((choice) => choice === value) ?? fallback;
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
    libraryPictureCacheMb: step(
      LIBRARY_PICTURE_STEPS_MB,
      source.libraryPictureCacheMb,
      DEFAULT_PERFORMANCE_PREFS.libraryPictureCacheMb,
    ),
    ffmpegFramesInFlight: step(
      FFMPEG_FRAMES_IN_FLIGHT_STEPS,
      source.ffmpegFramesInFlight,
      DEFAULT_PERFORMANCE_PREFS.ffmpegFramesInFlight,
    ),
    ffmpegThreads: step(
      FFMPEG_THREADS_STEPS,
      source.ffmpegThreads,
      DEFAULT_PERFORMANCE_PREFS.ffmpegThreads,
    ),
    previewRate: rateChoice(source.previewRate, DEFAULT_PERFORMANCE_PREFS.previewRate),
  };
}
