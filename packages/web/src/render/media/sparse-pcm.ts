/**
 * The sound of a media file as the mixer reads it: only the windows (`sound-windows.ts`) that
 * the mix uses are in memory, the rest of the track is not there. Samples are read by their
 * frame on the track's clock; a frame whose window is not held is silent. A sound holds the
 * windows next to those it was asked for (the mixer's cubic resampling reads a few frames either
 * side of a position), so what is read inside a held range is the same as from the whole track.
 */

import { SOUND_WINDOW_FRAMES } from '@ord/core';

/** N: the samples of a window (about 10.9 seconds at 48 kHz); a power of two. */
export const WINDOW_FRAMES = SOUND_WINDOW_FRAMES;

const WINDOW_SHIFT = Math.log2(WINDOW_FRAMES);

export class SparsePcm {
  /** Tells a sparse sound from a whole one (`Pcm`). */
  readonly sparse = true as const;
  readonly sampleRate: number;
  /** How many frames the track plays on its clock: where its last sample ends. */
  readonly frames: number;
  readonly channelCount: number;
  private readonly windows = new Map<number, readonly Float32Array[]>();

  constructor(sampleRate: number, frames: number, channelCount: number) {
    this.sampleRate = sampleRate;
    this.frames = frames;
    this.channelCount = channelCount;
  }

  /** The windows held, by number. */
  held(): number[] {
    return [...this.windows.keys()];
  }

  has(window: number): boolean {
    return this.windows.has(window);
  }

  /** Holds window `window`: its channels, as many frames as it has (up to `WINDOW_FRAMES`). */
  set(window: number, channels: readonly Float32Array[]): void {
    this.windows.set(window, channels);
  }

  /** The channels of window `window`; undefined when it is not held. */
  get(window: number): readonly Float32Array[] | undefined {
    return this.windows.get(window);
  }

  delete(window: number): void {
    this.windows.delete(window);
  }

  /** Channel `channel` at frame `frame` of the track's clock; 0 where it is not held or has no sound. */
  sample(channel: number, frame: number): number {
    if (frame < 0 || frame >= this.frames) return 0;
    const window = this.windows.get(Math.floor(frame / WINDOW_FRAMES));
    return window?.[channel]?.[frame & (WINDOW_FRAMES - 1)] ?? 0;
  }

  /** The numbers of the windows that hold frames `from` to `to` (excluded). */
  static windowsOf(from: number, to: number): number[] {
    const first = Math.max(0, from) >>> WINDOW_SHIFT;
    const last = Math.max(0, to - 1) >>> WINDOW_SHIFT;
    const out: number[] = [];
    for (let w = first; w <= last; w++) out.push(w);
    return out;
  }
}
