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
import { SHRINK_SCALE, SHRUNK_FRAME, recentredRect, shrunkRect } from './shrink-frame.ts';

export type ShrinkableElement = Readonly<
  ElementLook & Pick<ElementClip, 'id' | 'anchor' | 'transform'>
>;

export interface ShrinkContext {
  readonly styles: StyleRegistry;
  placeOf(styleId: string): StylePlace | undefined;
  /** The box in the horizontal frame of an element that has none of its own; null when nothing says. */
  boxOf(clip: ShrinkableElement): Readonly<LayoutRect> | null;
  /** The box in the vertical frame of an element in a vertical style that has none of its own. */
  verticalBoxOf(clip: Readonly<ElementLook>): Readonly<LayoutRect> | null;
  readonly playfield: Readonly<LayoutRect>;
}

/** These fill their box but draw no size of their own in it: a smaller box is a smaller picture. */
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

/** Whether a style for vertical videos has its place over the picture that is made smaller. */
function isOverPicture(box: Readonly<LayoutRect> | null): boolean {
  return (
    box !== null &&
    box.y < SHRUNK_FRAME.y + SHRUNK_FRAME.height &&
    box.y + box.height > SHRUNK_FRAME.y
  );
}

export function shrunkElement<T extends ShrinkableElement>(
  clip: Readonly<T>,
  context: ShrinkContext,
): T {
  const { transform } = clip;
  const vertical = inVerticalStyle(clip, context.styles);
  const isClear =
    vertical.styleId === clip.styleId || !isOverPicture(context.verticalBoxOf(vertical));
  const copy: T & Pick<ElementClip, 'anchor' | 'transform'> = isClear
    ? vertical
    : (copyData(clip) as T);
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
  // Such a style lays its content out by the size of its box, with texts of a size of their own, so
  // a smaller box would be another picture.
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

/** Their picture is the whole frame, whatever their box is: the crop is of that. */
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

/** A card is laid out in the middle of the vertical frame, so one that nothing cuts needs no crop. */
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

export function shrunkPicture(transform: Readonly<ClipTransform>): ClipTransform {
  const box = transform.rect ?? REFERENCE_FRAMES.horizontal;
  return {
    ...(copyData(transform) as ClipTransform),
    rect: shrunkRect(box),
    position: shrunkOffset(transform.position),
    crop: cropToFrame(transform, box, centreOf(box)),
  };
}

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

export function shrunkScenes(scenes: Readonly<SceneLooks>, styles: StyleRegistry): SceneLooks {
  const result = copyData(scenes) as SceneLooks;
  for (const kind of SCENE_KINDS) {
    result[kind] = scenes[kind].map((look) => inVerticalStyle(look, styles));
  }
  return result;
}
