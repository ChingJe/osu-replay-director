/**
 * Where a layer is drawn: a clip's own transform at its time, and the similarity of its group's
 * adjustment (position, scale and rotation about the group's pivot) that is applied after it.
 */

import type { Vec2, VideoClip, VideoGroup } from '../edit-timeline.ts';
import type { Placement } from '../frame-plan.ts';
import { cropAt, numberAt, vec2At } from '../keyframes.ts';
import { clipFade } from './fade.ts';

/** A video group's adjustment at one instant of the video. */
export interface GroupFrame {
  /** Multiplies every member's opacity; 1 when not adjusted. */
  opacity: number;
  /** The similarity, or null when position, scale and rotation are at their defaults. */
  similarity: { position: Vec2; scale: number; rotation: number } | null;
}

/** The adjustment of `group` at video time `t` (absolute: a group has no start of its own). */
export function groupFrameAt(group: Readonly<VideoGroup>, t: number): GroupFrame {
  const { adjust } = group;
  const position = vec2At(adjust.position, t);
  const scale = numberAt(adjust.scale, t);
  const rotation = numberAt(adjust.rotation, t);
  const identity = position[0] === 0 && position[1] === 0 && scale === 1 && rotation === 0;
  return {
    opacity: numberAt(adjust.opacity, t),
    similarity: identity ? null : { position, scale, rotation },
  };
}

/**
 * The placement of `clip` at video time `t` (its own keyframes at `t − start`), in `group`'s
 * adjustment `frame` when it is in one, and the clip's fades. `pivot` is asked for only when the
 * similarity is not the identity. A clip outside any group, or in a group that does nothing,
 * gets `group: null`; a clip without fades keeps its opacity as it is.
 */
export function placementOf(
  clip: Readonly<VideoClip>,
  clockRate: number,
  t: number,
  frame: Readonly<GroupFrame> | null,
  pivot: () => Vec2,
): Placement {
  const { transform } = clip;
  const rel = t - clip.start;
  let opacity = numberAt(transform.opacity, rel);
  if (frame !== null && frame.opacity !== 1) opacity *= frame.opacity;
  const fade = clipFade(clip, clockRate, t);
  if (fade !== 1) opacity *= fade;
  return {
    rect: transform.rect === null ? null : { ...transform.rect },
    position: vec2At(transform.position, rel),
    scale: numberAt(transform.scale, rel),
    rotation: numberAt(transform.rotation, rel),
    opacity,
    crop: cropAt(transform.crop, rel),
    group:
      frame === null || frame.similarity === null
        ? null
        : {
            pivot: pivot(),
            ...frame.similarity,
            position: [...frame.similarity.position],
          },
  };
}

/** A copy that shares nothing with `placement`, for a layer drawn at the same place as another. */
export function copyPlacement(placement: Readonly<Placement>): Placement {
  return {
    ...placement,
    rect: placement.rect === null ? null : { ...placement.rect },
    position: [...placement.position],
    crop: [...placement.crop],
    group:
      placement.group === null
        ? null
        : {
            ...placement.group,
            pivot: [...placement.group.pivot],
            position: [...placement.group.position],
          },
  };
}
