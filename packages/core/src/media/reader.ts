/**
 * Reading a video's container: big-endian numbers at offsets that must be inside the file (reading
 * past the end means the file was cut short, and refuses it), and a count of the parts (boxes,
 * elements) visited, which refuses a file of too many.
 *
 * The file is read through {@link VideoBytes}: the whole file in memory, or one read a part at a
 * time (the main process reads a file of any size without holding it). Reads go through a
 * window of {@link WINDOW_BYTES} that moves as the reader does, so that a source is asked for few
 * large parts rather than many small ones.
 */

import { MEDIA_LIMITS } from './limits.ts';
import { VideoProblem } from './video-info.ts';

/** A video file to read: its length and its bytes, `count` from `at` (always inside it). */
export interface VideoBytes {
  readonly length: number;
  read(at: number, count: number): Uint8Array;
}

/** The part of a source read at once, bytes. */
const WINDOW_BYTES = 64 * 1024;

/** `bytes` as a {@link VideoBytes}. */
function inMemory(bytes: Uint8Array): VideoBytes {
  return { length: bytes.length, read: (at, count) => bytes.subarray(at, at + count) };
}

export class VideoReader {
  readonly #source: VideoBytes;
  readonly #whole: boolean;
  #window: Uint8Array = new Uint8Array(0);
  #windowAt = 0;
  #view: DataView = new DataView(new ArrayBuffer(0));
  #parts = 0;
  readonly #maxParts: number;
  /** The most frames (samples) a table of the file may hold. */
  readonly maxFrames: number;

  constructor(
    source: Uint8Array | VideoBytes,
    maxParts: number = MEDIA_LIMITS.parts,
    maxFrames: number = MEDIA_LIMITS.frames,
  ) {
    this.maxFrames = maxFrames;
    this.#whole = source instanceof Uint8Array;
    this.#source = source instanceof Uint8Array ? inMemory(source) : source;
    if (source instanceof Uint8Array) this.#show(source, 0);
    this.#maxParts = maxParts;
  }

  get length(): number {
    return this.#source.length;
  }

  /** Counts one more part of the container; throws past the limit. */
  part(): void {
    if (++this.#parts > this.#maxParts) {
      throw new VideoProblem('The video file has too many parts to be read.');
    }
  }

  /** Throws unless `count` bytes from `at` are in the file. */
  need(at: number, count: number): void {
    if (!(at >= 0 && count >= 0 && at + count <= this.#source.length)) {
      throw new CutShortProblem();
    }
  }

  #show(window: Uint8Array, at: number): void {
    this.#window = window;
    this.#windowAt = at;
    this.#view = new DataView(window.buffer, window.byteOffset, window.byteLength);
  }

  /**
   * Where `count` bytes from `at` are in the window (moved there when they are not). Callers
   * take the offset before reading `#window` or `#view`, which this may replace.
   */
  #at(at: number, count: number): number {
    this.need(at, count);
    const offset = at - this.#windowAt;
    if (offset >= 0 && offset + count <= this.#window.length) return offset;
    const length = Math.min(this.#source.length - at, Math.max(count, WINDOW_BYTES));
    this.#show(this.#source.read(at, length), at);
    return 0;
  }

  u8(at: number): number {
    const offset = this.#at(at, 1);
    return this.#window[offset]!;
  }

  u16(at: number): number {
    const offset = this.#at(at, 2);
    return this.#view.getUint16(offset);
  }

  u32(at: number): number {
    const offset = this.#at(at, 4);
    return this.#view.getUint32(offset);
  }

  i32(at: number): number {
    const offset = this.#at(at, 4);
    return this.#view.getInt32(offset);
  }

  /** A 64-bit number; throws when it is beyond what a double holds exactly. */
  u64(at: number): number {
    const offset = this.#at(at, 8);
    const value = this.#view.getBigUint64(offset);
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw damaged('a number too large');
    return Number(value);
  }

  i64(at: number): number {
    const offset = this.#at(at, 8);
    const value = this.#view.getBigInt64(offset);
    const limit = BigInt(Number.MAX_SAFE_INTEGER);
    if (value > limit || value < -limit) throw damaged('a number too large');
    return Number(value);
  }

  f32(at: number): number {
    const offset = this.#at(at, 4);
    return this.#view.getFloat32(offset);
  }

  f64(at: number): number {
    const offset = this.#at(at, 8);
    return this.#view.getFloat64(offset);
  }

  /** The four characters at `at` (a box's type). */
  fourCC(at: number): string {
    const offset = this.#at(at, 4);
    return String.fromCharCode(...this.#window.subarray(offset, offset + 4));
  }

  /**
   * `count` bytes from `at`: a view of the file in memory, or a copy of them read from the
   * source (callers keep only small parts: codec settings, a frame header).
   */
  slice(at: number, count: number): Uint8Array {
    const offset = this.#at(at, count);
    const part = this.#window.subarray(offset, offset + count);
    return this.#whole ? part : part.slice();
  }
}

/** The damaged-file refusal. */
export function damaged(detail: string): VideoProblem {
  return new VideoProblem(`The video file is damaged (${detail}).`);
}

/** The refusal for reading past the end of the file: it ends where a part of it should be. */
export class CutShortProblem extends VideoProblem {
  constructor() {
    super('The video file is cut short.');
  }
}
