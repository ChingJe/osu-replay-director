/**
 * The small cover in front of a line of the Top plays list. A cover is drawn from the picture the
 * list already has (the website's cover that was downloaded for the card, a picture typed for the
 * score, this play's beatmap background): nothing is requested for the list itself. Each is
 * decoded small by the shared thumbnail cache (a bounded number of decoded pictures, closed when
 * dropped) and painted into a canvas, so a large picture never sits decoded behind a 20 pixel box.
 */

import { framedPictureRect } from '@ord/core';
import type { PictureFrame } from '@ord/core';
import { el } from '../../dom.ts';
import { Thumbnails, decodeThumbnail } from '../../library/thumbnails.ts';

/** The box a cover has in the list, in CSS pixels: the same as the demo's. */
const COVER_BOX = { w: 20, h: 14 } as const;

/** Device pixels per CSS pixel the cover is painted at (it stays sharp on a high-density screen). */
const DENSITY = 2;

/**
 * The width a picture is decoded at, for a framing scale of 1: a cover is at most about three
 * times as wide as high, and the box is `COVER_BOX.h * DENSITY` pixels high.
 */
const DECODE_WIDTH = 96;

/** How many decoded covers are kept. */
const CAPACITY = 120;

/** A picture typed for a score and the frame the card draws it in. */
export interface CoverCrop {
  /** The frame's proportions (any unit). */
  readonly frame: Readonly<{ w: number; h: number }>;
  readonly framing: Readonly<PictureFrame>;
}

/** What a line shows as its cover. */
export interface CoverSource {
  /** Where the picture is read; null: the empty frame. */
  readonly url: string | null;
  /** Set for a typed picture: it is cropped as the card's frame crops it. Absent: it fills the box. */
  readonly crop?: CoverCrop;
}

/** The decoded covers: what the cell needs of the shared cache (replaced in tests). */
export interface CoverLoader {
  cached(url: string, width: number): ImageBitmap | null;
  request(url: string, width: number, signal: AbortSignal): Promise<ImageBitmap>;
}

let shared: Thumbnails<ImageBitmap> | null = null;
let replaced: CoverLoader | null = null;

/** @internal Replaces the cache of decoded covers in a test; null puts the shared one back. */
export function useCoverLoader(loader: CoverLoader | null): void {
  replaced = loader;
}

/** The one cache of the list's covers, made when the first is asked for. */
function sharedLoader(): CoverLoader {
  if (replaced !== null) return replaced;
  shared ??= new Thumbnails<ImageBitmap>({
    capacity: CAPACITY,
    decode: decodeThumbnail,
    release: (bitmap) => bitmap.close(),
  });
  const thumbnails = shared;
  return {
    cached: (url, width) => thumbnails.cached(url, width),
    request: (url, width, signal) => thumbnails.request(url, width, 0, signal),
  };
}

/** The width a picture is decoded at for a framing scale. */
export function decodeWidth(scale: number): number {
  return DECODE_WIDTH * Math.max(1, Math.ceil(scale));
}

/**
 * The size of the canvas a cover is painted on, in CSS pixels: the box for a picture that fills
 * it, else the frame's proportions fitted into the box.
 */
export function coverCanvasSize(crop: CoverCrop | undefined): { w: number; h: number } {
  if (crop === undefined) return COVER_BOX;
  const ratio = crop.frame.w / crop.frame.h;
  if (!(ratio > 0) || !Number.isFinite(ratio)) return COVER_BOX;
  return ratio >= COVER_BOX.w / COVER_BOX.h
    ? { w: COVER_BOX.w, h: COVER_BOX.w / ratio }
    : { w: COVER_BOX.h * ratio, h: COVER_BOX.h };
}

/** Paints `bitmap` into `canvas` as the crop says (centred and filling the canvas without one). */
function paint(canvas: HTMLCanvasElement, bitmap: ImageBitmap, crop: CoverCrop | undefined): void {
  const size = coverCanvasSize(crop);
  canvas.width = Math.max(1, Math.round(size.w * DENSITY));
  canvas.height = Math.max(1, Math.round(size.h * DENSITY));
  const at = framedPictureRect(
    { w: canvas.width, h: canvas.height },
    { w: bitmap.width, h: bitmap.height },
    crop?.framing ?? { x: 0, y: 0, scale: 1 },
  );
  canvas.getContext('2d')?.drawImage(bitmap, at.x, at.y, at.w, at.h);
  canvas.classList.add('is-in');
}

/**
 * The cover cell of a line: an empty frame without a picture, else a canvas the picture is
 * painted into once decoded (at once when it already is).
 */
export function coverCell(source: CoverSource): HTMLElement {
  const cell = el('span', { class: 'studio-rows__cover' });
  if (source.url === null) {
    cell.classList.add('is-empty');
    return cell;
  }
  const { url, crop } = source;
  const loader = sharedLoader();
  cell.dataset.cover = url;
  const canvas = el('canvas');
  const size = coverCanvasSize(crop);
  canvas.style.width = `${size.w}px`;
  canvas.style.height = `${size.h}px`;
  cell.append(canvas);
  const width = decodeWidth(crop?.framing.scale ?? 1);
  const ready = loader.cached(url, width);
  if (ready !== null) {
    paint(canvas, ready, crop);
    return cell;
  }
  // The line's list is drawn again when anything of the card changes; the decoded picture is kept, so the new line paints at once.
  loader.request(url, width, new AbortController().signal).then(
    (bitmap) => paint(canvas, bitmap, crop),
    () => cell.classList.add('is-empty'),
  );
  return cell;
}
