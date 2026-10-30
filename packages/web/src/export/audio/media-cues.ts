/**
 * The sound of the video elements set to "Mix in", in the mix plan: where in the video each
 * plays and from which time of its file (`MediaCue`). Pure.
 *
 * A video element's sound follows its picture's clock. In the gameplay that is the video time
 * since the first gameplay clip began: it runs on across cuts, so its sound is one stretch over
 * every part of the gameplay where the element shows, rather than one per clip. In another scene
 * it is the time in the scene's clip (`sceneClipTime`), which starts again with the scene: its
 * sound starts again there too, as its picture does.
 *
 * - It sounds in the gameplay clips it shows in (within the element's spans, when it has some)
 *   and, for an element without spans there, through the transitions between them: a cut or a
 *   crossfade lets it play on unchanged (the same video is on both sides), a fade takes it out
 *   over the first half and in over the second, as it does the music.
 * - It sounds in the scenes it shows in (the intro cards, the results, the failure card after
 *   the failure effect), within its spans in the scene's clip when it has some.
 * - A fast-forward and a time skip card silence it, as they do the hit sounds; so does the
 *   failure effect, where it is not drawn.
 * - Wherever it starts or stops, it fades over 40 ms (`CUT_FADE_MS`) inside the part where it
 *   sounds, so that it does not click.
 * - Looping, its time wraps by the video's duration (the picture's loop); not looping, it plays
 *   once and is silent after its end.
 */

import type { ProgramClip, ProgramTimeline, SceneKind } from '@ord/core';
import type { ShowWindows } from '../../render/hud/gameplay-spans.ts';
import { minCurve, rampDown, rampUp } from './gain-curve.ts';
import type { GainCurve } from './mix-plan.ts';

/** Fade at a start or stop of a video's sound, ms (the mix plan's cut fade). */
const MEDIA_FADE_MS = 40;

/** A video element whose sound is mixed in. */
export interface MixMedia {
  /** Key of its decoded sound in `MixAssets.samples` (the file's URL). */
  readonly sample: string;
  /** Linear gain (the element's volume). */
  readonly gain: number;
  readonly loop: boolean;
  /** The video's duration, ms: where a looping video's time wraps. */
  readonly durationMs: number;
  /**
   * When the element shows in the gameplay clip of segment `segment` (beatmap time, see
   * `gameplaySpans`); null when it shows throughout every gameplay clip, none when it does not
   * show in the gameplay.
   */
  windows(segment: number): ShowWindows | null;
  /**
   * When the element shows in scene `scene`, in the time of the scene's clip (see `sceneSpans`);
   * null when it shows throughout, none when it does not show in that scene.
   */
  sceneWindows(scene: SceneKind): ShowWindows | null;
  /** The time in the clip of scene `scene` where the scene starts (`sceneClip`). */
  sceneStart(scene: SceneKind): number;
}

/** A stretch of a video's sound in the video. */
export interface MediaCue {
  /** Where it starts and how long it plays, video ms. */
  readonly at: number;
  readonly duration: number;
  /** Key of the decoded sound. */
  readonly sample: string;
  /** The element's time at `at`, ms (where in the file it plays from, before wrapping). */
  readonly from: number;
  /** Where the element's time wraps, ms; absent when it does not loop. */
  readonly period?: number;
  readonly gain: number;
  /** Gain over time (fades), video ms. */
  readonly envelope: GainCurve;
}

/** A part of the video where a video's sound plays, the element's time at its start, and its gain there. */
interface Part {
  start: number;
  end: number;
  from: number;
  curve: GainCurve;
}

type GameplayClip = Extract<ProgramClip, { kind: 'gameplay' }>;

/**
 * The parts of `clip` (video ms) where an element showing in `windows` (beatmap time) shows, its
 * time running on from `origin` (the video time where the gameplay began).
 */
function shownParts(
  clip: GameplayClip,
  windows: ShowWindows | null,
  rate: number,
  origin: number,
): Part[] {
  const end = clip.start + clip.duration;
  if (windows === null) return [{ start: clip.start, end, from: clip.start - origin, curve: [] }];
  const toVideo = (time: number): number => clip.start + (time - clip.from) / rate;
  const parts: Part[] = [];
  for (const [from, to] of windows) {
    const start = Math.max(clip.start, toVideo(from));
    const stop = Math.min(end, toVideo(to));
    if (stop > start) parts.push({ start, end: stop, from: start - origin, curve: [] });
  }
  return parts;
}

/**
 * The parts of scene clip `clip` where an element showing in `windows` (the scene clip's time,
 * which is `offset` at the scene's start) shows, its time that of the scene's clip.
 */
function sceneParts(
  clip: Extract<ProgramClip, { kind: 'scene' }>,
  windows: ShowWindows | null,
  offset: number,
): Part[] {
  const end = clip.start + clip.duration;
  const shown = windows ?? [[Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY]];
  const parts: Part[] = [];
  for (const [from, to] of shown) {
    const start = Math.max(clip.start, clip.start + from - offset);
    const stop = Math.min(end, clip.start + to - offset);
    if (stop > start)
      parts.push({ start, end: stop, from: offset + start - clip.start, curve: [] });
  }
  return parts;
}

/**
 * The part of a transition between two gameplay clips the sound plays through; null for none.
 * The element's time runs on from `origin`.
 */
function transitionPart(
  clip: Extract<ProgramClip, { kind: 'transition' }>,
  origin: number,
): Part | null {
  const end = clip.start + clip.duration;
  if (!(clip.duration > 0)) return null;
  const from = clip.start - origin;
  switch (clip.transition) {
    case 'crossfade':
    case 'cut':
      return { start: clip.start, end, from, curve: [] };
    case 'fade': {
      // Out over the first half, in over the second.
      const middle = clip.start + clip.duration / 2;
      const curve = [
        { at: clip.start, gain: 1 },
        { at: middle, gain: 0 },
        { at: end, gain: 1 },
      ];
      return { start: clip.start, end, from, curve };
    }
    case 'fastForward':
    case 'card':
      return null;
  }
}

/** The cues of `media`'s sound in `timeline` (see the module's notes). */
export function planMedia(media: Readonly<MixMedia>, timeline: ProgramTimeline): MediaCue[] {
  const { clips } = timeline;
  // The gameplay's clock starts with its first clip (0 without one).
  const origin = clips.find((clip) => clip.kind === 'gameplay')?.start ?? 0;
  const rate = timeline.play.clockRate > 0 ? timeline.play.clockRate : 1;
  const parts: Part[] = [];
  clips.forEach((clip, index) => {
    if (clip.kind === 'gameplay') {
      parts.push(...shownParts(clip, media.windows(clip.segment), rate, origin));
    } else if (clip.kind === 'scene') {
      const windows = media.sceneWindows(clip.scene);
      parts.push(...sceneParts(clip, windows, media.sceneStart(clip.scene)));
    } else if (clip.kind === 'transition') {
      const before = clips[index - 1];
      const after = clips[index + 1];
      const between = before?.kind === 'gameplay' && after?.kind === 'gameplay';
      const spanned =
        between &&
        (media.windows(before.segment) !== null || media.windows(after.segment) !== null);
      const part = between && !spanned ? transitionPart(clip, origin) : null;
      if (part !== null) parts.push(part);
    }
  });
  // Parts that touch, the element's time running on from one to the next, play as one stretch.
  parts.sort((a, b) => a.start - b.start);
  const joined: Part[] = [];
  for (const part of parts) {
    const last = joined.at(-1);
    const touches = last !== undefined && part.start <= last.end + 1e-6;
    if (touches && Math.abs(last.from + (part.start - last.start) - part.from) < 1e-6) {
      last.end = Math.max(last.end, part.end);
      last.curve = joinCurves(last.curve, part.curve);
    } else {
      joined.push({ ...part });
    }
  }
  const cues: MediaCue[] = [];
  for (const part of joined) {
    const { from } = part;
    // Not looping, nothing sounds past the video's end.
    const end = media.loop ? part.end : Math.min(part.end, part.start - from + media.durationMs);
    if (!(end > part.start)) continue;
    const fade = Math.min(MEDIA_FADE_MS, (end - part.start) / 2);
    const edges = minCurve(rampUp(part.start, part.start + fade), rampDown(end - fade, end));
    cues.push({
      at: part.start,
      duration: end - part.start,
      sample: media.sample,
      from,
      ...(media.loop && media.durationMs > 0 ? { period: media.durationMs } : {}),
      gain: media.gain,
      envelope: minCurve(edges, part.curve),
    });
  }
  return cues;
}

/**
 * Two curves of parts that follow each other, as one. Every part's curve is at 1 at its own
 * edges (none, or a fade's dip), so their points together are the joined curve.
 */
function joinCurves(a: GainCurve, b: GainCurve): GainCurve {
  return [...a, ...b].sort((x, y) => x.at - y.at);
}
