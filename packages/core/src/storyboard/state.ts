/**
 * What a storyboard object looks like at a time: where it is, how it is turned and scaled, its
 * colour and opacity, and which frame of an animation shows. The rules are those of osu!lazer's
 * `DrawableStoryboardSprite` and `DrawableStoryboardAnimation` (MIT license; see
 * THIRD_PARTY_NOTICES.md).
 */

import { PROPERTY_INDEX } from './types.ts';
import type { SpriteState, StoryboardObject } from './types.ts';
import { propertyValue } from './timeline.ts';

/** A sprite fainter than this is not drawn (osu!framework's visibility cutoff). */
const VISIBILITY_CUTOFF = Math.fround(0.0001);

export function createSpriteState(): SpriteState {
  return {
    present: false,
    x: 0,
    y: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    originX: 0.5,
    originY: 0.5,
    red: 1,
    green: 1,
    blue: 1,
    alpha: 1,
    additive: false,
    frame: 0,
  };
}

const scratch = new Float64Array(3);

/** The value of a one-number property, or `fallback` when the object has no command for it. */
function single(object: StoryboardObject, index: number, time: number, fallback: number): number {
  return propertyValue(object, index, time, scratch) ? scratch[0]! : fallback;
}

/** The frame an animation shows `time` ms into its life (osu!framework's `TextureAnimation`). */
function animationFrame(object: StoryboardObject, time: number): number {
  const frames = object.frames;
  if (frames === null || frames.count <= 0) return -1;
  if (!(frames.delay > 0)) return 0;
  let position = time - object.earliestTransformTime;
  if (position < 0) return 0;
  const total = frames.delay * frames.count;
  if (!frames.loopOnce) position %= total;
  return Math.min(frames.count - 1, Math.floor(position / frames.delay));
}

/**
 * Fills `out` with the state of `object` at `time`. `present` is false before the object's
 * life, after it, and while it is too faint or has no place to be drawn at.
 */
export function spriteStateAt(
  object: StoryboardObject,
  time: number,
  out: SpriteState,
): SpriteState {
  const alive = object.drawable && time >= object.startTime && time < object.endTimeForDisplay;
  out.present = false;
  if (!alive) return out;

  const x = single(object, PROPERTY_INDEX.x, time, object.x);
  const y = single(object, PROPERTY_INDEX.y, time, object.y);
  let alpha = single(object, PROPERTY_INDEX.alpha, time, 1);
  // Stable shows nothing when an opacity goes above 1, and storyboards use it to flicker: the
  // part above a whole one is what is left.
  if (alpha > 1) alpha %= 1;

  const scale = single(object, PROPERTY_INDEX.scale, time, 1);
  let vectorX = 1;
  let vectorY = 1;
  if (propertyValue(object, PROPERTY_INDEX.vectorScale, time, scratch)) {
    vectorX = scratch[0]!;
    vectorY = scratch[1]!;
  }
  const flipH = single(object, PROPERTY_INDEX.flipH, time, 0) !== 0;
  const flipV = single(object, PROPERTY_INDEX.flipV, time, 0) !== 0;

  out.x = x;
  out.y = y;
  out.alpha = alpha;
  out.rotation = single(object, PROPERTY_INDEX.rotation, time, 0);
  out.scaleX = Math.fround((flipH ? -scale : scale) * vectorX);
  out.scaleY = Math.fround((flipV ? -scale : scale) * vectorY);
  // A flip or a negative scale mirrors the picture about the position, so the origin moves to the
  // other side: the picture then covers the same box, mirrored. Both at once cancel.
  const mirrorX = flipH !== vectorX < 0;
  const mirrorY = flipV !== vectorY < 0;
  out.originX = mirrorX && object.origin.x !== 0.5 ? 1 - object.origin.x : object.origin.x;
  out.originY = mirrorY && object.origin.y !== 0.5 ? 1 - object.origin.y : object.origin.y;
  if (propertyValue(object, PROPERTY_INDEX.colour, time, scratch)) {
    out.red = scratch[0]!;
    out.green = scratch[1]!;
    out.blue = scratch[2]!;
  } else {
    out.red = 1;
    out.green = 1;
    out.blue = 1;
  }
  out.additive = single(object, PROPERTY_INDEX.blend, time, 0) !== 0;
  out.frame = animationFrame(object, time);
  out.present =
    alpha > VISIBILITY_CUTOFF &&
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    Number.isFinite(out.scaleX) &&
    // A scale of 0 across or down leaves nothing to draw.
    out.scaleX !== 0 &&
    out.scaleY !== 0 &&
    // An animation without frames draws nothing.
    (object.kind !== 'animation' || out.frame >= 0);
  return out;
}
