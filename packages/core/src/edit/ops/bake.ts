/**
 * Baking a group's adjustment into the tracks that leave the group, so that the picture and the
 * sound stay as they were (taking tracks out of a group, and dissolving it).
 *
 * Opacity, scale, angle, position and volume are baked exactly when the group's values are
 * constant or the clip's are, and by sampling every frame (then simplifying within a fixed
 * tolerance) when both move; see `bake-video.ts` and `bake-audio.ts`. The tracks that stay get
 * the group's position adjusted so that they do not move when the pivot, the centre of the
 * members, changes (`bake-compensate.ts`).
 */

import type {
  Animated,
  AudioGroup,
  Group,
  Vec2,
  VideoGroup,
  VideoTrack,
} from '../edit-timeline.ts';
import { isConstant } from './animated.ts';
import { bakeVolume } from './bake-audio.ts';
import { planCompensation } from './bake-compensate.ts';
import { bakeEnv, planClip } from './bake-video.ts';
import type { BakedTransform } from './bake-video.ts';
import { findTrack, refuse, touch } from './draft.ts';
import type { AnyClip, Draft } from './draft.ts';
import { allWindows } from './group-members.ts';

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
 * `remaining` are the group's tracks that stay. Refuses (naming the reason) when a track it must
 * change is locked, a baked property would need more keyframes than one holds, or the group's
 * members have no place on the picture to work the pivot out from.
 */
export function bakeGroupAdjust(
  draft: Draft,
  group: Group,
  leaving: readonly string[],
  remaining: readonly string[],
): void {
  if (isDefaultAdjust(group)) return;
  if (group.kind === 'audio') {
    const tracks = leaving.flatMap((id) => {
      const track = findTrack(draft, id);
      return track.kind === 'audio' ? [track] : [];
    });
    bakeVolume(draft, group as AudioGroup, tracks);
  } else {
    bakeVideo(draft, group as VideoGroup, leaving, remaining);
  }
}

function bakeVideo(
  draft: Draft,
  group: VideoGroup,
  leaving: readonly string[],
  remaining: readonly string[],
): void {
  const plans: { clip: AnyClip; baked: BakedTransform }[] = [];
  let compensation: Animated<Vec2> | null;
  try {
    // Everything is worked out before anything changes: the pivots need the group as it is.
    const env = bakeEnv(draft, group);
    for (const id of leaving) {
      const track = findTrack(draft, id);
      if (track.kind !== 'video') continue;
      for (const window of allWindows(track, env.clockRate, env.frameMs)) {
        const baked = planClip(env, window.clip, window);
        if (Object.keys(baked).length > 0) plans.push({ clip: window.clip, baked });
      }
    }
    const staying = remaining.flatMap((id) => {
      const track = findTrack(draft, id);
      return track.kind === 'video' ? [track as VideoTrack] : [];
    });
    compensation = planCompensation(env, staying);
  } catch (error) {
    if (error instanceof RangeError) refuse(`‘${group.name}’ cannot be baked: ${error.message}`);
    throw error;
  }
  for (const { clip, baked } of plans) {
    touch(draft, clip.id, 'own');
    Object.assign((clip as { transform: object }).transform, baked);
  }
  if (compensation !== null) group.adjust.position = compensation;
}
