/**
 * Edits of a thumbnail design, as pure functions that return a new design: changing, adding,
 * duplicating, deleting and reordering elements, and moving and resizing them by the canvas's
 * handles. Boxes are in reference pixels of the 1280×720 canvas, rounded to whole pixels.
 */

import { THUMBNAIL_LIMITS, fitElement, newElement, newElementId } from '@ord/core';
import type {
  AddableThumbnailType,
  AssetRef,
  ImageElement,
  ThumbnailDesign,
  ThumbnailElement,
} from '@ord/core';
import type { Handle } from './handle.ts';
import type { Box } from './paint.ts';

/** The smallest an element is resized to, reference pixels. */
const MIN_SIZE = 8;
/** How far a duplicate is put from its original, reference pixels. */
const DUPLICATE_OFFSET = 24;

/** The handles each kind of element is resized by on the canvas. */
export const ELEMENT_HANDLES: Readonly<Record<ThumbnailElement['type'], readonly Handle[]>> = {
  // Corners scale the text's size; the sides change the width it wraps in.
  text: ['nw', 'ne', 'se', 'sw', 'e', 'w'],
  // Their width follows from what they show: corners scale their height.
  badge: ['nw', 'ne', 'se', 'sw'],
  mods: ['nw', 'ne', 'se', 'sw'],
  image: ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'],
  rect: ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'],
};

export function findElement(
  design: Readonly<ThumbnailDesign>,
  id: string | null,
): ThumbnailElement | undefined {
  return id === null ? undefined : design.layers.find((element) => element.id === id);
}

/**
 * `design` with the element `id` changed by `change` (or replaced by it), kept within the
 * design's limits (every edit goes through here, so that the editor never makes a design the
 * check refuses).
 */
export function updateElement(
  design: Readonly<ThumbnailDesign>,
  id: string,
  change: Partial<ThumbnailElement> | ThumbnailElement,
): ThumbnailDesign {
  return {
    ...design,
    layers: design.layers.map((element) =>
      element.id === id
        ? fitElement<ThumbnailElement>({ ...element, ...change } as ThumbnailElement)
        : element,
    ),
  };
}

/** Whether `design` has room for another element. */
export function hasRoom(design: Readonly<ThumbnailDesign>): boolean {
  return design.layers.length < THUMBNAIL_LIMITS.layers;
}

/** `design` with a new element of `type` on top, and its id; null when it has no room. */
export function addElement(
  design: Readonly<ThumbnailDesign>,
  type: AddableThumbnailType,
  name: string,
): { design: ThumbnailDesign; id: string } | null {
  if (!hasRoom(design)) return null;
  const id = newElementId(design);
  return { design: { ...design, layers: [...design.layers, newElement(type, id, name)] }, id };
}

/** A name for a new element of a kind called `kind`: "Text 2" when there is a "Text 1". */
export function newName(design: Readonly<ThumbnailDesign>, kind: string): string {
  const taken = new Set(design.layers.map((element) => element.name));
  let number = 1;
  while (taken.has(`${kind} ${number}`)) number++;
  return `${kind} ${number}`;
}

/** The size a frame of the video is put on a thumbnail at, reference pixels. */
const FRAME_SIZE = { w: 480, h: 270 };

/** The change that shows `picture`, a picture of the project, in `element`: a square one is made as wide as a frame. */
export function withPicture(
  element: Readonly<{ w: number; h: number }>,
  picture: AssetRef,
): Partial<ImageElement> {
  return { source: picture, ...(element.w === element.h ? FRAME_SIZE : {}) };
}

/** `design` with `picture`, a picture of the project, as a new layer on top, and its id; null when it has no room. */
export function addPicture(
  design: Readonly<ThumbnailDesign>,
  picture: AssetRef,
): { design: ThumbnailDesign; id: string } | null {
  const added = addElement(design, 'image', newName(design, 'Image'));
  if (added === null) return null;
  const box = { x: 760, y: 300, ...FRAME_SIZE };
  const change: Partial<ImageElement> = { ...box, source: picture, shape: 'rounded', border: 6 };
  return { design: updateElement(added.design, added.id, change), id: added.id };
}

/**
 * `design` with a copy of the element `id` just above it, a little down and right, and its id;
 * null when the design has no room.
 */
export function duplicateElement(
  design: Readonly<ThumbnailDesign>,
  id: string,
): { design: ThumbnailDesign; id: string } | null {
  const index = design.layers.findIndex((element) => element.id === id);
  const original = design.layers[index];
  if (original === undefined || !hasRoom(design)) return null;
  const copy = fitElement<ThumbnailElement>({
    ...structuredClone(original),
    id: newElementId(design),
    name: `${original.name} copy`,
    x: original.x + DUPLICATE_OFFSET,
    y: original.y + DUPLICATE_OFFSET,
  });
  const layers = [...design.layers];
  layers.splice(index + 1, 0, copy);
  return { design: { ...design, layers }, id: copy.id };
}

export function deleteElement(design: Readonly<ThumbnailDesign>, id: string): ThumbnailDesign {
  return { ...design, layers: design.layers.filter((element) => element.id !== id) };
}

/** `design` with the layer `id` moved to `index` of the back-to-front order. */
export function moveInOrder(
  design: Readonly<ThumbnailDesign>,
  id: string,
  index: number,
): ThumbnailDesign {
  const element = findElement(design, id);
  if (element === undefined) return design;
  const rest = design.layers.filter((entry) => entry.id !== id);
  rest.splice(Math.max(0, Math.min(rest.length, index)), 0, element);
  return { ...design, layers: rest };
}

/** `box` moved by `dx`, `dy`. */
export function moveBox(box: Box, dx: number, dy: number): Box {
  return { x: Math.round(box.x + dx), y: Math.round(box.y + dy), w: box.w, h: box.h };
}

/**
 * The change resizing `element` (drawn as `drawn`) by `handle` by `dx`, `dy` makes:
 * - text: the sides change the width it wraps in; the corners scale its size with its width;
 * - badges and mods: the corners scale their height (their width follows);
 * - pictures and rectangles: the box, each way; a corner keeps the proportions with `keepShape`.
 * The opposite side or corner stays in place.
 */
export function resizeElement(
  element: Readonly<ThumbnailElement>,
  drawn: Box,
  handle: Handle,
  dx: number,
  dy: number,
  keepShape: boolean,
): Partial<ThumbnailElement> {
  const west = handle.includes('w');
  const east = handle.includes('e');
  const north = handle.startsWith('n');
  const south = handle.startsWith('s');
  const corner = (west || east) && (north || south);
  if (element.type === 'text') {
    if (!corner) {
      const w = Math.max(40, Math.round(element.w + (east ? dx : -dx)));
      return { w, x: west ? element.x + element.w - w : element.x };
    }
    const factor = Math.max(0.15, (element.w + (east ? dx : -dx)) / element.w);
    const w = Math.round(element.w * factor);
    const size = Math.min(400, Math.max(4, Math.round(element.style.size * factor)));
    return {
      w,
      x: west ? element.x + element.w - w : element.x,
      y: north ? Math.round(element.y + drawn.h - drawn.h * factor) : element.y,
      style: { ...element.style, size },
    };
  }
  if (element.type === 'badge' || element.type === 'mods') {
    const factor = Math.max(0.3, (element.h + (south ? dy : -dy)) / element.h);
    const h = Math.max(MIN_SIZE, Math.round(element.h * factor));
    return {
      h,
      x: west
        ? Math.round(drawn.x + drawn.w - drawn.w * factor) - (drawn.x - element.x)
        : element.x,
      y: north ? element.y + element.h - h : element.y,
    };
  }
  let w = element.w + (east ? dx : west ? -dx : 0);
  let h = element.h + (south ? dy : north ? -dy : 0);
  if (corner && keepShape) {
    const factor = Math.max(w / element.w, h / element.h);
    w = element.w * factor;
    h = element.h * factor;
  }
  w = Math.max(MIN_SIZE, Math.round(w));
  h = Math.max(MIN_SIZE, Math.round(h));
  return {
    w,
    h,
    x: west ? element.x + element.w - w : element.x,
    y: north ? element.y + element.h - h : element.y,
  };
}
