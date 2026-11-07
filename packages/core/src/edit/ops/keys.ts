/**
 * The edits of values: a clip's or a group's properties (a static value, or a keyframe at a time
 * when the property has keys), the keyframes themselves, and an audio clip's volume line.
 */

import {
  checkCrop,
  checkCurve,
  checkOpacity,
  checkRotation,
  checkScale,
  checkVec2,
} from '../check-clips.ts';
import type { Animated, Keyframe } from '../edit-timeline.ts';
import { firstProblem, number } from '../../field-checks.ts';
import {
  MAX_KEYS_PER_PROPERTY,
  MAX_SOURCE_MS,
  MAX_VOLUME_POINTS,
  VOLUME_LIMITS,
} from '../limits.ts';
import { TIME_EPSILON } from '../clips.ts';
import { copyValue, freshKeyId, shapeOf, valueAt } from './animated.ts';
import type { AnyAnimated } from './animated.ts';
import { endOf, findGroup, quoted, refuse, snap, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import { fieldName } from './field-names.ts';
import type { Outcome } from './outcome.ts';
import type {
  GroupProperty,
  KeyframeAction,
  TransformProperty,
  VolumePointAction,
} from './timeline-edit.ts';

type Value = number | [number, number] | [number, number, number, number];
type Key = Keyframe<Value>;

const CHECKS: Readonly<Record<string, (value: unknown, path: string) => void>> = {
  opacity: checkOpacity,
  scale: checkScale,
  rotation: checkRotation,
  position: checkVec2,
  crop: checkCrop,
  volumeDb: (value, path) => {
    number(value, path, VOLUME_LIMITS.track.min, VOLUME_LIMITS.track.max);
  },
};

/** A value of `property`, copied; refuses one that is not valid for it. */
function validValue(property: string, value: unknown): Value {
  const problem = firstProblem(() => CHECKS[property]!(value, 'value'));
  if (problem !== null) refuse(`Not a valid ${fieldName(property)}: ${problem}`);
  return copyValue(value as Value);
}

function keysOf(animated: AnyAnimated): Key[] {
  return animated.keys as Key[];
}

function sortKeys(animated: AnyAnimated): void {
  keysOf(animated).sort((a, b) => a.at - b.at);
}

/** Where a key time is, in the keys' time: `base` is the clip's start (0 for a group), `at` counts from it. */
function keyTime(draft: Draft, base: number, at: number): number {
  if (!Number.isFinite(at)) refuse('A keyframe needs a time');
  return snap(draft, base + at) - base;
}

/** Writes `value` at `rel` (the keys' time): into the key there, a new key, or the static value without keys. */
export function writeValue(animated: AnyAnimated, rel: number, value: Value): void {
  const keys = keysOf(animated);
  if (keys.length === 0) {
    (animated as Animated<Value>).value = value;
    return;
  }
  const same = keys.find((key) => Math.abs(key.at - rel) <= TIME_EPSILON);
  if (same !== undefined) {
    same.value = value;
    return;
  }
  keys.push({ id: freshKeyId(keys), at: rel, value, curve: [0, 0, 1, 1] });
  sortKeys(animated);
}

export function setProperty(
  draft: Draft,
  edit: { clip: string; property: TransformProperty; at: number | null; value: unknown },
): Outcome {
  const { clip } = touch(draft, edit.clip, 'own');
  if (!('transform' in clip))
    refuse(`${quoted(draft, clip)} has no ${fieldName(edit.property)} to set`);
  const animated = clip.transform[edit.property] as AnyAnimated;
  const value = validValue(edit.property, edit.value);
  if (edit.at === null || keysOf(animated).length === 0) {
    if (edit.at === null && keysOf(animated).length > 0) {
      refuse(
        `${fieldName(edit.property)} of ${quoted(draft, clip)} has keyframes: set it at a time instead`,
      );
    }
    (animated as Animated<Value>).value = value;
  } else {
    const time = snap(draft, edit.at);
    if (time < clip.start - TIME_EPSILON || time > endOf(draft, clip) + TIME_EPSILON) {
      refuse(
        `Move the playhead onto ${quoted(draft, clip)} to change its animated ${fieldName(edit.property)}`,
      );
    }
    writeValue(animated, time - clip.start, value);
  }
  return {
    label: `Set ${fieldName(edit.property)} of ${quoted(draft, clip)}`,
    select: [edit.clip],
  };
}

/** Applies a keyframe action to `animated` (keys in the time from `base`). */
function applyKeyAction(
  draft: Draft,
  animated: AnyAnimated,
  property: string,
  base: number,
  action: KeyframeAction,
): string {
  const keys = keysOf(animated);
  const shape = shapeOf(property);
  const find = (id: string): Key => {
    const key = keys.find((candidate) => candidate.id === id);
    if (key === undefined) refuse(`There is no keyframe ${id} on ${fieldName(property)}`);
    return key;
  };
  const taken = (at: number, except: Key | null): boolean =>
    keys.some((key) => key !== except && Math.abs(key.at - at) <= TIME_EPSILON);
  switch (action.kind) {
    case 'add': {
      const at = keyTime(draft, base, action.at);
      if (taken(at, null)) refuse(`There is already a keyframe on ${fieldName(property)} there`);
      if (keys.length >= MAX_KEYS_PER_PROPERTY)
        refuse(`A property holds at most ${MAX_KEYS_PER_PROPERTY} keyframes`);
      keys.push({
        id: freshKeyId(keys),
        at,
        value: copyValue(valueAt(animated, shape, at)) as Value,
        curve: [0, 0, 1, 1],
      });
      sortKeys(animated);
      return `Add ${fieldName(property)} keyframe`;
    }
    case 'remove': {
      const key = find(action.key);
      if (keys.length === 1) (animated as Animated<Value>).value = key.value;
      keys.splice(keys.indexOf(key), 1);
      return `Delete ${fieldName(property)} keyframe`;
    }
    case 'move': {
      const key = find(action.key);
      const at = keyTime(draft, base, action.at);
      if (taken(at, key)) refuse(`There is already a keyframe on ${fieldName(property)} there`);
      key.at = at;
      sortKeys(animated);
      return `Move ${fieldName(property)} keyframe`;
    }
    case 'setValue':
      find(action.key).value = validValue(property, action.value);
      return `Set ${fieldName(property)} keyframe value`;
    case 'setCurve': {
      const problem = firstProblem(() => checkCurve(action.curve, 'curve'));
      if (problem !== null) refuse(`Not a valid curve: ${problem}`);
      find(action.key).curve = Array.isArray(action.curve) ? [...action.curve] : action.curve;
      return `Set ${fieldName(property)} keyframe curve`;
    }
  }
}

export function keyframe(
  draft: Draft,
  edit: { clip: string; property: TransformProperty; action: KeyframeAction },
): Outcome {
  const { clip } = touch(draft, edit.clip, 'own');
  if (!('transform' in clip))
    refuse(`${quoted(draft, clip)} has no ${fieldName(edit.property)} to animate`);
  const label = applyKeyAction(
    draft,
    clip.transform[edit.property] as AnyAnimated,
    edit.property,
    clip.start,
    edit.action,
  );
  return { label: `${label} of ${quoted(draft, clip)}`, select: [edit.clip] };
}

const VIDEO_GROUP_PROPERTIES: readonly GroupProperty[] = [
  'opacity',
  'position',
  'scale',
  'rotation',
];

/** A group's adjustment property by name; refuses one its kind does not have. */
function groupProperty(
  draft: Draft,
  groupId: string,
  property: GroupProperty,
): { animated: AnyAnimated; name: string } {
  const group = findGroup(draft, groupId);
  const fits =
    group.kind === 'video' ? VIDEO_GROUP_PROPERTIES.includes(property) : property === 'volumeDb';
  if (!fits) refuse(`A ${group.kind} group has no ${fieldName(property)} to adjust`);
  const adjust = group.adjust as unknown as Record<string, AnyAnimated>;
  return { animated: adjust[property]!, name: group.name };
}

export function setGroupProperty(
  draft: Draft,
  edit: { group: string; property: GroupProperty; at: number | null; value: unknown },
): Outcome {
  const { animated, name } = groupProperty(draft, edit.group, edit.property);
  const value = validValue(edit.property, edit.value);
  if (edit.at === null || keysOf(animated).length === 0) {
    if (edit.at === null && keysOf(animated).length > 0) {
      refuse(`${fieldName(edit.property)} of ‘${name}’ has keyframes: set it at a time instead`);
    }
    (animated as Animated<Value>).value = value;
  } else {
    writeValue(animated, snap(draft, edit.at), value);
  }
  return { label: `Set ${fieldName(edit.property)} of ‘${name}’`, select: [edit.group] };
}

export function groupKeyframe(
  draft: Draft,
  edit: { group: string; property: GroupProperty; action: KeyframeAction },
): Outcome {
  const { animated, name } = groupProperty(draft, edit.group, edit.property);
  const label = applyKeyAction(draft, animated, edit.property, 0, edit.action);
  return { label: `${label} of ‘${name}’`, select: [edit.group] };
}

/** An audio clip's volume line: add, remove or move a point. */
export function volumePoint(
  draft: Draft,
  edit: { clip: string; action: VolumePointAction },
): Outcome {
  const { clip } = touch(draft, edit.clip, 'own');
  if (!('volume' in clip)) refuse(`${quoted(draft, clip)} has no volume line`);
  const points = clip.volume;
  const checkPoint = (at: number, db: number): void => {
    const { min, max } = VOLUME_LIMITS.gain;
    if (!Number.isFinite(at) || Math.abs(at) > MAX_SOURCE_MS)
      refuse('A volume point needs a time within the file');
    if (!Number.isFinite(db) || db < min || db > max)
      refuse(`A volume point holds ${min} to ${max} dB`);
  };
  const find = (id: string) => {
    const point = points.find((candidate) => candidate.id === id);
    if (point === undefined) refuse(`There is no volume point ${id}`);
    return point;
  };
  const taken = (at: number, except: unknown): boolean =>
    points.some((point) => point !== except && Math.abs(point.at - at) <= TIME_EPSILON);
  const { action } = edit;
  let label: string;
  switch (action.kind) {
    case 'add': {
      checkPoint(action.at, action.db);
      if (taken(action.at, null)) refuse('There is already a volume point there');
      if (points.length >= MAX_VOLUME_POINTS)
        refuse(`A clip holds at most ${MAX_VOLUME_POINTS} volume points`);
      const used = new Set(points.map((point) => point.id));
      let n = points.length + 1;
      while (used.has(`p${n}`)) n++;
      points.push({ id: `p${n}`, at: action.at, db: action.db });
      label = 'Add volume point';
      break;
    }
    case 'remove':
      points.splice(points.indexOf(find(action.point)), 1);
      label = 'Delete volume point';
      break;
    case 'move': {
      const point = find(action.point);
      checkPoint(action.at, action.db);
      if (taken(action.at, point)) refuse('There is already a volume point there');
      point.at = action.at;
      point.db = action.db;
      label = 'Move volume point';
      break;
    }
  }
  points.sort((a, b) => a.at - b.at);
  return { label: `${label} of ${quoted(draft, clip)}`, select: [edit.clip] };
}
