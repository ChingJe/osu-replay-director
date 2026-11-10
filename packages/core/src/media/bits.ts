/**
 * Reading a bit string most significant bit first, as codec headers are written: fixed-width
 * numbers and the Exp-Golomb codes of H.264 (ITU-T H.264 section 9.1). Reading past the end
 * throws, so that a cut header is never mistaken for a short one.
 */

import { VideoProblem } from './video-info.ts';

export class BitReader {
  readonly #bytes: Uint8Array;
  #bit = 0;

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }

  /** The next `count` (at most 32) bits as an unsigned number. */
  u(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i++) {
      const byte = this.#bytes[this.#bit >> 3];
      if (byte === undefined)
        throw new VideoProblem('The video file is damaged (a header is cut short).');
      value = value * 2 + ((byte >> (7 - (this.#bit & 7))) & 1);
      this.#bit++;
    }
    return value;
  }

  flag(): boolean {
    return this.u(1) === 1;
  }

  /** An unsigned Exp-Golomb number. */
  ue(): number {
    let zeros = 0;
    while (this.u(1) === 0) {
      if (++zeros > 31)
        throw new VideoProblem('The video file is damaged (a header cannot be read).');
    }
    return zeros === 0 ? 0 : 2 ** zeros - 1 + this.u(zeros);
  }

  /** A signed Exp-Golomb number. */
  se(): number {
    const value = this.ue();
    return value % 2 === 1 ? (value + 1) / 2 : -value / 2;
  }

  skip(count: number): void {
    this.#bit += count;
  }
}
