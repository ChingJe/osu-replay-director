/**
 * Thumbnails of beatmap backgrounds for the library list. The originals are often 1920×1080
 * JPEGs, too large to show by the dozen: each is decoded at the width it is shown at
 * (`createImageBitmap` with `resizeWidth`, off the main thread), only for the items in view,
 * and the most recent ones are kept in memory, as many as a shared byte budget allows.
 *
 * Requests are delayed a little (the caller asks for less delay near the list's centre, so the
 * images appear from the middle outwards) and are cancelled when their item scrolls away before
 * the decoding started; a few decode at a time.
 */

import { fetchCheckedImage } from '../fetch-image.ts';
import type { PictureScope } from './picture-budget.ts';

/**
 * Decodes the image at `url` scaled to `width` device pixels wide. With `height`, a picture that
 * would come out taller is cut to that height around its centre: the part a box of those
 * proportions shows when the picture fills it (`object-fit: cover`).
 */
export type ThumbnailDecoder<T> = (
  url: string,
  width: number,
  signal: AbortSignal,
  height?: number,
) => Promise<T>;

/**
 * The height of the part of a picture `width` pixels wide that fills a box of `box` proportions
 * (centred), in whole pixels; at least 1.
 */
export function coverBandHeight(width: number, box: { w: number; h: number }): number {
  if (box.w <= 0 || box.h <= 0) return 1;
  return Math.max(1, Math.round((width * box.h) / box.w));
}

/**
 * Fetches an image and decodes it scaled to `width` pixels wide (the height follows), cut to
 * `height` when it is taller (a banner shows a thin band of a 16:9 picture: keeping all of it
 * would hold five times the pixels the screen shows).
 */
export const decodeThumbnail: ThumbnailDecoder<ImageBitmap> = async (
  url,
  width,
  signal,
  height,
) => {
  // Checked before it is decoded: the original is a file of somebody else's beatmap.
  const blob = await fetchCheckedImage(url, signal);
  signal.throwIfAborted();
  const full = await createImageBitmap(blob, {
    resizeWidth: Math.max(1, Math.round(width)),
    resizeQuality: 'medium',
  });
  if (height === undefined || full.height <= height) return full;
  try {
    signal.throwIfAborted();
    return await createImageBitmap(
      full,
      0,
      Math.floor((full.height - height) / 2),
      full.width,
      height,
    );
  } finally {
    full.close();
  }
};

/** A request that was cancelled, or dropped by `stop`. */
export class ThumbnailCancelled extends Error {
  constructor() {
    super('The thumbnail is no longer needed.');
    this.name = 'ThumbnailCancelled';
  }
}

export interface ThumbnailOptions<T> {
  /** Where decoded images are kept: a scope of a byte budget shared with other caches. */
  readonly cache: PictureScope<T>;
  /** How many decode at the same time; 4 by default. */
  readonly concurrency?: number;
  readonly decode: ThumbnailDecoder<T>;
  /** Frees an image that was decoded but is not kept (cancelled meanwhile; `ImageBitmap.close`). */
  readonly release?: (image: T) => void;
  /** Timers, replaceable in tests. */
  readonly setTimer?: (run: () => void, ms: number) => number;
  readonly clearTimer?: (id: number) => void;
}

interface Pending<T> {
  readonly key: string;
  readonly url: string;
  readonly width: number;
  readonly height: number | undefined;
  readonly resolve: (image: T) => void;
  readonly reject: (error: unknown) => void;
  timer: number | null;
  controller: AbortController | null;
}

/** The cache key of an image at a width (and a height it is cut to). */
function keyOf(url: string, width: number, height?: number): string {
  return `${Math.round(width)}x${height === undefined ? '' : Math.round(height)} ${url}`;
}

export class Thumbnails<T> {
  private readonly cache: PictureScope<T>;
  private readonly failed = new Set<string>();
  private readonly waiting: Pending<T>[] = [];
  private readonly running = new Set<Pending<T>>();
  private readonly concurrency: number;
  private readonly decode: ThumbnailDecoder<T>;
  private readonly release: ((image: T) => void) | undefined;
  private readonly setTimer: (run: () => void, ms: number) => number;
  private readonly clearTimer: (id: number) => void;
  private readonly delayed = new Set<Pending<T>>();

  constructor(options: ThumbnailOptions<T>) {
    this.cache = options.cache;
    this.concurrency = Math.max(1, options.concurrency ?? 4);
    this.decode = options.decode;
    this.release = options.release;
    this.setTimer = options.setTimer ?? ((run, ms) => window.setTimeout(run, ms));
    this.clearTimer = options.clearTimer ?? ((id) => window.clearTimeout(id));
  }

  /** The image when it is already decoded at this width; otherwise null. */
  cached(url: string, width: number, height?: number): T | null {
    return this.cache.get(keyOf(url, width, height)) ?? null;
  }

  /** True when the image failed before (it is not asked for again). */
  hasFailed(url: string, width: number, height?: number): boolean {
    return this.failed.has(keyOf(url, width, height));
  }

  /**
   * The image decoded at `width`, after `delayMs`. Aborting `signal` before the decoding ends
   * drops the request and rejects with {@link ThumbnailCancelled}.
   */
  request(
    url: string,
    width: number,
    delayMs: number,
    signal: AbortSignal,
    height?: number,
  ): Promise<T> {
    const key = keyOf(url, width, height);
    const hit = this.cache.get(key);
    if (hit !== undefined) return Promise.resolve(hit);
    if (this.failed.has(key)) return Promise.reject(new Error('The image could not be read.'));
    if (signal.aborted) return Promise.reject(new ThumbnailCancelled());
    return new Promise<T>((resolve, reject) => {
      const pending: Pending<T> = {
        key,
        url,
        width,
        height,
        resolve,
        reject,
        timer: null,
        controller: null,
      };
      signal.addEventListener('abort', () => this.cancel(pending), { once: true });
      this.delayed.add(pending);
      pending.timer = this.setTimer(
        () => {
          pending.timer = null;
          this.delayed.delete(pending);
          this.waiting.push(pending);
          this.pump();
        },
        Math.max(0, delayMs),
      );
    });
  }

  /** Lets the images that failed be asked for again. */
  forgetFailed(): void {
    this.failed.clear();
  }

  /** Drops every request and decoded image (before the library folder moves). */
  stop(): void {
    for (const pending of [...this.delayed, ...this.waiting, ...this.running]) this.cancel(pending);
    this.cache.clear();
    this.failed.clear();
  }

  private cancel(pending: Pending<T>): void {
    if (pending.timer !== null) this.clearTimer(pending.timer);
    pending.timer = null;
    this.delayed.delete(pending);
    const index = this.waiting.indexOf(pending);
    if (index >= 0) this.waiting.splice(index, 1);
    pending.controller?.abort();
    if (this.running.delete(pending)) this.pump();
    pending.reject(new ThumbnailCancelled());
  }

  private pump(): void {
    while (this.running.size < this.concurrency && this.waiting.length > 0) {
      const pending = this.waiting.shift()!;
      const controller = new AbortController();
      pending.controller = controller;
      this.running.add(pending);
      this.decode(pending.url, pending.width, controller.signal, pending.height).then(
        (image) => {
          if (!this.running.delete(pending)) {
            // Cancelled while it decoded: nobody takes the image, so it is freed here.
            this.release?.(image);
            return;
          }
          this.cache.set(pending.key, image);
          pending.resolve(image);
          this.pump();
        },
        (error: unknown) => {
          if (!this.running.delete(pending)) return;
          if (!controller.signal.aborted) this.failed.add(pending.key);
          pending.reject(error);
          this.pump();
        },
      );
    }
  }
}

/**
 * How long an item's thumbnail waits before loading: 50 ms at the list's centre, up to 150 ms
 * at its edges, so that the images appear from the middle outwards.
 */
export function thumbnailDelay(itemCentre: number, listTop: number, listHeight: number): number {
  if (listHeight <= 0) return 50;
  const distance = Math.abs(itemCentre - (listTop + listHeight / 2)) / listHeight;
  return Math.round(50 + Math.min(1, distance) * 100);
}
