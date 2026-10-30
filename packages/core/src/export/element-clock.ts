/**
 * The clock of the pictures and videos the user adds to the gameplay (which frame of an
 * animation or a video shows): video ms since the gameplay began, the start of the first
 * gameplay clip. It runs on across cuts, as the video does, rather than jumping with the beatmap
 * time from one kept part of the play to the next.
 *
 * An export reads it from the video time of each frame (`elementTimeAtVideo`). The preview plays
 * the play rather than the video: it reads it from the beatmap time it shows, through the
 * gameplay clip that shows that time (`elementTimeAtBeatmap`), which gives the export's number
 * for every frame of a gameplay clip, so that an animation shows the same frame in both.
 */

import type { ProgramClip, ProgramTimeline } from './program.ts';

type GameplayClip = Extract<ProgramClip, { kind: 'gameplay' }>;

/** Where the clock starts, video ms: the first gameplay clip's start (0 without one). */
function origin(timeline: ProgramTimeline): number {
  return timeline.clips.find((clip) => clip.kind === 'gameplay')?.start ?? 0;
}

/** The element clock at video time `videoMs` of `timeline`, ms. */
export function elementTimeAtVideo(timeline: ProgramTimeline, videoMs: number): number {
  return videoMs - origin(timeline);
}

/**
 * The element clock where `timeline` shows beatmap time `time`, ms: through the last gameplay
 * clip that starts at or before it (the first for a time before them all), so that a time between
 * two kept parts, which the video does not show, follows on from the part before it. Null when
 * the time line has no gameplay clip.
 */
export function elementTimeAtBeatmap(timeline: ProgramTimeline, time: number): number | null {
  let clip: GameplayClip | null = null;
  for (const candidate of timeline.clips) {
    if (candidate.kind !== 'gameplay') continue;
    if (clip === null || candidate.from <= time) clip = candidate;
  }
  if (clip === null) return null;
  const rate = timeline.play.clockRate > 0 ? timeline.play.clockRate : 1;
  return elementTimeAtVideo(timeline, clip.start + (time - clip.from) / rate);
}
