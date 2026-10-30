/**
 * The studio's edits of a layout, as pure functions: moving, resizing and turning an element's
 * box, and changing its style, options, scenes, visibility, lock, name and place in the order.
 * Each returns a new layout and leaves the one given as it was, so that the studio keeps every
 * step for undo. Boxes are in the 1920x1080 reference frame of layouts.
 */

import {
  BUILTIN_ELEMENTS,
  BUILTIN_STYLES,
  ELEMENT_TYPES,
  ELEMENT_TYPE_INFO,
  MAX_ADDED_ELEMENTS,
  MAX_ELEMENT_NAME,
  REFERENCE_FRAME,
  defaultOptions,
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

/** A handle of the selection box: a corner or the middle of an edge. */
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** The smallest box an edit leaves, reference pixels. */
export const MIN_BOX = 8;

/** How a resize keeps the element's shape. */
export interface ResizeMode {
  /**
   * Whether the edge handles stretch the box in one direction (Shift, on a type that may be
   * stretched); otherwise every handle keeps the proportions.
   */
  readonly stretch: boolean;
}

/** `rect` moved by `dx`, `dy`. */
export function moveRect(rect: Readonly<LayoutRect>, dx: number, dy: number): LayoutRect {
  return { x: rect.x + dx, y: rect.y + dy, width: rect.width, height: rect.height };
}

/** Which way a handle moves the box's horizontal and vertical edges: -1 the first, 1 the second. */
function handleSides(handle: Handle): { x: -1 | 0 | 1; y: -1 | 0 | 1 } {
  const x = handle.includes('w') ? -1 : handle.includes('e') ? 1 : 0;
  const y = handle.startsWith('n') ? -1 : handle.startsWith('s') ? 1 : 0;
  return { x, y };
}

/**
 * `start` resized by dragging `handle` by `dx`, `dy` (reference pixels, unturned). A corner keeps
 * the proportions and the opposite corner in place; an edge stretches the box one way when
 * `mode.stretch`, and otherwise scales it about the middle of the opposite edge. Never smaller
 * than {@link MIN_BOX}.
 */
export function resizeRect(
  start: Readonly<LayoutRect>,
  handle: Handle,
  dx: number,
  dy: number,
  mode: ResizeMode,
): LayoutRect {
  const sides = handleSides(handle);
  const corner = sides.x !== 0 && sides.y !== 0;
  let width = start.width + sides.x * dx;
  let height = start.height + sides.y * dy;
  if (corner || !mode.stretch) {
    // One factor for both: from the larger of the two moves, as the pointer goes.
    const fx = sides.x === 0 ? null : width / start.width;
    const fy = sides.y === 0 ? null : height / start.height;
    let factor = fx ?? fy ?? 1;
    if (fx !== null && fy !== null) factor = Math.abs(fx - 1) >= Math.abs(fy - 1) ? fx : fy;
    const least = Math.max(MIN_BOX / start.width, MIN_BOX / start.height);
    factor = Math.max(least, factor);
    width = start.width * factor;
    height = start.height * factor;
  } else {
    width = Math.max(MIN_BOX, width);
    height = Math.max(MIN_BOX, height);
  }
  // The opposite side stays; an edge handle's other axis stays centred.
  const x =
    sides.x === -1
      ? start.x + start.width - width
      : sides.x === 1
        ? start.x
        : start.x + (start.width - width) / 2;
  const y =
    sides.y === -1
      ? start.y + start.height - height
      : sides.y === 1
        ? start.y
        : start.y + (start.height - height) / 2;
  return { x, y, width, height };
}

/** The angle in degrees of the point (`x`, `y`) about (`cx`, `cy`), clockwise from up. */
function bearing(cx: number, cy: number, x: number, y: number): number {
  return (Math.atan2(x - cx, cy - y) * 180) / Math.PI;
}

/** `degrees` brought into -180 (excluded) to 180. */
export function normalizeDegrees(degrees: number): number {
  let result = degrees % 360;
  if (result > 180) result -= 360;
  if (result <= -180) result += 360;
  return result === 0 ? 0 : result;
}

/** Steps the rotation snaps to while snapping is on, degrees. */
export const ROTATION_SNAP = 15;

/**
 * The rotation after dragging the turning handle from `from` to `to` about the box's centre
 * `centre`, starting at `startRotation`; in steps of {@link ROTATION_SNAP} when `snap`.
 */
export function rotateBy(
  centre: { x: number; y: number },
  from: { x: number; y: number },
  to: { x: number; y: number },
  startRotation: number,
  snap: boolean,
): number {
  const turned =
    startRotation +
    bearing(centre.x, centre.y, to.x, to.y) -
    bearing(centre.x, centre.y, from.x, from.y);
  const degrees = snap ? Math.round(turned / ROTATION_SNAP) * ROTATION_SNAP : turned;
  return normalizeDegrees(Math.round(degrees * 100) / 100);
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

/** Whether an element of `element`'s type may be stretched (else it keeps its proportions). */
export function canStretch(element: Readonly<PlacedElement>): boolean {
  // The skin's elements place themselves by their height and always keep their proportions.
  return ELEMENT_TYPE_INFO[element.type].sizing === 'free' && !element.styleId.endsWith('.skin');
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
 * defaults. Its box: kept (`keep`), the new style's own place (`own`), or resized to a size given
 * where it is (see {@link resizedInPlace}; an element at its style's own place goes to the new
 * style's).
 */
export function setStyle(
  layout: Readonly<VideoLayout>,
  id: string,
  styleId: string,
  box: 'keep' | 'own' | { readonly width: number; readonly height: number },
): VideoLayout {
  const style = BUILTIN_STYLES.get(styleId);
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
  return updateElement(layout, id, { styleId, options: defaultOptions(style.options), rect });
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
 * `layout` with the element `id` moved to `index` of the back-to-front order (clamped), the
 * others keeping theirs.
 */
export function moveInOrder(layout: Readonly<VideoLayout>, id: string, index: number): VideoLayout {
  const element = elementOf(layout, id);
  const rest = layout.elements.filter((candidate) => candidate.id !== id);
  const at = Math.max(0, Math.min(rest.length, Math.round(index)));
  rest.splice(at, 0, element);
  return { elements: rest };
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
  const style = BUILTIN_STYLES.get(element.styleId);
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
      BUILTIN_STYLES.defaultOf(type) !== null &&
      !BUILTIN_ELEMENTS.some((builtin) => builtin.type === type) &&
      !layout.elements.some(
        (element) =>
          element.type === type && element.visible && element.scenes.includes('gameplay'),
      ),
  );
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
  const style = BUILTIN_STYLES.defaultOf(type);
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

/** The kinds of element the studio's library adds for the user. */
export const ADDED_TYPES = ['text', 'image', 'video', 'logo'] as const;
export type AddedType = (typeof ADDED_TYPES)[number];

/** Where a new element of each kind goes, reference pixels: about the middle of the frame. */
const ADDED_RECTS: Readonly<Record<AddedType, LayoutRect>> = {
  text: { x: 760, y: 480, width: 400, height: 60 },
  image: { x: 800, y: 450, width: 320, height: 180 },
  video: { x: 800, y: 450, width: 320, height: 180 },
  logo: { x: 885, y: 465, width: 150, height: 150 },
};

/** Whether the user can delete `element` (one of the kinds the user adds); others are hidden. */
export function canDelete(element: Readonly<PlacedElement>): boolean {
  return ELEMENT_TYPE_INFO[element.type].userAdded;
}

/**
 * `layout` with a new element of `type` on top of the others, in the type's default style and
 * options, about the middle of the frame, shown in `scene` (the one the monitor shows); its id
 * (`custom-<n>`, the smallest number free) is returned with it. Null when the layout already has
 * `MAX_ADDED_ELEMENTS` elements of the kinds the user adds.
 */
export function addCustomElement(
  layout: Readonly<VideoLayout>,
  type: AddedType,
  scene: VideoScene = 'gameplay',
): { layout: VideoLayout; id: string } | null {
  if (layout.elements.filter(canDelete).length >= MAX_ADDED_ELEMENTS) return null;
  const style = BUILTIN_STYLES.defaultOf(type);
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
    rect: { ...ADDED_RECTS[type] },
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
