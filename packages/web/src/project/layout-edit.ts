/**
 * The studio's edits of a layout, as pure functions: moving, resizing and turning an element's
 * box, and changing its style, options, scenes, visibility, lock, name and place in the order.
 * Each returns a new layout and leaves the one given as it was, so that the studio keeps every
 * step for undo. Boxes are in the 1920x1080 reference frame of layouts.
 */

import {
  BUILTIN_ELEMENTS,
  ELEMENT_TYPES,
  ELEMENT_TYPE_INFO,
  MAX_ADDED_ELEMENTS,
  MAX_ELEMENT_NAME,
  REFERENCE_FRAME,
  defaultOptions,
  isLeaderboardFilterKey,
  placedBuiltin,
} from '@ord/core';
import type {
  ElementType,
  LayoutRect,
  OptionValue,
  PlacedElement,
  VideoLayout,
  VideoScene,
} from '@ord/core';
import { currentStyles } from '../render/pack/installed-packs.ts';

/** A handle of the selection box: a corner or the middle of an edge. */
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

/** `degrees` brought into -180 (excluded) to 180. */
export function normalizeDegrees(degrees: number): number {
  let result = degrees % 360;
  if (result > 180) result -= 360;
  if (result <= -180) result += 360;
  return result === 0 ? 0 : result;
}

/** The element `id` of `layout`, or throws (the studio only edits elements it shows). */
export function elementOf(layout: Readonly<VideoLayout>, id: string): PlacedElement {
  const element = layout.elements.find((candidate) => candidate.id === id);
  if (element === undefined) throw new Error(`No element "${id}" in the layout.`);
  return element;
}

/** `layout` with the element `id` changed by `change` (a copy; the rest shared). */
export function updateElement(
  layout: Readonly<VideoLayout>,
  id: string,
  change: Partial<Omit<PlacedElement, 'id' | 'type'>>,
): VideoLayout {
  elementOf(layout, id);
  return {
    elements: layout.elements.map((element) =>
      element.id === id ? { ...element, ...change } : element,
    ),
  };
}

/** Whether an element can be turned (the playfield cannot). */
export function canRotate(element: Readonly<PlacedElement>): boolean {
  return element.type !== 'playfield';
}

/** Whether an element can be hidden (the playfield cannot). */
export function canHide(element: Readonly<PlacedElement>): boolean {
  return element.type !== 'playfield';
}

/**
 * `rect` at `size`, keeping the point it is anchored by: in each direction its near edge when it
 * is in the first or last third of the reference frame, otherwise its middle (as elements keep
 * their distance from the nearest edge or the centre on frames of other shapes).
 */
export function resizedInPlace(
  rect: Readonly<LayoutRect>,
  size: { readonly width: number; readonly height: number },
): LayoutRect {
  const place = (start: number, length: number, next: number, frame: number): number => {
    const middle = start + length / 2;
    if (middle < frame / 3) return start;
    if (middle > (frame * 2) / 3) return start + length - next;
    return middle - next / 2;
  };
  return {
    x: place(rect.x, rect.width, size.width, REFERENCE_FRAME.width),
    y: place(rect.y, rect.height, size.height, REFERENCE_FRAME.height),
    width: size.width,
    height: size.height,
  };
}

/**
 * `layout` with the element `id` drawn in the style `styleId`, its options at the new style's
 * defaults (a leaderboard keeps its order and mods filter when the style changes: the leaderboards
 * of a project share them). Its box: kept (`keep`), the new style's own place (`own`), or resized to a size given
 * where it is (see {@link resizedInPlace}; an element at its style's own place goes to the new
 * style's).
 */
export function setStyle(
  layout: Readonly<VideoLayout>,
  id: string,
  styleId: string,
  box: 'keep' | 'own' | { readonly width: number; readonly height: number },
): VideoLayout {
  const style = currentStyles().get(styleId);
  const element = elementOf(layout, id);
  if (style === undefined || style.type !== element.type) {
    throw new Error(`Style ${styleId} is not one of a ${element.type}.`);
  }
  const rect =
    box === 'keep'
      ? element.rect
      : box === 'own' || element.rect === null
        ? null
        : resizedInPlace(element.rect, box);
  const options: Record<string, OptionValue> = defaultOptions(style.options);
  // The order and the mods filter are data, not look: they stay whatever the style does,
  // choosing the same style again, "Reset options" and importing the same pack again included.
  if (element.type === 'leaderboard') {
    for (const spec of style.options) {
      const kept = element.options[spec.key];
      if ((spec.key === 'order' || isLeaderboardFilterKey(spec.key)) && kept !== undefined) {
        options[spec.key] = kept;
      }
    }
  }
  return updateElement(layout, id, { styleId, options, rect });
}

/** `layout` with option `key` of the element `id` set to `value`. */
export function setOption(
  layout: Readonly<VideoLayout>,
  id: string,
  key: string,
  value: OptionValue,
): VideoLayout {
  const element = elementOf(layout, id);
  return updateElement(layout, id, { options: { ...element.options, [key]: value } });
}

/**
 * `layout` with the element `id` shown in `scene` or not; an element keeps at least one scene,
 * and only those its type allows.
 */
export function toggleScene(
  layout: Readonly<VideoLayout>,
  id: string,
  scene: VideoScene,
): VideoLayout {
  const element = elementOf(layout, id);
  if (!ELEMENT_TYPE_INFO[element.type].scenes.includes(scene)) return { ...layout };
  const has = element.scenes.includes(scene);
  if (has && element.scenes.length === 1) return { ...layout };
  const scenes = has
    ? element.scenes.filter((entry) => entry !== scene)
    : ELEMENT_TYPE_INFO[element.type].scenes.filter(
        (entry) => entry === scene || element.scenes.includes(entry),
      );
  return updateElement(layout, id, { scenes });
}

/** `layout` with the element `id` renamed (an empty name goes back to the type's). */
export function renameElement(
  layout: Readonly<VideoLayout>,
  id: string,
  name: string,
): VideoLayout {
  const trimmed = name.trim().slice(0, MAX_ELEMENT_NAME);
  return updateElement(layout, id, { name: trimmed === '' ? null : trimmed });
}

/** The name the studio shows for an element: its own, or its type's. */
export function elementName(element: Readonly<PlacedElement>): string {
  return element.name ?? ELEMENT_TYPE_INFO[element.type].name;
}

/**
 * The element `id` as it is by default: a built-in element as the default layout has it (shown),
 * any other in its style's defaults at its style's own place. Its scenes, name and lock stay.
 */
export function resetElement(layout: Readonly<VideoLayout>, id: string): VideoLayout {
  const element = elementOf(layout, id);
  const builtin = BUILTIN_ELEMENTS.find(
    (candidate) => candidate.id === id && candidate.type === element.type,
  );
  if (builtin !== undefined) {
    const fresh = placedBuiltin(builtin);
    return updateElement(layout, id, {
      styleId: fresh.styleId,
      options: fresh.options,
      rect: fresh.rect,
      rotation: 0,
      opacity: 1,
      visible: true,
    });
  }
  const style = currentStyles().get(element.styleId);
  return updateElement(layout, id, {
    options: style === undefined ? {} : defaultOptions(style.options),
    rect: null,
    rotation: 0,
    opacity: 1,
    visible: true,
  });
}

/** The built-in elements `layout` does not show: hidden, or not in it at all. */
export function addableBuiltins(layout: Readonly<VideoLayout>): string[] {
  return BUILTIN_ELEMENTS.filter((builtin) => {
    const element = layout.elements.find((candidate) => candidate.id === builtin.id);
    return element === undefined || !element.visible;
  }).map((builtin) => builtin.id);
}

/**
 * The element types that have a style but no built-in element (the map info bar) and that
 * `layout` does not show in the gameplay (hidden, only in other scenes, or not in it at all):
 * what the library offers to add besides the built-in elements. The custom types (text,
 * pictures…) are added another way.
 */
export function addableTypes(layout: Readonly<VideoLayout>): ElementType[] {
  return ELEMENT_TYPES.filter(
    (type) =>
      !ELEMENT_TYPE_INFO[type].userAdded &&
      currentStyles().defaultOf(type) !== null &&
      !BUILTIN_ELEMENTS.some((builtin) => builtin.type === type) &&
      !layout.elements.some(
        (element) =>
          element.type === type && element.visible && element.scenes.includes('gameplay'),
      ),
  );
}

/** One row of the library's list of elements that are not in the video: one per element type. */
export type AddableRow =
  /** A default element of the layout that is hidden or gone: pressing the row puts it back. */
  | { kind: 'builtin'; type: ElementType; id: string; styleId: string }
  /** A type with no default element: pressing the row shows or adds one in the type's default style. */
  | { kind: 'type'; type: ElementType; styleId: string };

/**
 * What the library offers to put in the video, one row for each element type and never two for
 * one type, and none for a type the video already shows: the type's default element when
 * `layout` lacks it (the one in the type's default
 * style first, then any other the layout lacks, such as the skin's own), else, for a type with no
 * default element, a new one. Each row carries the style the element will have.
 */
export function addableRows(layout: Readonly<VideoLayout>): AddableRow[] {
  const missing = new Set(addableBuiltins(layout));
  const shown = (type: string): boolean =>
    layout.elements.some(
      (element) => element.type === type && element.visible && element.scenes.includes('gameplay'),
    );
  const rows: AddableRow[] = [];
  const seen = new Set<string>();
  for (const candidate of BUILTIN_ELEMENTS) {
    const type = candidate.type as ElementType;
    if (seen.has(type) || !missing.has(candidate.id) || shown(type)) continue;
    seen.add(type);
    const gone = BUILTIN_ELEMENTS.filter((other) => other.type === type && missing.has(other.id));
    const defaultStyle = ELEMENT_TYPE_INFO[type].defaultStyle;
    const chosen = gone.find((other) => other.styleId === defaultStyle) ?? gone[0]!;
    rows.push({ kind: 'builtin', type, id: chosen.id, styleId: chosen.styleId });
  }
  for (const type of addableTypes(layout)) {
    rows.push({ kind: 'type', type, styleId: ELEMENT_TYPE_INFO[type].defaultStyle });
  }
  return rows;
}

/**
 * `layout` with an element of `type` shown in the gameplay: one already there (hidden, or only in
 * other scenes) is shown where it is, in the gameplay too; otherwise one is added on top, in the
 * type's default style at its own place, its id the type's name (with a number after it if that
 * is taken). The element's id is returned with the layout.
 */
export function addElementOfType(
  layout: Readonly<VideoLayout>,
  type: ElementType,
): { layout: VideoLayout; id: string } {
  const hidden = layout.elements.find((element) => element.type === type);
  if (hidden !== undefined) {
    const scenes: VideoScene[] = hidden.scenes.includes('gameplay')
      ? hidden.scenes
      : ['gameplay', ...hidden.scenes];
    return { layout: updateElement(layout, hidden.id, { visible: true, scenes }), id: hidden.id };
  }
  const style = currentStyles().defaultOf(type);
  if (style === null) throw new Error(`No style draws a ${type}.`);
  const taken = new Set(layout.elements.map((element) => element.id));
  let id: string = type;
  for (let n = 2; taken.has(id); n++) id = `${type}-${n}`;
  const element: PlacedElement = {
    id,
    type,
    styleId: style.id,
    options: defaultOptions(style.options),
    rect: null,
    anchor: 'auto',
    rotation: 0,
    opacity: 1,
    locked: false,
    name: null,
    visible: true,
    scenes: ['gameplay'],
  };
  return { layout: { elements: [...layout.elements, element] }, id };
}

/**
 * `layout` with the built-in element `id` shown: a hidden one is shown where it is, a missing one
 * added at its defaults on top of the others (an element of the same type with another id may
 * already be there; both are kept).
 */
export function addBuiltin(layout: Readonly<VideoLayout>, id: string): VideoLayout {
  const existing = layout.elements.find((candidate) => candidate.id === id);
  if (existing !== undefined) return updateElement(layout, id, { visible: true });
  const builtin = BUILTIN_ELEMENTS.find((candidate) => candidate.id === id);
  if (builtin === undefined) throw new Error(`No built-in element "${id}".`);
  return { elements: [...layout.elements, { ...placedBuiltin(builtin), visible: true }] };
}

/** A rectangle rounded to hundredths, as edits store it (no long fractions in saved layouts). */
export function roundRect(rect: Readonly<LayoutRect>): LayoutRect {
  const round = (value: number): number => Math.round(value * 100) / 100;
  return {
    x: round(rect.x),
    y: round(rect.y),
    width: round(rect.width),
    height: round(rect.height),
  };
}

/** The kinds of element the user adds: text from the Elements tab, pictures and videos from files. */
const ADDED_TYPES = ['text', 'image', 'video'] as const;
export type AddedType = (typeof ADDED_TYPES)[number];

/** The shortest side of the box of an added picture or video, reference pixels. */
const MIN_ADDED_SIDE = 16;

/** Where a new element of each kind goes, reference pixels: about the middle of the frame. */
const ADDED_RECTS: Readonly<Record<AddedType, LayoutRect>> = {
  text: { x: 760, y: 480, width: 400, height: 60 },
  image: { x: 800, y: 450, width: 320, height: 180 },
  video: { x: 800, y: 450, width: 320, height: 180 },
};

/**
 * The box of an added picture or video of `width` x `height` pixels: the area and the centre of
 * the default box of its kind, the shape of the file, and no larger than the frame. A file whose
 * size is not known (null) gets the default box.
 */
function addedBox(
  type: AddedType,
  shape: Readonly<{ width: number; height: number }> | null,
): LayoutRect {
  const base = ADDED_RECTS[type];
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

/** Whether the user can delete `element` (one of the kinds the user adds); others are hidden. */
export function canDelete(element: Readonly<PlacedElement>): boolean {
  return ELEMENT_TYPE_INFO[element.type].userAdded;
}

/**
 * `layout` with a new element of `type` on top of the others, in the type's default style and
 * options, about the middle of the frame, shown in `scene` (the one the monitor shows); its id
 * (`custom-<n>`, the smallest number free) is returned with it. A picture or video of a known
 * `shape` gets a box of its proportions (see {@link addedBox}). Null when the layout already has
 * `MAX_ADDED_ELEMENTS` elements of the kinds the user adds.
 */
export function addCustomElement(
  layout: Readonly<VideoLayout>,
  type: AddedType,
  scene: VideoScene = 'gameplay',
  shape: Readonly<{ width: number; height: number }> | null = null,
): { layout: VideoLayout; id: string } | null {
  if (layout.elements.filter(canDelete).length >= MAX_ADDED_ELEMENTS) return null;
  const style = currentStyles().defaultOf(type);
  if (style === null) throw new Error(`No style draws a ${type}.`);
  const taken = new Set(layout.elements.map((element) => element.id));
  let n = 1;
  while (taken.has(`custom-${n}`)) n++;
  const id = `custom-${n}`;
  const element: PlacedElement = {
    id,
    type,
    styleId: style.id,
    options: defaultOptions(style.options),
    rect: addedBox(type, shape),
    anchor: 'auto',
    rotation: 0,
    opacity: 1,
    locked: false,
    name: null,
    visible: true,
    scenes: [scene],
  };
  return { layout: { elements: [...layout.elements, element] }, id };
}

/** `layout` without the element `id`, which must be one the user added (see `canDelete`). */
export function deleteElement(layout: Readonly<VideoLayout>, id: string): VideoLayout {
  if (!canDelete(elementOf(layout, id))) throw new Error(`"${id}" is built in: hide it instead.`);
  return { elements: layout.elements.filter((element) => element.id !== id) };
}
