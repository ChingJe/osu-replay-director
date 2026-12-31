/**
 * Which clips each video track shows in a frame. The frame's own time alone decides it (a
 * subframe's does not, so that no frame's subframes straddle a cut), and it changes only at the
 * clips' starts and ends and at the transition windows' starts, ends and middles (`boundaries`),
 * so a run of frames between two of them shows the same clips and the choice can be made once.
 */

import { clipEnd } from '../clips.ts';
import type { VideoClip, VideoTrack } from '../edit-timeline.ts';
import type { PlanInput } from '../frame-plan.ts';
import { readsReplay } from '../replay.ts';
import { trackTransitions } from '../transition-windows.ts';
import type { TransitionWindow } from '../transition-windows.ts';
import { shownTracks } from './held-failures.ts';
import { clipAt } from './presence.ts';
import { fraction } from './window-math.ts';

/** What a track draws in a frame; each is the way the layers of the track are made. */
export type TrackPick =
  /** One clip, as it is. */
  | { kind: 'clip'; index: number; pass: 1 | 2; clip: VideoClip }
  /** A transition on one clip's start or end: the clip, mixed or dipped by the window. */
  | { kind: 'edge'; index: number; pass: 1 | 2; clip: VideoClip; window: TransitionWindow }
  /**
   * A transition on a join: a dissolve mixes `from` and `to`; a dip shows `shown` (the one the
   * frame's time is nearer to) under the black.
   */
  | {
      kind: 'join';
      index: number;
      pass: 1 | 2;
      window: TransitionWindow;
      from: VideoClip;
      to: VideoClip;
      shown: VideoClip;
    };

/** The picks of a frame by track (`null`: the track draws nothing). */
export type FrameSelection = readonly (TrackPick | null)[];

/** The window of `windows` playing at `frameTime`, if any. */
function playingAt(windows: readonly TransitionWindow[], frameTime: number) {
  return windows.find((w) => w.plays && frameTime >= w.start && frameTime < w.end) ?? null;
}

/** The clips a pick draws, in the order its layers are made (a dissolve: `from`, then `to`). */
export function clipsOf(pick: TrackPick): VideoClip[] {
  if (pick.kind !== 'join') return [pick.clip];
  return pick.window.transition.kind === 'crossDissolve' ? [pick.from, pick.to] : [pick.shown];
}

/** Whether the layer of `clip` is made after the plays', whose times it takes. */
function waitsForPlays(clip: Readonly<VideoClip>): boolean {
  return clip.kind === 'element' || (clip.kind === 'scene' && readsReplay(clip));
}

/**
 * What `track` shows at `frameTime`: its clip, or what its transition at the frame makes of its
 * clips. `windows` gives the track's transition windows (`trackTransitions`).
 */
function pickOf(
  input: Readonly<PlanInput>,
  index: number,
  track: Readonly<VideoTrack>,
  windows: () => readonly TransitionWindow[],
  frameTime: number,
): TrackPick | null {
  if (track.disabled) return null;
  const window = track.transitions.length === 0 ? null : playingAt(windows(), frameTime);
  if (window === null) {
    const clip = clipAt(track, input.timeline.clockRate, frameTime);
    if (clip === null) return null;
    return { kind: 'clip', index, pass: waitsForPlays(clip) ? 2 : 1, clip };
  }
  const { transition, left, right } = window;
  const pass = [left, right].some((clip) => clip !== null && waitsForPlays(clip)) ? 2 : 1;
  if (transition.at.edge !== 'join') {
    return { kind: 'edge', index, pass, clip: (left ?? right)!, window };
  }
  const from = left!;
  const to = right!;
  // By the frame's time, not the subframe's: no frame shows both clips at full strength.
  const shown = fraction(frameTime - window.start, window.end - window.start) < 0.5 ? from : to;
  return { kind: 'join', index, pass, window, from, to, shown };
}

/**
 * The picks of the frame at `frameTime`, one for each video track. `windowsOf` gives the
 * transition windows of the track at an index.
 */
export function selectFrame(
  input: Readonly<PlanInput>,
  windowsOf: (index: number) => readonly TransitionWindow[],
  frameTime: number,
): FrameSelection {
  return shownTracks(input.timeline).map((track, index) =>
    pickOf(input, index, track, () => windowsOf(index), frameTime),
  );
}

/** The transition windows of every track, worked out on the first ask for a track and kept. */
export function windowsCache(
  input: Readonly<PlanInput>,
): (index: number) => readonly TransitionWindow[] {
  const { timeline, frameMs } = input;
  const tracks = shownTracks(timeline);
  const kept = new Map<number, readonly TransitionWindow[]>();
  return (index) => {
    let windows = kept.get(index);
    if (windows === undefined) {
      windows = trackTransitions(tracks[index]!, timeline.clockRate, frameMs, timeline);
      kept.set(index, windows);
    }
    return windows;
  };
}

/**
 * The times at which `selectFrame` can give another result than just before: every clip's start
 * and end, and every transition window's start, end and middle (a dip over a join shows the other
 * clip from its middle on). Ascending, without repeats. Disabled clips and tracks that cannot
 * change anything are included too: more boundaries only make the runs between them shorter.
 */
export function boundaries(
  input: Readonly<PlanInput>,
  windowsOf: (index: number) => readonly TransitionWindow[],
): number[] {
  const { timeline } = input;
  const times = new Set<number>();
  shownTracks(timeline).forEach((track, index) => {
    for (const clip of track.clips) {
      times.add(clip.start);
      times.add(clipEnd(clip, timeline.clockRate));
    }
    if (track.transitions.length === 0) return;
    for (const window of windowsOf(index)) {
      times.add(window.start);
      times.add(window.end);
      times.add(window.start + (window.end - window.start) / 2);
    }
  });
  return [...times].filter(Number.isFinite).sort((a, b) => a - b);
}
