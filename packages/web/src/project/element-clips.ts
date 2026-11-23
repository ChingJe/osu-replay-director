/**
 * What the studio asks of the element clips of a time line besides editing them: which element
 * types the video has no clip of (what the Elements tab offers to add), and the box a picture or
 * video of a given shape is put in.
 */

import { ELEMENT_TYPES, ELEMENT_TYPE_INFO, REFERENCE_FRAME } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClipType } from '@ord/core/edit';
import { currentStyles } from '../render/pack/installed-packs.ts';

/**
 * The element types the library offers to add: those the application draws (a type has a style)
 * that the time line has no clip of, in the order of the types. Text, and the pictures and
 * videos of the user (put from the Media tab), are added another way.
 */
export function addableTypes(timeline: Readonly<EditTimeline>): ElementClipType[] {
  const present = new Set(elementClipsOf(timeline).map((clip) => clip.type));
  return ELEMENT_TYPES.filter(
    (type): type is ElementClipType =>
      type !== 'playfield' &&
      !ELEMENT_TYPE_INFO[type].userAdded &&
      currentStyles().defaultOf(type) !== null &&
      !present.has(type),
  );
}

/** The shortest side of the box of an added picture or video, reference pixels. */
const MIN_ADDED_SIDE = 16;

/** Where a new picture or video goes, reference pixels: about the middle of the frame. */
const ADDED_RECT: Readonly<LayoutRect> = { x: 800, y: 450, width: 320, height: 180 };

/** A rectangle rounded to hundredths, as edits store it (no long fractions in saved projects). */
function roundRect(rect: Readonly<LayoutRect>): LayoutRect {
  const round = (value: number): number => Math.round(value * 100) / 100;
  return {
    x: round(rect.x),
    y: round(rect.y),
    width: round(rect.width),
    height: round(rect.height),
  };
}

/**
 * The box of an added picture or video of a file of `shape`: the area and the centre of the
 * default box, the shape of the file, and no larger than the frame. A file whose size is not
 * known (null) gets the default box.
 */
export function addedBox(shape: Readonly<{ width: number; height: number }> | null): LayoutRect {
  const base = ADDED_RECT;
  if (shape === null || !(shape.width > 0) || !(shape.height > 0)) return { ...base };
  const aspect = shape.width / shape.height;
  const area = base.width * base.height;
  let width = Math.sqrt(area * aspect);
  let height = width / aspect;
  const shrink = Math.min(1, REFERENCE_FRAME.width / width, REFERENCE_FRAME.height / height);
  // Within the frame, and never thinner than a box can be picked up by.
  width = Math.max(MIN_ADDED_SIDE, width * shrink);
  height = Math.max(MIN_ADDED_SIDE, height * shrink);
  return roundRect({
    x: base.x + base.width / 2 - width / 2,
    y: base.y + base.height / 2 - height / 2,
    width,
    height,
  });
}
