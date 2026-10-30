/**
 * Reading a picture's file: numbers at offsets that must be inside it. Reading past the end means
 * the file was cut short, and refuses it.
 */

import { ImageProblem } from './image-info.ts';

export class ByteReader {
  readonly bytes: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  get length(): number {
    return this.bytes.length;
  }

  /** Throws unless `count` bytes from `at` are in the file. */
  need(at: number, count: number): void {
    if (at < 0 || count < 0 || at + count > this.bytes.length) {
      throw new ImageProblem('The picture file is cut short.');
    }
  }

  u8(at: number): number {
    this.need(at, 1);
    return this.bytes[at]!;
  }

  u16le(at: number): number {
    this.need(at, 2);
    return this.bytes[at]! | (this.bytes[at + 1]! << 8);
  }

  u16be(at: number): number {
    this.need(at, 2);
    return (this.bytes[at]! << 8) | this.bytes[at + 1]!;
  }

  u24le(at: number): number {
    this.need(at, 3);
    return this.bytes[at]! | (this.bytes[at + 1]! << 8) | (this.bytes[at + 2]! << 16);
  }

  u32le(at: number): number {
    return (this.u24le(at) + this.u8(at + 3) * 0x1000000) >>> 0;
  }

  u32be(at: number): number {
    return (this.u8(at) * 0x1000000 + (this.u16be(at + 1) << 8) + this.u8(at + 3)) >>> 0;
  }

  /** The four characters at `at` (a chunk's type). */
  fourCC(at: number): string {
    this.need(at, 4);
    return String.fromCharCode(...this.bytes.subarray(at, at + 4));
  }

  slice(at: number, count: number): Uint8Array {
    this.need(at, count);
    return this.bytes.subarray(at, at + count);
  }
}

/** The damaged-file refusal. */
export function damaged(detail: string): ImageProblem {
  return new ImageProblem(`The picture file is damaged (${detail}).`);
}
