/**
 * The strict check of a video track's transitions: the fields, then that they fit the track's
 * clips: a join is on two clips that touch, a start or an end is on an edge nothing touches, a
 * clip's edge has at most one, and they are in the order they are on the track.
 */

import { fail, list, number, object, oneOf } from '../field-checks.ts';
import { checkId } from './check-clips.ts';
import { clipEnd, TIME_EPSILON } from './clips.ts';
import type { TransitionAlign, TransitionKind, VideoClip } from './edit-timeline.ts';
import { EDIT_LIMITS, TRANSITION_LIMITS } from './limits.ts';
import type { Unique } from './check-refs.ts';

const KINDS: readonly TransitionKind[] = ['crossDissolve', 'dipToBlack'];
const ALIGNS: readonly TransitionAlign[] = ['end', 'center', 'start'];

/**
 * The fields of the transitions a layout preset saves with a track: each names clips among the
 * track's saved clips (`clipIds`). Where they lie is not known until the clips are placed, so
 * placing checks the rest.
 */
export function checkSavedTransitions(
  value: unknown,
  path: string,
  clipIds: ReadonlySet<string>,
  unique: Unique,
): void {
  const known = (id: unknown, at: string): void => {
    if (!clipIds.has(checkId(id, at))) fail(at, 'a clip of this track');
  };
  list(value, path, EDIT_LIMITS.clips).forEach((entry, position) => {
    const here = `${path}[${position}]`;
    const fields = object(entry, here, ['id', 'kind', 'durationMs', 'at']);
    unique(fields.id, `${here}.id`);
    oneOf(fields.kind, `${here}.kind`, KINDS);
    number(fields.durationMs, `${here}.durationMs`, TRANSITION_LIMITS.min, TRANSITION_LIMITS.max);
    const edge = (fields.at as { edge?: unknown } | null)?.edge;
    if (edge === 'join') {
      const at = object(fields.at, `${here}.at`, ['edge', 'left', 'right', 'align']);
      oneOf(at.align, `${here}.at.align`, ALIGNS);
      known(at.left, `${here}.at.left`);
      known(at.right, `${here}.at.right`);
    } else {
      const at = object(fields.at, `${here}.at`, ['edge', 'clip']);
      oneOf(at.edge, `${here}.at.edge`, ['start', 'end']);
      known(at.clip, `${here}.at.clip`);
    }
  });
}

/** Throws `Invalid` at the first transition of `value` that is not one of a track whose clips are `clips`. */
export function checkTransitions(
  value: unknown,
  path: string,
  clips: readonly Readonly<VideoClip>[],
  clockRate: number,
  unique: Unique,
): void {
  const index = new Map(clips.map((clip, position) => [clip.id, position]));
  const edges = new Set<string>();
  let previous = Number.NEGATIVE_INFINITY;
  const touching = (left: number, right: number): boolean =>
    Math.abs(clipEnd(clips[left]!, clockRate) - clips[right]!.start) <= TIME_EPSILON;
  const clipIndex = (id: unknown, at: string): number => {
    const found = index.get(checkId(id, at));
    if (found === undefined) fail(at, 'a clip of this track');
    return found;
  };
  const takeEdge = (clip: number, side: 'start' | 'end', at: string): void => {
    const key = `${clips[clip]!.id}:${side}`;
    if (edges.has(key)) fail(at, `a clip edge with no other transition (its ${side})`);
    edges.add(key);
  };
  list(value, path, EDIT_LIMITS.clips).forEach((entry, position) => {
    const here = `${path}[${position}]`;
    const fields = object(entry, here, ['id', 'kind', 'durationMs', 'at']);
    unique(fields.id, `${here}.id`);
    oneOf(fields.kind, `${here}.kind`, KINDS);
    number(fields.durationMs, `${here}.durationMs`, TRANSITION_LIMITS.min, TRANSITION_LIMITS.max);
    const edge = (fields.at as { edge?: unknown } | null)?.edge;
    let where: number;
    if (edge === 'join') {
      const at = object(fields.at, `${here}.at`, ['edge', 'left', 'right', 'align']);
      oneOf(at.align, `${here}.at.align`, ALIGNS);
      const left = clipIndex(at.left, `${here}.at.left`);
      const right = clipIndex(at.right, `${here}.at.right`);
      if (right !== left + 1 || !touching(left, right)) {
        fail(here, 'a join of two clips that touch, the second after the first');
      }
      takeEdge(left, 'end', `${here}.at`);
      takeEdge(right, 'start', `${here}.at`);
      where = clips[right]!.start;
    } else {
      const at = object(fields.at, `${here}.at`, ['edge', 'clip']);
      oneOf(at.edge, `${here}.at.edge`, ['start', 'end']);
      const clip = clipIndex(at.clip, `${here}.at.clip`);
      if (at.edge === 'start') {
        if (clip > 0 && touching(clip - 1, clip)) {
          fail(here, 'a start with no clip touching it (that is a join)');
        }
        takeEdge(clip, 'start', `${here}.at`);
        where = clips[clip]!.start;
      } else {
        if (clip + 1 < clips.length && touching(clip, clip + 1)) {
          fail(here, 'an end with no clip touching it (that is a join)');
        }
        takeEdge(clip, 'end', `${here}.at`);
        where = clipEnd(clips[clip]!, clockRate);
      }
    }
    if (!(where >= previous - TIME_EPSILON)) fail(here, 'in the order of the clips on the track');
    previous = where;
  });
}
