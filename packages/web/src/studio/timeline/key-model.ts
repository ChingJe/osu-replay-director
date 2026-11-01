/**
 * The keyframes the timeline shows, worked out without any DOM: which properties a clip or a group
 * has to animate, the animated value of one, the time base of its keyframes (a clip's keys count
 * from its start; a group's are in video time and do not move with its units), and the edits that
 * add, move, delete and shape a keyframe.
 */

import { clipEnd, clipPlaces, timelineEnd } from '@ord/core/edit';
import type {
  Animated,
  EditTimeline,
  Group,
  GroupProperty,
  Keyframe,
  KeyframeAction,
  TimelineEdit,
  TransformProperty,
} from '@ord/core/edit';

/** Keyframe times closer than this (ms) are the same instant. */
export const KEY_EPSILON = 1e-6;

/** Whose keyframes: a clip's own, or a group's adjustments. */
export type KeyOwner =
  { readonly kind: 'clip'; readonly id: string } | { readonly kind: 'group'; readonly id: string };

export type KeyProperty = TransformProperty | GroupProperty;

/** One keyframe, by where it is. */
export interface KeyRef {
  readonly owner: KeyOwner;
  readonly property: KeyProperty;
  readonly key: string;
}

/** The properties of a clip that can be animated, in the order the rows list them. */
export const CLIP_PROPERTIES: readonly { id: TransformProperty; label: string }[] = [
  { id: 'position', label: 'Position' },
  { id: 'scale', label: 'Scale' },
  { id: 'rotation', label: 'Rotation' },
  { id: 'opacity', label: 'Opacity' },
  { id: 'crop', label: 'Crop' },
];

const VIDEO_GROUP_PROPERTIES: readonly { id: GroupProperty; label: string }[] = [
  { id: 'position', label: 'Position' },
  { id: 'scale', label: 'Scale' },
  { id: 'rotation', label: 'Rotation' },
  { id: 'opacity', label: 'Opacity' },
];

const AUDIO_GROUP_PROPERTIES: readonly { id: GroupProperty; label: string }[] = [
  { id: 'volumeDb', label: 'Volume' },
];

/** The adjustments of a group that can be animated: a video group's picture, an audio group's volume. */
export function groupProperties(
  group: Readonly<Group>,
): readonly { id: GroupProperty; label: string }[] {
  return group.kind === 'video' ? VIDEO_GROUP_PROPERTIES : AUDIO_GROUP_PROPERTIES;
}

/** The name of a property, as the rows and the status line say it. */
export function propertyLabel(property: KeyProperty): string {
  return (
    [...CLIP_PROPERTIES, ...VIDEO_GROUP_PROPERTIES, ...AUDIO_GROUP_PROPERTIES].find(
      (entry) => entry.id === property,
    )?.label ?? property
  );
}

/**
 * What is selected of the keyframes: one keyframe, or the keys of a group's adjustments that sit
 * at one instant (a group's thin row shows one diamond for them all). The first is the one the
 * curve editor names.
 */
export interface KeySelection {
  readonly refs: readonly KeyRef[];
}

/** The sameness of a keyframe's place (for the selection to follow a project that changed). */
export function sameKey(a: KeyRef, b: KeyRef): boolean {
  return (
    a.owner.kind === b.owner.kind &&
    a.owner.id === b.owner.id &&
    a.property === b.property &&
    a.key === b.key
  );
}

/** The animated value `property` of `owner`; null when the owner or the property is not there. */
export function animatedOf(
  timeline: Readonly<EditTimeline>,
  owner: KeyOwner,
  property: KeyProperty,
): Readonly<Animated<unknown>> | null {
  if (owner.kind === 'clip') {
    const clip = clipPlaces(timeline).get(owner.id)?.clip;
    if (clip === undefined || !('transform' in clip)) return null;
    return (clip.transform as unknown as Record<string, Animated<unknown>>)[property] ?? null;
  }
  const group = timeline.groups.find((entry) => entry.id === owner.id);
  if (group === undefined) return null;
  return (group.adjust as unknown as Record<string, Animated<unknown>>)[property] ?? null;
}

/** The keyframe `ref` names; null when it is gone. */
export function keyOf(
  timeline: Readonly<EditTimeline>,
  ref: KeyRef,
): Readonly<Keyframe<unknown>> | null {
  return (
    animatedOf(timeline, ref.owner, ref.property)?.keys.find((key) => key.id === ref.key) ?? null
  );
}

/** Whether the keyframe is the last of its property (its curve leads to nothing). */
export function isLastKey(timeline: Readonly<EditTimeline>, ref: KeyRef): boolean {
  return animatedOf(timeline, ref.owner, ref.property)?.keys.at(-1)?.id === ref.key;
}

/**
 * The video time keyframe times count from: a clip's start (its keys are relative to it, so they
 * move with it), 0 for a group (its keys are in video time).
 */
export function keyBase(timeline: Readonly<EditTimeline>, owner: KeyOwner): number {
  if (owner.kind === 'group') return 0;
  return clipPlaces(timeline).get(owner.id)?.clip.start ?? 0;
}

/** The video times a keyframe of `owner` can sit in: its clip's range, or the whole video. */
export function keySpan(
  timeline: Readonly<EditTimeline>,
  owner: KeyOwner,
): { start: number; end: number } {
  if (owner.kind === 'group') return { start: 0, end: timelineEnd(timeline as EditTimeline) };
  const clip = clipPlaces(timeline).get(owner.id)?.clip;
  if (clip === undefined) return { start: 0, end: 0 };
  return { start: clip.start, end: clipEnd(clip, timeline.clockRate) };
}

/** The video time of a keyframe. */
export function keyTime(
  timeline: Readonly<EditTimeline>,
  owner: KeyOwner,
  key: Readonly<Keyframe<unknown>>,
): number {
  return keyBase(timeline, owner) + key.at;
}

/** The edit that does `action` to a keyframe of `property` of `owner`. */
export function keyEdit(
  owner: KeyOwner,
  property: KeyProperty,
  action: KeyframeAction,
): TimelineEdit {
  return owner.kind === 'clip'
    ? { op: 'keyframe', clip: owner.id, property: property as TransformProperty, action }
    : { op: 'groupKeyframe', group: owner.id, property: property as GroupProperty, action };
}

/**
 * `videoTime` as a keyframe time of `owner` (counted from its base), kept within the video times
 * a keyframe can sit in: a keyframe dragged past its clip stays at the clip's edge.
 */
export function keyTimeFor(
  timeline: Readonly<EditTimeline>,
  owner: KeyOwner,
  videoTime: number,
): number {
  const { start, end } = keySpan(timeline, owner);
  return Math.min(end, Math.max(start, videoTime)) - keyBase(timeline, owner);
}

/** The keyframe of `property` that is at `videoTime` (within `epsilon` ms); null for none. */
export function keyAt(
  timeline: Readonly<EditTimeline>,
  owner: KeyOwner,
  property: KeyProperty,
  videoTime: number,
  epsilon: number,
): Readonly<Keyframe<unknown>> | null {
  const animated = animatedOf(timeline, owner, property);
  if (animated === null) return null;
  const base = keyBase(timeline, owner);
  return animated.keys.find((key) => Math.abs(base + key.at - videoTime) <= epsilon) ?? null;
}

/**
 * The video time of the nearest keyframe of `property` before (`direction` -1) or after (+1)
 * `videoTime`; null when there is none that way.
 */
export function neighbourKeyTime(
  timeline: Readonly<EditTimeline>,
  owner: KeyOwner,
  property: KeyProperty,
  videoTime: number,
  direction: -1 | 1,
  epsilon: number,
): number | null {
  const animated = animatedOf(timeline, owner, property);
  if (animated === null) return null;
  const base = keyBase(timeline, owner);
  let found: number | null = null;
  for (const key of animated.keys) {
    const at = base + key.at;
    if (direction < 0 ? at < videoTime - epsilon : at > videoTime + epsilon) {
      if (found === null || (direction < 0 ? at > found : at < found)) found = at;
    }
  }
  return found;
}

/**
 * The clip of a track whose range holds `videoTime` (its start included, its end not); null for
 * none. A property row's toggle acts on the clip under the playhead.
 */
export function clipAtTime(
  timeline: Readonly<EditTimeline>,
  clips: readonly { id: string; start: number }[],
  videoTime: number,
): string | null {
  const places = clipPlaces(timeline);
  for (const { id, start } of clips) {
    const clip = places.get(id)?.clip;
    if (clip !== undefined && videoTime >= start && videoTime < clipEnd(clip, timeline.clockRate)) {
      return id;
    }
  }
  return null;
}
