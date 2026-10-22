/**
 * Draws the frames of an export. The program's time line (`buildProgram`) says what each frame
 * shows (`programFrameAt`); this draws it with the same renderer, widgets and scenes as the
 * player, at the video's size, on a canvas of its own (not the window's), driven by the export's
 * frame clock (`frameTime`, `subframeTimes`) instead of the audio clock.
 *
 * - **Gameplay**: one or two `PlaybackSession`s (two only for crossfades) whose music is a
 *   manual clock (the session's `SessionMusic` with `currentTime` set per subframe and no
 *   sound: the hit sounds are in the offline mix). Frames go forward in time; a session moved
 *   backwards (a crossfade's second shot, a later segment) is brought up to the time silently
 *   (`prepare`).
 * - **Real-time animations** (the cursor trail, short fades) read the frame's video time instead
 *   of `performance.now()` (`RenderFrame.wallTime`), so a frame is the same in every run.
 * - **Motion blur**: the subframes of a frame are drawn to a float render texture and averaged
 *   with equal weights (in the sRGB values as drawn), then copied to the output canvas.
 * - **Transitions** blend two shots (crossfade), cover with black (fade), draw ghosts (4 earlier
 *   instants of a fast-forward, fading), or dim the frame under the time-skip card.
 * - **Scenes and the failure effect** are drawn by `scenes/` over or instead of gameplay.
 */

import type { ExportJob, ProgramTimeline } from '@ord/core';

/** Everything loaded for one export (the beatmap, skin, replay frames, pp, scene data). */
export interface LoadedExport {
  readonly job: ExportJob;
  readonly timeline: ProgramTimeline;
  /** Frames of the video (`frameCount(timeline.durationMs, fps)`). */
  readonly frameCount: number;
}

export interface FrameRenderer {
  /** The canvas frames are drawn on, at the video's size. */
  readonly canvas: HTMLCanvasElement;
  /** Draws frame `index` (with its subframes); frames should be drawn in increasing order. */
  render(index: number): Promise<void>;
  /** Reads the canvas back as `rgba` bytes (for ffmpeg), top row first. */
  readPixels(): Uint8Array;
  dispose(): void;
}

/** Loads the job's replay or Auto, beatmap, skin, pp and scene data, and builds its time line. */
export function loadExport(job: ExportJob): Promise<LoadedExport> {
  void job;
  return Promise.reject(new Error('not implemented'));
}

export function createFrameRenderer(loaded: LoadedExport): Promise<FrameRenderer> {
  void loaded;
  return Promise.reject(new Error('not implemented'));
}
