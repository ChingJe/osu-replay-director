/** The transform of one clip of a horizontal video in a vertical one, by how the clip is drawn. */

import { REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { LayoutRect, StylePlace } from '../styles/reference-frame.ts';
import { resolveOptions } from '../styles/option-schema.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { verticalStyleOf } from '../styles/style-shape.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import type { SceneChoice, SceneLooks } from '../style-packs/scene-styles.ts';
import { copyData } from '../field-checks.ts';
import type { Animated, ClipTransform, ElementClip, Vec2 } from './edit-timeline.ts';
import type { ElementLook } from './element-look.ts';
import { TRANSFORM_LIMITS } from './limits.ts';
import { cropOfWholeFrame, cropToFrame } from './shrink-crop.ts';
import { SHRINK_SCALE, recentredRect, shrunkRect } from './shrink-frame.ts';

/** What of an element clip, or a saved one, its place in the vertical video is worked out from. */
export type ShrinkableElement = Readonly<
  ElementLook & Pick<ElementClip, 'id' | 'anchor' | 'transform'>
>;

/** What of the drawing putting a horizontal layout in a vertical video needs to know. */
export interface ShrinkContext {
  readonly styles: StyleRegistry;
  placeOf(styleId: string): StylePlace | undefined;
  /**
   * The box in the horizontal frame of an element that has none of its own; null when nothing says
   * (it then has none in the vertical video either).
   */
  boxOf(clip: ShrinkableElement): Readonly<LayoutRect> | null;
  /** Where the horizontal frame has the playfield of a clip with no box of its own. */
  readonly playfield: Readonly<LayoutRect>;
}

/** The styles that fill their box and draw no size of their own in it: a smaller box is a smaller picture. */
const ONLY_THEIR_BOX: readonly string[] = ['builtin:image.plain', 'builtin:video.plain'];

function shrunkOffset({ value, keys }: Readonly<Animated<Vec2>>): Animated<Vec2> {
  const smaller = ([x, y]: Readonly<Vec2>): Vec2 => [x * SHRINK_SCALE, y * SHRINK_SCALE];
  return {
    value: smaller(value),
    keys: keys.map((key) => ({ ...key, value: smaller(key.value) })),
  };
}

function shrunkScale({ value, keys }: Readonly<Animated<number>>): Animated<number> {
  const smaller = (scale: number): number =>
    Math.max(TRANSFORM_LIMITS.scale.min, scale * SHRINK_SCALE);
  return {
    value: smaller(value),
    keys: keys.map((key) => ({ ...key, value: smaller(key.value) })),
  };
}

const centreOf = (rect: Readonly<LayoutRect>): Vec2 => [
  rect.x + rect.width / 2,
  rect.y + rect.height / 2,
];

/**
 * An element clip (or a saved one) of a horizontal video as a vertical one has it: its box smaller
 * and in the middle, what the frame's edges cut off cut off it, and anchored to the centre. A
 * style that fills its box lays its content out by the box's size, with texts of a size of their
 * own: it keeps the box and is scaled instead, so that its content stays the same. Where its
 * style's group has a vertical style it is drawn in that, at the place of that style.
 */
export function shrunkElement<T extends ShrinkableElement>(
  clip: Readonly<T>,
  context: ShrinkContext,
): T {
  const { transform } = clip;
  const copy: T & Pick<ElementClip, 'anchor' | 'transform'> = inVerticalStyle(clip, context.styles);
  copy.anchor = 'center';
  const position = shrunkOffset(transform.position);
  if (copy.styleId !== clip.styleId) {
    copy.transform = { ...copy.transform, rect: null, position };
    return copy;
  }
  const box = transform.rect ?? context.boxOf(clip);
  if (box === null) {
    copy.transform = { ...copy.transform, position };
    return copy;
  }
  const fills =
    context.placeOf(clip.styleId)?.placement === 'fill' && !ONLY_THEIR_BOX.includes(clip.styleId);
  copy.transform = {
    ...copy.transform,
    rect: fills ? recentredRect(box) : shrunkRect(box),
    position,
    scale: fills ? shrunkScale(transform.scale) : copy.transform.scale,
    crop: cropToFrame(transform, box, centreOf(box)),
  };
  return copy;
}

/**
 * The transform of a play or a failure effect: their picture is the whole frame, so it is cut to
 * where the horizontal frame is at all times.
 */
export function shrunkPlay(
  transform: Readonly<ClipTransform>,
  playfield: Readonly<LayoutRect>,
): ClipTransform {
  const box = transform.rect ?? playfield;
  return {
    ...(copyData(transform) as ClipTransform),
    rect: shrunkRect(box),
    position: shrunkOffset(transform.position),
    crop: cropOfWholeFrame(cropToFrame(transform, REFERENCE_FRAMES.horizontal, centreOf(box))),
  };
}

/**
 * The transform of a card that is still drawn in its horizontal style, which is laid out in the
 * middle of the vertical frame: cut only where it was, or where it leaves the horizontal frame.
 */
export function shrunkCard(transform: Readonly<ClipTransform>): ClipTransform {
  const frame = REFERENCE_FRAMES.horizontal;
  const crop = cropToFrame(transform, frame, centreOf(frame));
  const whole =
    crop.keys.length === 0 && crop.value.every((side) => side === 0)
      ? crop
      : cropOfWholeFrame(crop);
  return {
    ...(copyData(transform) as ClipTransform),
    rect: null,
    position: shrunkOffset(transform.position),
    crop: whole,
  };
}

/**
 * The transform of a background or a storyboard: the whole frame of theirs gets a box, in which
 * they are drawn and to which they are cut.
 */
export function shrunkPicture(transform: Readonly<ClipTransform>): ClipTransform {
  const box = transform.rect ?? REFERENCE_FRAMES.horizontal;
  return {
    ...(copyData(transform) as ClipTransform),
    rect: shrunkRect(box),
    position: shrunkOffset(transform.position),
    crop: cropToFrame(transform, box, centreOf(box)),
  };
}

/** `clip` in the vertical style of its style's group, with the options both have; a copy as it is when there is none. */
export function inVerticalStyle<T extends Pick<SceneChoice, 'styleId' | 'options'>>(
  clip: Readonly<T>,
  styles: StyleRegistry,
): T {
  const copy = copyData(clip) as T;
  const vertical = verticalStyleOf(styles, clip.styleId);
  if (vertical !== null) {
    copy.styleId = vertical.id;
    copy.options = resolveOptions(vertical.options, clip.options).values;
  }
  return copy;
}

/** A layout preset's looks of the cards for a vertical project (see `inVerticalStyle`). */
export function shrunkScenes(scenes: Readonly<SceneLooks>, styles: StyleRegistry): SceneLooks {
  const result = copyData(scenes) as SceneLooks;
  for (const kind of SCENE_KINDS) {
    result[kind] = scenes[kind].map((look) => inVerticalStyle(look, styles));
  }
  return result;
}
