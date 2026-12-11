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
import { libraryPictures } from '../../library/library-pictures.ts';
import { Thumbnails, decodeThumbnail } from '../../library/thumbnails.ts';

/** The box a cover has in the list, in CSS pixels: 20 × 14, the size of a list row's cover. */
const COVER_BOX = { w: 20, h: 14 } as const;

/** Device pixels per CSS pixel the cover is painted at (it stays sharp on a high-density screen). */
const DENSITY = 2;

/**
 * The width a picture is decoded at, for a framing scale of 1: a cover is at most about three
 * times as wide as high, and the box is `COVER_BOX.h * DENSITY` pixels high.
 */
const DECODE_WIDTH = 96;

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
    cache: libraryPictures.scope(),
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
 * Where a picture of `picture` pixels is drawn in a canvas of `canvas` pixels. A picture with a
 * crop is framed as the card frames it (the frame's region of it, with the user's framing), and
 * that region is then centre-cropped to fill the canvas; one without fills the canvas.
 */
export function coverRect(
  canvas: Readonly<{ w: number; h: number }>,
  picture: Readonly<{ w: number; h: number }>,
  crop: CoverCrop | undefined,
): { x: number; y: number; w: number; h: number } {
  const ratio = crop === undefined ? 0 : crop.frame.w / crop.frame.h;
  if (crop === undefined || !(ratio > 0) || !Number.isFinite(ratio)) {
    return framedPictureRect(canvas, picture, crop?.framing ?? { x: 0, y: 0, scale: 1 });
  }
  // The frame, scaled up to cover the canvas and centred on it.
  const factor = Math.max(canvas.w / crop.frame.w, canvas.h / crop.frame.h);
  const frame = { w: crop.frame.w * factor, h: crop.frame.h * factor };
  const inFrame = framedPictureRect(frame, picture, crop.framing);
  return {
    x: inFrame.x + (canvas.w - frame.w) / 2,
    y: inFrame.y + (canvas.h - frame.h) / 2,
    w: inFrame.w,
    h: inFrame.h,
  };
}

/** Paints `bitmap` into `canvas` as the crop says. */
function paint(canvas: HTMLCanvasElement, bitmap: ImageBitmap, crop: CoverCrop | undefined): void {
  canvas.width = COVER_BOX.w * DENSITY;
  canvas.height = COVER_BOX.h * DENSITY;
  const at = coverRect(
    { w: canvas.width, h: canvas.height },
    { w: bitmap.width, h: bitmap.height },
    crop,
  );
  canvas.getContext('2d')?.drawImage(bitmap, at.x, at.y, at.w, at.h);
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
  canvas.style.width = `${COVER_BOX.w}px`;
  canvas.style.height = `${COVER_BOX.h}px`;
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
