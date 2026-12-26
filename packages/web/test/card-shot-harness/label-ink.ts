// Where the ink of a card's labels is on its plate, read from the picture the renderer drew: for
// each label (a group that hugs its plate, with a text node named `<id>-text` in it or in a group
// inside it, as a plate of cut corners holds it), the box of the
// label, the box of the pixels that differ from the plate, and how far the centres are apart.
// `look-checks.e2e.ts` holds the small labels to it.
import { ALIGN_SHARE } from '@ord/core';
import type { FrameNode, TextFrame } from '@ord/core';
import { IDENTITY, compose, corners, own } from '../../../../test-support/frame-affine.ts';
import type { Map2 } from '../../../../test-support/frame-affine.ts';

/** A box in the frame's pixels. */
export interface InkBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** One label as drawn. */
export interface LabelInk {
  /** The label's id (the group's). */
  readonly id: string;
  readonly text: string;
  readonly size: number;
  /** The label's plate: the box of the group that hugs it. */
  readonly plate: InkBox;
  /** The box of the pixels of the text that are not the plate's, null when there are none. */
  readonly ink: InkBox | null;
  /** The same for the text's first glyph alone (a capital or a digit, with no descender). */
  readonly first: InkBox | null;
  /** Ink centre less plate centre, px (positive: the ink is right of, or below, the centre). */
  readonly dx: number;
  readonly dy: number;
  /** The same for the first glyph. */
  readonly firstDy: number;
  /** The label enlarged to a PNG data URL, when it was asked for. */
  readonly crop?: string;
}

/** A label of the frame: its group and text, with the map into the frame's pixels. */
interface Found {
  readonly group: Extract<FrameNode, { type: 'group' }>;
  readonly text: TextFrame;
  readonly map: Map2;
  /** The map of the text's own parent, which is the group's unless the text is deeper in it. */
  readonly textParent: Map2;
}

/** The text named `id` in `nodes` or below, with the map of the node that holds it. */
function textIn(
  nodes: readonly FrameNode[],
  parent: Map2,
  id: string,
): { text: TextFrame; parent: Map2 } | undefined {
  for (const node of nodes) {
    if (node.type === 'text' && node.id === id) return { text: node, parent };
  }
  for (const node of nodes) {
    if (node.type !== 'group') continue;
    const inside = textIn(node.children, compose(parent, own(node)), id);
    if (inside !== undefined) return inside;
  }
  return undefined;
}

function find(nodes: readonly FrameNode[], parent: Map2, into: Found[]): void {
  for (const node of nodes) {
    const map = compose(parent, own(node));
    if (node.type !== 'group') continue;
    const held = node.id === null ? undefined : textIn(node.children, map, `${node.id}-text`);
    if (
      node.hugged === true &&
      held !== undefined &&
      held.text.text !== '' &&
      node.opacity > 0.99
    ) {
      into.push({ group: node, text: held.text, map, textParent: held.parent });
    }
    find(node.children, map, into);
  }
}

/** How far the pixel `at` of `data` is from the colour `ground`, as the largest channel difference. */
function distance(data: Uint8ClampedArray, at: number, ground: readonly number[]): number {
  return Math.max(
    Math.abs(data[at]! - ground[0]!),
    Math.abs(data[at + 1]! - ground[1]!),
    Math.abs(data[at + 2]! - ground[2]!),
  );
}

/** Whether the pixel at `at` is on the far side of `ground` from `ink`, as a lit face of a plate is under dark ink. */
function awayFrom(
  data: Uint8ClampedArray,
  at: number,
  ground: readonly number[],
  ink: readonly number[],
): boolean {
  const along = [0, 1, 2].map((i) => (data[at + i]! - ground[i]!) * (ink[i]! - ground[i]!));
  return along[0]! + along[1]! + along[2]! < 0;
}

/** The box of the pixels of `data` (a `width` by `height` read at `left`, `top`) that are far from `ground`, towards `ink`. */
function inkIn(
  data: Uint8ClampedArray,
  size: { readonly width: number; readonly height: number },
  at: { readonly left: number; readonly top: number },
  columns: readonly [from: number, to: number],
  ground: readonly number[],
  ink: readonly number[],
  peak: number,
): InkBox | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let row = 0; row < size.height; row++) {
    for (let column = columns[0]; column < columns[1]; column++) {
      // Half way from the plate to the strongest ink is where a glyph's edge is.
      const pixel = (row * size.width + column) * 4;
      if (distance(data, pixel, ground) < peak / 2) continue;
      if (awayFrom(data, pixel, ground, ink)) continue;
      x0 = Math.min(x0, column);
      x1 = Math.max(x1, column + 1);
      y0 = Math.min(y0, row);
      y1 = Math.max(y1, row + 1);
    }
  }
  return x0 === Infinity
    ? null
    : { x0: at.left + x0, y0: at.top + y0, x1: at.left + x1, y1: at.top + y1 };
}

/** How much a crop is enlarged, and how many pixels of the card are kept round the plate. */
const CROP_SCALE = 6;
const CROP_MARGIN = 6;

/** The label's plate and its surroundings, enlarged with hard pixels, as a PNG data URL. */
function cropOf(canvas: HTMLCanvasElement, plate: InkBox): string {
  const left = Math.max(0, Math.floor(plate.x0) - CROP_MARGIN);
  const top = Math.max(0, Math.floor(plate.y0) - CROP_MARGIN);
  const width = Math.min(canvas.width, Math.ceil(plate.x1) + CROP_MARGIN) - left;
  const height = Math.min(canvas.height, Math.ceil(plate.y1) + CROP_MARGIN) - top;
  const crop = document.createElement('canvas');
  crop.width = width * CROP_SCALE;
  crop.height = height * CROP_SCALE;
  const context = crop.getContext('2d')!;
  context.imageSmoothingEnabled = false;
  context.drawImage(canvas, left, top, width, height, 0, 0, crop.width, crop.height);
  // The plate's own edges, so that its middle can be read off the picture.
  context.strokeStyle = '#ff00ff';
  context.lineWidth = 1;
  const middle = ((plate.y0 + plate.y1) / 2 - top) * CROP_SCALE;
  context.beginPath();
  context.moveTo(0, middle);
  context.lineTo(crop.width, middle);
  context.stroke();
  return crop.toDataURL('image/png');
}

/** The ink of each label of `nodes` in `canvas` (the frame, on a ground that is opaque); `crops`: with each label enlarged. */
export function labelInks(
  nodes: readonly FrameNode[],
  canvas: HTMLCanvasElement,
  crops = false,
): LabelInk[] {
  const found: Found[] = [];
  find(nodes, IDENTITY, found);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  const inks: LabelInk[] = [];
  for (const { group, text, map, textParent } of found) {
    const [x0, y0, x1, y1] = corners(map, [
      [0, 0],
      [group.width, 0],
      [group.width, group.height],
      [0, group.height],
    ]);
    const plate = { x0, y0, x1, y1 };
    // The text's own box across: what is beside it (the slanted ends of a plate) is not its plate.
    const [t0, , t1] = corners(compose(textParent, own(text)), [
      [-text.textWidth * ALIGN_SHARE[text.align], 0],
      [text.textWidth * (1 - ALIGN_SHARE[text.align]), 0],
    ]);
    const left = Math.floor(t0);
    const width = Math.ceil(t1) - left;
    // Keep off the top and bottom edges: an outline label has a hairline round its box.
    const top = Math.ceil(y0) + 3;
    const height = Math.floor(y1) - 3 - top;
    if (width < 2 || height < 2) continue;
    const { data } = context.getImageData(left, top, width, height);
    // The plate is what the middle of the label's top edge is.
    const ground = [0, 1, 2].map((channel) => data[Math.floor(width / 2) * 4 + channel]!);
    let peak = 0;
    for (let at = 0; at < data.length; at += 4) peak = Math.max(peak, distance(data, at, ground));
    const size = { width, height };
    const at = { left, top };
    const glyphs = [...text.text].length;
    const paint = [text.colour.r, text.colour.g, text.colour.b];
    const ink = peak < 24 ? null : inkIn(data, size, at, [0, width], ground, paint, peak);
    const firstColumns = [0, Math.max(1, Math.round(width / glyphs))] as const;
    const first = peak < 24 ? null : inkIn(data, size, at, firstColumns, ground, paint, peak);
    const middle = (y0 + y1) / 2;
    inks.push({
      id: group.id!,
      text: text.text,
      size: text.size,
      plate,
      ink,
      first,
      dx: ink === null ? 0 : (ink.x0 + ink.x1) / 2 - (x0 + x1) / 2,
      dy: ink === null ? 0 : (ink.y0 + ink.y1) / 2 - middle,
      firstDy: first === null ? 0 : (first.y0 + first.y1) / 2 - middle,
      ...(crops ? { crop: cropOf(canvas, plate) } : {}),
    });
  }
  return inks;
}
