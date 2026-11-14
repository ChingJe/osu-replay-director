/**
 * Where a layer is drawn: a clip's own transform at its time, and its fades.
 */

import type { VideoClip } from '../edit-timeline.ts';
import type { Placement } from '../frame-plan.ts';
import { cropAt, numberAt, vec2At } from '../keyframes.ts';
import { clipFade } from './fade.ts';

/**
 * The placement of `clip` at video time `t` (its own keyframes at `t − start`) and the clip's
 * fades; a clip without fades keeps its opacity as it is.
 */
export function placementOf(clip: Readonly<VideoClip>, clockRate: number, t: number): Placement {
  const { transform } = clip;
  const rel = t - clip.start;
  let opacity = numberAt(transform.opacity, rel);
  const fade = clipFade(clip, clockRate, t);
  if (fade !== 1) opacity *= fade;
  return {
    rect: transform.rect === null ? null : { ...transform.rect },
    position: vec2At(transform.position, rel),
    scale: numberAt(transform.scale, rel),
    rotation: numberAt(transform.rotation, rel),
    opacity,
    crop: cropAt(transform.crop, rel),
  };
}
