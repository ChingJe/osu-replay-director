/**
 * Where a clip's two ends may go, kind by kind: trimming an edge (the content's in-point and the
 * keyframes follow, so the picture does not jump), and the lengths and source bounds each kind
 * keeps.
 */

import { fitFades, MEDIA_ELEMENT_TYPES, TIME_EPSILON } from '../clips.ts';
import { failSpans, storyboardTime } from '../fail-clock.ts';
import type { ClipTransform } from '../edit-timeline.ts';
import type { ElementType } from '../../styles/element-types.ts';
import { FAIL_CLIP_LIMITS, MAX_SOURCE_MS, MIN_CLIP_MS, SCENE_CLIP_LIMITS } from '../limits.ts';
import { MIN_SEGMENT_MS } from '../play-facts.ts';
import { endOf, placeOf, quoted, refuse, trackLabel } from './draft.ts';
import type { AnyClip, Draft } from './draft.ts';

/** How a clip is touched by an edit: its own, or as the partner of one that is. */
export type Role = 'own' | 'partner';

/** Refuses with a message about `clip`; a partner's names the clip's track and says how to go on. */
export function refuseClip(draft: Draft, clip: Readonly<AnyClip>, role: Role, text: string): never {
  if (role === 'own') refuse(`${quoted(clip)} ${text}`);
  const place = placeOf(draft, clip.id);
  refuse(
    `${quoted(clip)} (linked, on ${trackLabel(draft.tl, place.track)}) ${text}. Unlink it or make room first.`,
  );
}

/**
 * Source ms a clip plays per video ms: the play's rate for the play, the storyboard's sounds and
 * the song at its speed, the speed of a file's clip, else 1.
 */
export function sourceRate(clip: Readonly<AnyClip>, clockRate: number): number {
  switch (clip.kind) {
    case 'playfield':
      return clockRate;
    case 'gameplayAudio':
      return clip.part === 'play' ? clockRate : 1;
    case 'song':
      return clip.speed === 'play' ? clockRate : 1;
    case 'element':
      return clip.replay === null ? clip.media.speed : clockRate;
    case 'media':
      return clip.speed;
    case 'storyboardAudio':
      return clockRate;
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
function shiftKeys(transform: ClipTransform, delta: number): void {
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

/** Whether an element clip shows a file (so it has an in-point). */
function hasMedia(clip: Readonly<{ type: ElementType }>): boolean {
  return MEDIA_ELEMENT_TYPES.includes(clip.type);
}

/** The length of a user's sound file, ms; undefined when unknown (a missing file, a video element's sound). */
function fileLength(draft: Draft, clip: Readonly<AnyClip>): number | undefined {
  if (clip.kind !== 'media' || clip.source.kind !== 'asset') return undefined;
  return draft.ctx.mediaLengths.get(clip.source.asset.sha256);
}

/**
 * Trims the `edge` of `clip` to the video time `to`: the content's in-point and the keyframes
 * follow a start edge, so the picture stays where it was. Refuses when the clip would be too
 * short or long, or a start edge would go before the start of its content. An end edge may go past
 * the end of the content: the clip then holds its last state (a picture) or is silent (a sound).
 * The clip's neighbours are not looked at.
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
        // The end may pass the replay's: what is past it holds the last state.
        source.outPoint = source.inPoint + length * rate;
      }
      break;
    }
    case 'background':
      clip.duration = length;
      break;
    case 'storyboard':
    case 'storyboardAudio':
      if (edge === 'start') {
        const inPoint = storyboardTime(clip, to, rate, failSpans(draft.tl));
        if (Math.abs(inPoint) > MAX_SOURCE_MS) {
          fail(`cannot start ${dv < 0 ? 'earlier' : 'later'}: the beatmap's time ends there`);
        }
        clip.inPoint = inPoint;
      }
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
        const inPoint = clip.media.inPoint + dv * clip.media.speed;
        if (hasMedia(clip) ? inPoint < 0 : inPoint < -MAX_SOURCE_MS) {
          fail('cannot start earlier: its file begins there');
        }
        clip.media.inPoint = inPoint;
      }
      if (clip.replay !== null) {
        // Its range starts inside the replay, as a playfield's; its end may pass the replay's.
        const inPoint = edge === 'start' ? clip.replay.inPoint + dv * rate : clip.replay.inPoint;
        if (inPoint < extent.start - TIME_EPSILON) {
          fail('cannot start earlier: the replay begins there');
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
