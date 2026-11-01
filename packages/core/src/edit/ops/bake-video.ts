/**
 * Baking a video group's adjustment into the clips of the tracks that leave the group, so that
 * every frame shows what it showed before.
 *
 * A clip in a group is drawn with its own transform and then the group's similarity (about the
 * pivot) and opacity. Each property of the clip is baked on its own:
 * - opacity, scale and angle: the group's value multiplies or adds. A constant group value
 *   changes the clip's value and keys; an animated one with a constant clip value gives the clip
 *   the group's keys and curves. Both exact.
 * - position: the similarity is `p → M p + K` with `M = scale × R(angle)`. When `M` is constant
 *   and the pivot does not move over the clip, `K` is constant or follows the group's position,
 *   and the keys map exactly. Otherwise the composed value is sampled at every frame and
 *   simplified (`simplify.ts`).
 * - anything animated on both sides is sampled.
 */

import type { LayoutRect } from '../../layout/resolution.ts';
import type { Animated, ClipTransform, Vec2, VideoClip, VideoGroup } from '../edit-timeline.ts';
import { staticBox } from '../groups.ts';
import { numberAt, vec2At } from '../keyframes.ts';
import { isConstant } from './animated.ts';
import {
  animatedFrom,
  copied,
  flat,
  framesOf,
  holdEdges,
  keysOver,
  plus,
  sortedDistinct,
  withinKeyLimit,
} from './bake-keys.ts';
import { clipName } from './draft.ts';
import type { Draft } from './draft.ts';
import { PivotSampler } from './group-members.ts';
import type { MemberWindow } from './group-members.ts';
import { applyTurn, isIdentityTurn, lessTurned, turnOf } from './similarity.ts';
import { BAKE_TOLERANCE, findJumps, sampledProperty } from './simplify.ts';

/** What a clip's transform becomes: only the properties the group's adjustment changes. */
export type BakedTransform = Partial<
  Pick<ClipTransform, 'opacity' | 'position' | 'scale' | 'rotation'>
>;

/** What baking needs to know about the group and the time line. */
export interface BakeEnv {
  draft: Draft;
  group: VideoGroup;
  /** The group's adjustment with single-key properties taken as constants. */
  opacity: Animated<number>;
  position: Animated<Vec2>;
  scale: Animated<number>;
  rotation: Animated<number>;
  frameMs: number;
  clockRate: number;
  rects: ReadonlyMap<string, LayoutRect>;
  /** The pivot of the whole group, every member track in. */
  pivot: PivotSampler;
  /** Video ms where the group's values jump (the end of a `hold` segment), and where its membership changes. */
  edges: {
    opacity: number[];
    position: number[];
    scale: number[];
    rotation: number[];
    membership: number[];
  };
}

export function bakeEnv(draft: Draft, group: VideoGroup): BakeEnv {
  const { adjust } = group;
  const frameMs = draft.ctx.frameMs;
  const clockRate = draft.tl.clockRate;
  const tracks = draft.tl.video.filter((track) => track.group === group.id);
  const pivot = new PivotSampler(tracks, adjust.pivot, clockRate, frameMs, draft.ctx.resolvedRects);
  const env: BakeEnv = {
    draft,
    group,
    opacity: flat(adjust.opacity),
    position: flat(adjust.position),
    scale: flat(adjust.scale),
    rotation: flat(adjust.rotation),
    frameMs,
    clockRate,
    rects: draft.ctx.resolvedRects,
    pivot,
    edges: {
      opacity: holdEdges(flat(adjust.opacity), 0),
      position: holdEdges(flat(adjust.position), 0),
      scale: holdEdges(flat(adjust.scale), 0),
      rotation: holdEdges(flat(adjust.rotation), 0),
      membership: adjust.pivot === null ? membershipEdges(pivot) : [],
    },
  };
  return env;
}

/**
 * Where the auto pivot can jump: the members' windows start and end, and the `hold` steps of the
 * members' own position and scale (their boxes, so the pivot, change in a step there).
 */
function membershipEdges(pivot: Readonly<PivotSampler>): number[] {
  const steps = pivot.windows.flatMap(({ clip }) => [
    ...holdEdges(flat(clip.transform.position), clip.start),
    ...holdEdges(flat(clip.transform.scale), clip.start),
  ]);
  return sortedDistinct([...pivot.edges, ...steps]);
}

/** Where the position the group gives its members jumps: its own values, the turn's, the pivot's. */
export function positionEdges(env: Readonly<BakeEnv>): number[] {
  const { edges } = env;
  return sortedDistinct([
    ...edges.position,
    ...edges.scale,
    ...edges.rotation,
    ...edges.membership,
  ]);
}

/** Whether the group turns or scales its members by a constant (so `M` is the same at every time). */
export function hasConstantTurn(env: Readonly<BakeEnv>): boolean {
  return env.scale.keys.length === 0 && env.rotation.keys.length === 0;
}

/** The group's similarity at `t` is the identity, whatever its position. */
function turnIsIdentityAt(env: Readonly<BakeEnv>, t: number): boolean {
  return isIdentityTurn(numberAt(env.scale, t), numberAt(env.rotation, t));
}

function centreOf(box: Readonly<{ x: number; y: number; width: number; height: number }>): Vec2 {
  return [box.x + box.width / 2, box.y + box.height / 2];
}

/** The centre of a clip's box before its own transform. */
function boxCentre(env: Readonly<BakeEnv>, clip: Readonly<VideoClip>): Vec2 {
  return centreOf(staticBox(clip, env.rects));
}

function sample<T>(
  env: Readonly<BakeEnv>,
  clip: Readonly<VideoClip>,
  window: MemberWindow,
  tolerance: number,
  value: (t: number) => number[],
  make: (sample: readonly number[]) => T,
  edges: readonly number[],
): Animated<T> {
  const name = clipName(env.draft, clip);
  const times = framesOf(window.from, window.to, env.frameMs, name);
  const values = times.map(value);
  const jumps = findJumps(times, values, sortedDistinct(edges), tolerance);
  return withinKeyLimit(sampledProperty(times, values, jumps, tolerance, clip.start, make), name);
}

/** Opacity, scale and angle: the group's value is combined with the clip's by `combine`. */
function planScalar(
  env: Readonly<BakeEnv>,
  clip: Readonly<VideoClip>,
  window: MemberWindow,
  group: Readonly<Animated<number>>,
  clipValue: Readonly<Animated<number>>,
  identity: number,
  combine: (own: number, group: number) => number,
  tolerance: number,
  groupEdges: readonly number[],
): Animated<number> | null {
  if (isConstant(group, identity)) return null;
  const own = clipValue;
  if (group.keys.length === 0) {
    return {
      value: combine(own.value, group.value),
      keys: own.keys.map((key) => ({
        id: key.id,
        at: key.at,
        value: combine(key.value, group.value),
        curve: copied(key.curve),
      })),
    };
  }
  if (own.keys.length === 0) {
    return animatedFrom(
      keysOver(group, window.from, window.to, clip.start, (value) => combine(own.value, value)),
      clipName(env.draft, clip),
    );
  }
  return sample(
    env,
    clip,
    window,
    tolerance,
    (t) => [combine(numberAt(clipValue, t - clip.start), numberAt(group, t))],
    (s) => s[0]!,
    [...groupEdges, ...holdEdges(clipValue, clip.start)],
  );
}

/** The composed position of `clip` at `t`: its own, moved by the group's similarity. */
function composedPosition(
  env: Readonly<BakeEnv>,
  clip: Readonly<VideoClip>,
  centre: Readonly<Vec2>,
  t: number,
): Vec2 {
  const own = vec2At(clip.transform.position, t - clip.start);
  const shift = vec2At(env.position, t);
  if (turnIsIdentityAt(env, t)) return plus(own, shift);
  const turn = turnOf(numberAt(env.scale, t), numberAt(env.rotation, t));
  const pivot = env.pivot.at(t);
  const turned = applyTurn(turn, [centre[0] + own[0] - pivot[0], centre[1] + own[1] - pivot[1]]);
  return [pivot[0] + shift[0] + turned[0] - centre[0], pivot[1] + shift[1] + turned[1] - centre[1]];
}

/** The pivot if it is the same at every frame of the window, else null. */
function steadyPivot(
  env: Readonly<BakeEnv>,
  clip: Readonly<VideoClip>,
  window: MemberWindow,
): Vec2 | null {
  const times = framesOf(window.from, window.to, env.frameMs, clipName(env.draft, clip));
  const first = env.pivot.at(times[0]!);
  for (const t of times) {
    const pivot = env.pivot.at(t);
    if (pivot[0] !== first[0] || pivot[1] !== first[1]) return null;
  }
  return first;
}

function mapAnimated(own: Readonly<Animated<Vec2>>, map: (value: Vec2) => Vec2): Animated<Vec2> {
  return {
    value: map(own.value),
    keys: own.keys.map((key) => ({
      id: key.id,
      at: key.at,
      value: map(key.value),
      curve: copied(key.curve),
    })),
  };
}

function planPosition(
  env: Readonly<BakeEnv>,
  clip: Readonly<VideoClip>,
  window: MemberWindow,
): Animated<Vec2> | null {
  const own = clip.transform.position;
  const group = env.position;
  const name = clipName(env.draft, clip);
  const constantTurn = hasConstantTurn(env);
  if (constantTurn && isIdentityTurn(env.scale.value, env.rotation.value)) {
    if (isConstant(group, [0, 0])) return null;
    if (group.keys.length === 0) return mapAnimated(own, (value) => plus(value, group.value));
    if (own.keys.length === 0) {
      return animatedFrom(
        keysOver(group, window.from, window.to, clip.start, (value) => plus(own.value, value)),
        name,
      );
    }
  } else if (constantTurn) {
    // M is constant: p' = M p + K with K = group position + (I − M)(pivot − box centre).
    const pivot = steadyPivot(env, clip, window);
    if (pivot !== null && (group.keys.length === 0 || own.keys.length === 0)) {
      const turn = turnOf(env.scale.value, env.rotation.value);
      const centre = boxCentre(env, clip);
      const k = lessTurned(turn, [pivot[0] - centre[0], pivot[1] - centre[1]]);
      if (group.keys.length === 0) {
        const shift = plus(group.value, k);
        return mapAnimated(own, (value) => plus(applyTurn(turn, value), shift));
      }
      const turned = plus(applyTurn(turn, own.value), k);
      return animatedFrom(
        keysOver(group, window.from, window.to, clip.start, (value) => plus(turned, value)),
        name,
      );
    }
  }
  const centre = boxCentre(env, clip);
  return sample(
    env,
    clip,
    window,
    BAKE_TOLERANCE.position,
    (t) => composedPosition(env, clip, centre, t),
    (s) => [s[0]!, s[1]!],
    [...positionEdges(env), ...holdEdges(clip.transform.position, clip.start)],
  );
}

/** The new transform values of `clip` (only the ones that change). */
export function planClip(
  env: Readonly<BakeEnv>,
  clip: Readonly<VideoClip>,
  window: MemberWindow,
): BakedTransform {
  const { transform } = clip;
  const baked: BakedTransform = {};
  const opacity = planScalar(
    env,
    clip,
    window,
    env.opacity,
    transform.opacity,
    1,
    (own, group) => own * group,
    BAKE_TOLERANCE.opacity,
    env.edges.opacity,
  );
  if (opacity !== null) baked.opacity = opacity;
  const scale = planScalar(
    env,
    clip,
    window,
    env.scale,
    transform.scale,
    1,
    (own, group) => own * group,
    BAKE_TOLERANCE.scale,
    env.edges.scale,
  );
  if (scale !== null) baked.scale = scale;
  const rotation = planScalar(
    env,
    clip,
    window,
    env.rotation,
    transform.rotation,
    0,
    (own, group) => own + group,
    BAKE_TOLERANCE.rotation,
    env.edges.rotation,
  );
  if (rotation !== null) baked.rotation = rotation;
  const position = planPosition(env, clip, window);
  if (position !== null) baked.position = position;
  return baked;
}
