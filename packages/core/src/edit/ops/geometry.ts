/**
 * Where a clip's two ends and its content may go, kind by kind: trimming an edge (the content's
 * in-point and the keyframes follow, so the picture does not jump), slipping the content under a
 * clip that stays, and the lengths and source bounds each kind keeps.
 */

import { clipEnd, fitFades, MEDIA_ELEMENT_TYPES, TIME_EPSILON } from '../clips.ts';
import type { ClipTransform } from '../edit-timeline.ts';
import { FAIL_CLIP_LIMITS, MAX_SOURCE_MS, MIN_CLIP_MS, SCENE_CLIP_LIMITS } from '../limits.ts';
import { MIN_SEGMENT_MS } from '../play-facts.ts';
import { endOf, placeOf, quoted, refuse, trackLabel } from './draft.ts';
import type { AnyClip, Draft } from './draft.ts';

/** How a clip is touched by an edit: its own, or as the partner of one that is. */
export type Role = 'own' | 'partner';

/** Refuses with a message about `clip`; a partner's names the clip's track and says how to go on. */
export function refuseClip(draft: Draft, clip: Readonly<AnyClip>, role: Role, text: string): never {
  if (role === 'own') refuse(`${quoted(draft, clip)} ${text}`);
  const place = placeOf(draft, clip.id);
  refuse(
    `${quoted(draft, clip)} (linked, on ${trackLabel(draft.tl, place.track)}) ${text}. Unlink it or make room first.`,
  );
}

/** Source ms a clip plays per video ms: the play's rate for the play and the song at its speed, else 1. */
export function sourceRate(clip: Readonly<AnyClip>, clockRate: number): number {
  switch (clip.kind) {
    case 'playfield':
      return clockRate;
    case 'gameplayAudio':
      return clip.part === 'play' ? clockRate : 1;
    case 'song':
      return clip.speed === 'play' ? clockRate : 1;
    case 'element':
      return clip.replay === null ? 1 : clockRate;
    default:
      return 1;
  }
}

/** The shortest and longest a clip may be, video ms. */
export function lengthLimits(
  clip: Readonly<AnyClip>,
  clockRate: number,
): { min: number; max: number } {
  switch (clip.kind) {
    case 'playfield':
      return { min: MIN_SEGMENT_MS / clockRate, max: Number.POSITIVE_INFINITY };
    case 'gameplayAudio':
      return clip.part === 'play'
        ? { min: MIN_SEGMENT_MS / clockRate, max: Number.POSITIVE_INFINITY }
        : { min: FAIL_CLIP_LIMITS.min, max: FAIL_CLIP_LIMITS.max };
    case 'scene':
      return { min: SCENE_CLIP_LIMITS.min, max: SCENE_CLIP_LIMITS.max };
    case 'fail':
      return { min: FAIL_CLIP_LIMITS.min, max: FAIL_CLIP_LIMITS.max };
    default:
      return { min: MIN_CLIP_MS, max: Number.POSITIVE_INFINITY };
  }
}

/** `1.20 s` for a length in ms. */
export function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(2)} s`;
}

/** Moves every keyframe of a clip's properties by `delta` ms (their time counts from the clip's start). */
export function shiftKeys(transform: ClipTransform, delta: number): void {
  if (delta === 0) return;
  for (const animated of [
    transform.position,
    transform.scale,
    transform.rotation,
    transform.opacity,
    transform.crop,
  ]) {
    for (const key of animated.keys) key.at += delta;
  }
}

/** Whether an element clip's element shows a file (so its clips have an in-point). */
export function hasMedia(draft: Draft, elementId: string): boolean {
  const element = draft.layout.elements.find((candidate) => candidate.id === elementId);
  return element !== undefined && MEDIA_ELEMENT_TYPES.includes(element.type);
}

/** The length of a user's sound file, ms; undefined when unknown (a missing file, a video element's sound). */
function fileLength(draft: Draft, clip: Readonly<AnyClip>): number | undefined {
  if (clip.kind !== 'media' || clip.source.kind !== 'asset') return undefined;
  return draft.ctx.mediaLengths.get(clip.source.asset.sha256);
}

/**
 * The range a slip may put the in-point of `clip` in, source ms: from the start of its file to
 * where the clip's own length still fits in the file, so that the content does not run out under
 * a clip that stays. A looping clip, and a clip whose file's length is not known, are only held
 * to the start (a looping clip's in-point is its own, whatever the file's length). Null for a
 * clip that has no file to slip over.
 */
export function slipRange(
  draft: Draft,
  clip: Readonly<AnyClip>,
): { min: number; max: number } | null {
  let file: string | undefined;
  let loops = false;
  if (clip.kind === 'media') {
    loops = clip.loop;
    if (clip.source.kind === 'asset') file = clip.source.asset.sha256;
    else {
      const id = clip.source.elementId;
      const element = draft.layout.elements.find((entry) => entry.id === id);
      file = typeof element?.options.file === 'string' ? element.options.file : undefined;
    }
  } else if (clip.kind === 'element' && clip.replay === null && hasMedia(draft, clip.elementId)) {
    const element = draft.layout.elements.find((entry) => entry.id === clip.elementId);
    loops = element?.options.loop === true;
    file = typeof element?.options.file === 'string' ? element.options.file : undefined;
  } else {
    return null;
  }
  const length = file === undefined ? undefined : draft.ctx.mediaLengths.get(file);
  if (loops || length === undefined) return { min: 0, max: Number.POSITIVE_INFINITY };
  const lasts = clipEnd(clip, draft.tl.clockRate) - clip.start;
  return { min: 0, max: Math.max(0, length - lasts * sourceRate(clip, draft.tl.clockRate)) };
}

/**
 * Trims the `edge` of `clip` to the video time `to`: the content's in-point and the keyframes
 * follow a start edge, so the picture stays where it was. Refuses when the clip would be too
 * short or long, or the source has no more to show. The clip's neighbours are not looked at.
 */
export function trimClip(
  draft: Draft,
  clip: AnyClip,
  edge: 'start' | 'end',
  to: number,
  role: Role,
): void {
  const rate = draft.tl.clockRate;
  const fail = (text: string): never => refuseClip(draft, clip, role, text);
  const length = edge === 'start' ? endOf(draft, clip) - to : to - clip.start;
  const limits = lengthLimits(clip, rate);
  if (edge === 'start' && to < -TIME_EPSILON)
    fail('cannot start before the beginning of the video');
  if (length < limits.min - TIME_EPSILON) fail(`would be shorter than ${seconds(limits.min)}`);
  if (length > limits.max + TIME_EPSILON) fail(`would be longer than ${seconds(limits.max)}`);
  const dv = edge === 'start' ? to - clip.start : 0;
  const extent = draft.tl.playExtent;
  switch (clip.kind) {
    case 'playfield':
    case 'gameplayAudio': {
      if (clip.kind === 'gameplayAudio' && clip.part === 'fail') {
        if (edge === 'start') fail('starts where the failure does; trim its end instead');
        clip.duration = length;
        break;
      }
      const source = clip as { inPoint: number; outPoint: number };
      if (edge === 'start') {
        const inPoint = source.inPoint + dv * rate;
        if (inPoint < extent.start - TIME_EPSILON)
          fail('cannot start earlier: the replay begins there');
        source.inPoint = inPoint;
      } else {
        const outPoint = source.inPoint + length * rate;
        if (outPoint > extent.end + TIME_EPSILON) fail('cannot run longer: the replay ends there');
        source.outPoint = outPoint;
      }
      break;
    }
    case 'background':
      clip.duration = length;
      break;
    case 'scene':
      if (edge === 'start') {
        if (clip.inPoint + dv < 0) fail('cannot start earlier: the card begins there');
        clip.inPoint += dv;
      }
      clip.duration = length;
      break;
    case 'fail':
      if (edge === 'start') fail('starts where the failure does; trim its end instead');
      clip.duration = length;
      break;
    case 'element':
      // Every element clip keeps `media.inPoint` as its content anchor (a text clip's too), so a
      // start trim never changes its origin and a link to a sound keeps its offset. Without a
      // file there is no source to run out of, so the anchor may go below 0 (within the bound).
      if (edge === 'start') {
        const inPoint = clip.media.inPoint + dv;
        if (hasMedia(draft, clip.elementId) ? inPoint < 0 : inPoint < -MAX_SOURCE_MS) {
          fail('cannot start earlier: its file begins there');
        }
        clip.media.inPoint = inPoint;
      }
      if (clip.replay !== null) {
        // The range it reads stays inside the replay, as a playfield's.
        const inPoint = edge === 'start' ? clip.replay.inPoint + dv * rate : clip.replay.inPoint;
        if (inPoint < extent.start - TIME_EPSILON) {
          fail('cannot start earlier: the replay begins there');
        }
        if (inPoint + length * rate > extent.end + TIME_EPSILON) {
          fail('cannot run longer: the replay ends there');
        }
        clip.replay.inPoint = inPoint;
      }
      clip.duration = length;
      break;
    case 'song':
    case 'media':
      if (edge === 'start') {
        const inPoint = clip.inPoint + dv * sourceRate(clip, rate);
        if (inPoint < 0) fail('cannot start earlier: its file begins there');
        const size = fileLength(draft, clip);
        if (clip.kind === 'media' && !clip.loop && size !== undefined && inPoint > size) {
          fail('would start past the end of its file');
        }
        clip.inPoint = inPoint;
      }
      clip.duration = length;
      break;
  }
  if (edge === 'start') {
    if (clip.kind !== 'gameplayAudio' && 'transform' in clip) shiftKeys(clip.transform, -dv);
    clip.start = to;
  }
  fitFades(clip, length);
}

/** A clip's in-point in its own source's time, or undefined when it has none to slip. */
export function inPointOf(draft: Draft, clip: Readonly<AnyClip>): number | undefined {
  switch (clip.kind) {
    case 'playfield':
    case 'scene':
    case 'song':
    case 'media':
      return clip.inPoint;
    case 'gameplayAudio':
      return clip.part === 'play' ? clip.inPoint : undefined;
    case 'element':
      if (clip.replay !== null) return clip.replay.inPoint;
      return hasMedia(draft, clip.elementId) ? clip.media.inPoint : undefined;
    case 'fail':
    case 'background':
      return undefined;
  }
}

/**
 * Slips the content of `clip` by `delta` source ms: the clip stays where it is and shows
 * `delta` further on. Refuses past the start or end of the source.
 */
export function slipClip(draft: Draft, clip: AnyClip, delta: number, role: Role): void {
  const fail = (text: string): never => refuseClip(draft, clip, role, text);
  const extent = draft.tl.playExtent;
  if (inPointOf(draft, clip) === undefined) fail('has no content to slip');
  switch (clip.kind) {
    case 'playfield':
    case 'gameplayAudio': {
      const source = clip as { inPoint: number; outPoint: number };
      if (source.inPoint + delta < extent.start - TIME_EPSILON)
        fail('cannot slip earlier: the replay begins there');
      if (source.outPoint + delta > extent.end + TIME_EPSILON)
        fail('cannot slip later: the replay ends there');
      source.inPoint += delta;
      source.outPoint += delta;
      break;
    }
    case 'scene':
    case 'song':
    case 'media': {
      const inPoint = clip.inPoint + delta;
      if (inPoint < 0) fail('cannot slip earlier: its content begins there');
      const size = fileLength(draft, clip);
      if (clip.kind === 'media' && !clip.loop && size !== undefined && inPoint > size) {
        fail('cannot slip past the end of its file');
      }
      clip.inPoint = inPoint;
      break;
    }
    case 'element':
      if (clip.replay !== null) {
        const length = endOf(draft, clip) - clip.start;
        const inPoint = clip.replay.inPoint + delta;
        if (inPoint < extent.start - TIME_EPSILON) {
          fail('cannot slip earlier: the replay begins there');
        }
        if (inPoint + length * draft.tl.clockRate > extent.end + TIME_EPSILON) {
          fail('cannot slip later: the replay ends there');
        }
        clip.replay.inPoint = inPoint;
        break;
      }
      if (clip.media.inPoint + delta < 0) fail('cannot slip earlier: its file begins there');
      clip.media.inPoint += delta;
      break;
    case 'fail':
    case 'background':
      fail('has no content to slip');
  }
}
