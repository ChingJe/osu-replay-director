/**
 * The sound of a media cue that plays its file at a speed other than 1: the file's frames go
 * through the player's `MusicRenderer`, as the music does, so the preview and the export give the
 * same sound. With `keepPitch` the tempo changes by time-stretching and the pitch stays; without
 * it the sound is only resampled, and the pitch follows the speed.
 *
 * The stretcher reads a contiguous array, but a media sound's frames come from windows that are
 * held a few at a time (and a looping file wraps), so the voice copies the part of the file it is
 * playing into a slab and renders from that. Slabs lie on a fixed grid of the file's time, and
 * each reaches `margin` past the grid cell it serves, so where a slab ends does not depend on how
 * the mix is cut into blocks, and rendering in one go or in blocks gives the same bits.
 */

import { EXPORT_SAMPLE_RATE } from '@ord/core';
import { MusicRenderer } from '../../audio/music-render.ts';

/** How much of the file one slab serves, ms. */
export const SLAB_MS = 8000;

/** The slab's reach beyond its cell on each side, file ms: what the stretcher reads around a position. */
export function slabMarginMs(speed: number): number {
  return 250 * Math.max(1, speed);
}

const msToFrames = (ms: number): number => Math.round((ms * EXPORT_SAMPLE_RATE) / 1000);

/** Reads frame `index` of the sound (at the output rate) into `out`. */
export type FrameReader = (index: number, out: [number, number]) => void;

export class MediaSpeedVoice {
  private readonly read: FrameReader;
  private readonly length: number;
  private readonly period: number;
  private readonly from: number;
  private readonly speed: number;
  private readonly keepPitch: boolean;
  private readonly cell = msToFrames(SLAB_MS);
  private readonly margin: number;
  private slab: { index: number; start: number; renderer: MusicRenderer } | null = null;
  /** The output frame the renderer produces next; a render from another frame seeks. */
  private next = -1;
  private left = new Float32Array(0);
  private right = new Float32Array(0);

  /**
   * `read`: the sound's frames; `length`: how many it has; `period`: where its time wraps, frames
   * (0: it does not); `from`: the file frame the cue's first output frame plays; `speed`: file
   * frames per output frame.
   */
  constructor(
    read: FrameReader,
    length: number,
    period: number,
    from: number,
    speed: number,
    keepPitch: boolean,
  ) {
    this.read = read;
    this.length = length;
    this.period = period;
    this.from = from;
    this.speed = speed;
    this.keepPitch = keepPitch;
    this.margin = msToFrames(slabMarginMs(speed));
  }

  private build(index: number): { index: number; start: number; renderer: MusicRenderer } {
    const start = index * this.cell - this.margin;
    const size = this.cell + 2 * this.margin;
    const left = new Float32Array(size);
    const right = new Float32Array(size);
    const frame: [number, number] = [0, 0];
    for (let i = 0; i < size; i++) {
      let at = start + i;
      if (at < 0) continue;
      if (this.period > 0) at %= this.period;
      if (at >= this.length) continue;
      this.read(at, frame);
      left[i] = frame[0];
      right[i] = frame[1];
    }
    const renderer = new MusicRenderer(
      { channels: [left, right], sampleRate: EXPORT_SAMPLE_RATE },
      { rate: this.speed, pitch: this.keepPitch ? 1 : this.speed },
    );
    return { index, start, renderer };
  }

  /**
   * The cue's output frames `first` to `first + count`, as arrays of at least `count` frames
   * (valid until the next call).
   */
  render(first: number, count: number): [Float32Array, Float32Array] {
    if (this.left.length < count) {
      this.left = new Float32Array(count);
      this.right = new Float32Array(count);
    }
    let done = 0;
    while (done < count) {
      const frame = first + done;
      const at = this.from + frame * this.speed;
      const index = Math.floor(at / this.cell);
      if (this.slab === null || this.slab.index !== index) {
        this.slab = this.build(index);
        this.next = -1;
      }
      // The output frames the slab serves: until the file time reaches the next cell.
      const cellEnd = Math.ceil(((index + 1) * this.cell - this.from) / this.speed);
      const chunk = Math.max(1, Math.min(count - done, cellEnd - frame));
      if (this.next !== frame) this.slab.renderer.seek(at - this.slab.start);
      const out = [this.left.subarray(done, done + chunk), this.right.subarray(done, done + chunk)];
      this.slab.renderer.render(chunk, out);
      this.next = frame + chunk;
      done += chunk;
    }
    return [this.left, this.right];
  }
}
