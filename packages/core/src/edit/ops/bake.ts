/**
 * Baking a group's adjustment into the tracks that leave the group, so that the picture and the
 * sound stay as they were.
 *
 * This is the simple version: it is exact for an adjustment that is a constant opacity and
 * position (a video group) or a constant volume (an audio group), does nothing for an adjustment
 * at its defaults, and refuses everything else (animated values, scale and rotation, whose
 * pivot moves with the members). The exact baking of those replaces this module's function with
 * the same signature.
 */

import type { Animated, AudioGroup, Group, Vec2, VideoGroup } from '../edit-timeline.ts';
import { VOLUME_LIMITS } from '../limits.ts';
import { findTrack, refuse, touch, trackLabel } from './draft.ts';
import type { Draft } from './draft.ts';

/** Whether an animated value is the constant `value`. */
function isConstant<T>(animated: Readonly<Animated<T>>, value: T): boolean {
  return animated.keys.length === 0 && JSON.stringify(animated.value) === JSON.stringify(value);
}

function isStatic<T>(animated: Readonly<Animated<T>>): boolean {
  return animated.keys.length === 0;
}

/** Whether the adjustment of a group changes nothing (so there is nothing to bake). */
export function isDefaultAdjust(group: Readonly<Group>): boolean {
  if (group.kind === 'audio') return isConstant(group.adjust.volumeDb, 0);
  const { opacity, position, scale, rotation } = group.adjust;
  return (
    isConstant(opacity, 1) &&
    isConstant(position, [0, 0]) &&
    isConstant(scale, 1) &&
    isConstant(rotation, 0)
  );
}

/**
 * Bakes the adjustment of `group` into the tracks `leaving` (ids), which are about to leave it;
 * `remaining` are the group's tracks that stay. Refuses (naming the reason) when the adjustment
 * cannot be baked exactly yet, or a track it must change is locked.
 */
export function bakeGroupAdjust(
  draft: Draft,
  group: Group,
  leaving: readonly string[],
  remaining: readonly string[],
): void {
  if (isDefaultAdjust(group)) return;
  void remaining;
  if (group.kind === 'audio') bakeVolume(draft, group, leaving);
  else bakeVideo(draft, group, leaving);
}

function bakeVolume(draft: Draft, group: AudioGroup, leaving: readonly string[]): void {
  const volume = group.adjust.volumeDb;
  if (!isStatic(volume)) refuse(`The volume animation of ‘${group.name}’ cannot be baked yet`);
  for (const id of leaving) {
    const track = findTrack(draft, id);
    if (track.kind !== 'audio') continue;
    const db = track.volumeDb + volume.value;
    if (db < VOLUME_LIMITS.track.min || db > VOLUME_LIMITS.track.max) {
      refuse(
        `The volume of ‘${group.name}’ pushes ${trackLabel(draft.tl, track)} out of range; it cannot be baked yet`,
      );
    }
    for (const clip of track.clips) touch(draft, clip.id, 'own');
    track.volumeDb = db;
  }
}

function bakeVideo(draft: Draft, group: VideoGroup, leaving: readonly string[]): void {
  const { opacity, position, scale, rotation } = group.adjust;
  if (
    !isConstant(scale, 1) ||
    !isConstant(rotation, 0) ||
    !isStatic(opacity) ||
    !isStatic(position)
  ) {
    refuse(`The animation, scale or rotation of ‘${group.name}’ cannot be baked yet`);
  }
  const [dx, dy] = position.value;
  for (const id of leaving) {
    const track = findTrack(draft, id);
    if (track.kind !== 'video') continue;
    for (const clip of track.clips) {
      touch(draft, clip.id, 'own');
      const { transform } = clip;
      transform.opacity.value *= opacity.value;
      for (const key of transform.opacity.keys) key.value *= opacity.value;
      const shift = (at: Vec2): void => {
        at[0] += dx;
        at[1] += dy;
      };
      shift(transform.position.value);
      for (const key of transform.position.keys) shift(key.value);
    }
  }
}
