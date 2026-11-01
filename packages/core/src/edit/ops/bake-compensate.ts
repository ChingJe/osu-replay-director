/**
 * The tracks that stay in a group when others leave it: the pivot of the group is the centre of
 * its members, so it moves when members go, and a group that scales or turns would then move
 * the members that stay. The group's position is changed to make up for it: with `P_old` and
 * `P_new` the pivot with and without the leaving members, the position needs
 * `(I − M)(P_old − P_new)` added, `M` being the group's scale and turn.
 */

import type { Animated, Vec2, VideoTrack } from '../edit-timeline.ts';
import { numberAt, vec2At } from '../keyframes.ts';
import { flat, framesOf, sortedDistinct, withinKeyLimit } from './bake-keys.ts';
import { hasConstantTurn, positionEdges } from './bake-video.ts';
import type { BakeEnv } from './bake-video.ts';
import { PivotSampler } from './group-members.ts';
import { isIdentityTurn, lessTurned, turnOf } from './similarity.ts';
import type { Turn } from './similarity.ts';
import { BAKE_TOLERANCE, findJumps, sampledProperty } from './simplify.ts';

/** The turn of the group at `t`; null when it is the identity (nothing to make up for). */
function turnAt(env: Readonly<BakeEnv>, t: number): Turn | null {
  const scale = numberAt(env.scale, t);
  const rotation = numberAt(env.rotation, t);
  return isIdentityTurn(scale, rotation) ? null : turnOf(scale, rotation);
}

/** Whether the pivot is constant between the edges of the members' windows (nobody animates position or scale). */
function pivotStepsOnly(env: Readonly<BakeEnv>): boolean {
  return env.pivot.windows.every(({ clip }) => {
    const { position, scale } = clip.transform;
    return flat(position).keys.length === 0 && flat(scale).keys.length === 0;
  });
}

/** The group's position when the members that stay keep their place, or null when it needs no change. */
export function planCompensation(
  env: Readonly<BakeEnv>,
  remaining: readonly Readonly<VideoTrack>[],
): Animated<Vec2> | null {
  if (remaining.length === 0 || env.group.adjust.pivot !== null) return null;
  if (hasConstantTurn(env) && isIdentityTurn(env.scale.value, env.rotation.value)) return null;
  const kept = new PivotSampler(remaining, null, env.clockRate, env.frameMs, env.rects);
  if (kept.windows.length === 0) return null;
  return hasConstantTurn(env) && env.position.keys.length === 0 && pivotStepsOnly(env)
    ? stepCompensation(env, kept)
    : sampledCompensation(env, kept);
}

/** Group static, members still: the pivot steps where members come and go, so the position steps too. */
function stepCompensation(env: Readonly<BakeEnv>, kept: PivotSampler): Animated<Vec2> | null {
  const turn = turnOf(env.scale.value, env.rotation.value);
  const base = env.position.value;
  const keys: Animated<Vec2>['keys'] = [];
  let last: Vec2 | null = null;
  let changed = false;
  for (const edge of env.pivot.edges) {
    if (kept.membersAt(edge).length === 0) continue;
    const before = env.pivot.at(edge);
    const after = kept.at(edge);
    const make = lessTurned(turn, [before[0] - after[0], before[1] - after[1]]);
    const value: Vec2 = [base[0] + make[0], base[1] + make[1]];
    if (value[0] !== base[0] || value[1] !== base[1]) changed = true;
    if (last !== null && last[0] === value[0] && last[1] === value[1]) continue;
    keys.push({ id: `k${keys.length + 1}`, at: edge, value, curve: 'hold' });
    last = value;
  }
  if (!changed) return null;
  if (keys.length === 1) return { value: keys[0]!.value, keys: [] };
  return withinKeyLimit({ value: keys[0]!.value, keys }, env.group.name);
}

/** Otherwise the position is sampled at every frame where a member stays, and simplified. */
function sampledCompensation(env: Readonly<BakeEnv>, kept: PivotSampler): Animated<Vec2> | null {
  const frames = new Set<number>();
  for (const window of kept.windows) {
    for (const t of framesOf(window.from, window.to, env.frameMs, env.group.name)) {
      if (kept.membersAt(t).length > 0) frames.add(t);
    }
  }
  const times = sortedDistinct([...frames]);
  let changed = false;
  const values = times.map((t) => {
    const position = vec2At(env.position, t);
    const turn = turnAt(env, t);
    if (turn === null) return position;
    const before = env.pivot.at(t);
    const after = kept.at(t);
    const make = lessTurned(turn, [before[0] - after[0], before[1] - after[1]]);
    if (make[0] !== 0 || make[1] !== 0) changed = true;
    return [position[0] + make[0], position[1] + make[1]];
  });
  if (!changed) return null;
  const edges = positionEdges(env);
  const jumps = findJumps(times, values, edges, BAKE_TOLERANCE.position);
  // Frames that are not neighbours leave a stretch where no member stays: hold across it.
  for (let i = 0; i + 1 < times.length; i++) {
    if (times[i + 1]! - times[i]! > env.frameMs * 1.5) jumps[i] = true;
  }
  const result = sampledProperty(times, values, jumps, BAKE_TOLERANCE.position, 0, (s): Vec2 => [
    s[0]!,
    s[1]!,
  ]);
  return withinKeyLimit(result, env.group.name);
}
