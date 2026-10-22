/**
 * Thumbnails of beatmap backgrounds for the library list. The originals are often 1920×1080
 * JPEGs, too large to show by the dozen: each is decoded at the width it is shown at
 * (`createImageBitmap` with `resizeWidth`, off the main thread), only for the items in view,
 * and the most recent ones are kept in memory.
 *
 * Requests are delayed a little (the caller asks for less delay near the list's centre, so the
 * images appear from the middle outwards) and are cancelled when their item scrolls away before
 * the decoding started; a few decode at a time.
 */

/** A small least-recently-used map: reading or writing an entry makes it the newest. */
export class LruCache<K, V> {
  private readonly entries = new Map<K, V>();
  private readonly capacity: number;
  private readonly onEvict: (value: V) => void;

  constructor(capacity: number, onEvict: (value: V) => void = () => {}) {
    this.capacity = Math.max(1, capacity);
    this.onEvict = onEvict;
  }

  get size(): number {
    return this.entries.size;
  }

  get(key: K): V | undefined {
    const value = this.entries.get(key);
    if (value !== undefined) {
      this.entries.delete(key);
      this.entries.set(key, value);
    }
    return value;
  }

  set(key: K, value: V): void {
    const old = this.entries.get(key);
    if (old !== undefined) {
      this.entries.delete(key);
      if (old !== value) this.onEvict(old);
    }
    this.entries.set(key, value);
    while (this.entries.size > this.capacity) {
      const [oldest, evicted] = this.entries.entries().next().value as [K, V];
      this.entries.delete(oldest);
      this.onEvict(evicted);
    }
  }

  clear(): void {
    for (const value of this.entries.values()) this.onEvict(value);
    this.entries.clear();
  }
}

/** Decodes the image at `url` scaled to `width` device pixels wide. */
export type ThumbnailDecoder<T> = (url: string, width: number, signal: AbortSignal) => Promise<T>;

/** Fetches an image and decodes it scaled to `width` pixels wide (the height follows). */
export const decodeThumbnail: ThumbnailDecoder<ImageBitmap> = async (url, width, signal) => {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const blob = await response.blob();
  signal.throwIfAborted();
  return createImageBitmap(blob, {
    resizeWidth: Math.max(1, Math.round(width)),
    resizeQuality: 'medium',
  });
};

/** A request that was cancelled, or dropped by `stop`. */
export class ThumbnailCancelled extends Error {
  constructor() {
    super('The thumbnail is no longer needed.');
    this.name = 'ThumbnailCancelled';
  }
}

export interface ThumbnailOptions<T> {
  /** How many decoded images to keep; 200 by default. */
  readonly capacity?: number;
  /** How many decode at the same time; 4 by default. */
  readonly concurrency?: number;
  readonly decode: ThumbnailDecoder<T>;
  /** Frees an image dropped from the cache (`ImageBitmap.close`). */
  readonly release?: (image: T) => void;
  /** Timers, replaceable in tests. */
  readonly setTimer?: (run: () => void, ms: number) => number;
  readonly clearTimer?: (id: number) => void;
}

interface Pending<T> {
  readonly key: string;
  readonly url: string;
  readonly width: number;
  readonly resolve: (image: T) => void;
  readonly reject: (error: unknown) => void;
  timer: number | null;
  controller: AbortController | null;
}

/** The cache key of an image at a width. */
function keyOf(url: string, width: number): string {
  return `${Math.round(width)} ${url}`;
}

export class Thumbnails<T> {
  private readonly cache: LruCache<string, T>;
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
    this.cache = new LruCache(options.capacity ?? 200, options.release);
    this.concurrency = Math.max(1, options.concurrency ?? 4);
    this.decode = options.decode;
    this.release = options.release;
    this.setTimer = options.setTimer ?? ((run, ms) => window.setTimeout(run, ms));
    this.clearTimer = options.clearTimer ?? ((id) => window.clearTimeout(id));
  }

  /** The image when it is already decoded at this width; otherwise null. */
  cached(url: string, width: number): T | null {
    return this.cache.get(keyOf(url, width)) ?? null;
  }

  /** True when the image failed before (it is not asked for again). */
  hasFailed(url: string, width: number): boolean {
    return this.failed.has(keyOf(url, width));
  }

  /**
   * The image decoded at `width`, after `delayMs`. Aborting `signal` before the decoding ends
   * drops the request and rejects with {@link ThumbnailCancelled}.
   */
  request(url: string, width: number, delayMs: number, signal: AbortSignal): Promise<T> {
    const key = keyOf(url, width);
    const hit = this.cache.get(key);
    if (hit !== undefined) return Promise.resolve(hit);
    if (this.failed.has(key)) return Promise.reject(new Error('The image could not be read.'));
    if (signal.aborted) return Promise.reject(new ThumbnailCancelled());
    return new Promise<T>((resolve, reject) => {
      const pending: Pending<T> = {
        key,
        url,
        width,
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
      this.decode(pending.url, pending.width, controller.signal).then(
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
