// An LZMA stream (the `.lzma` format with a known size) that codes every byte as a literal: no
// matches are looked for, which keeps the encoder small and its output the same everywhere.

const PROBABILITY_BITS = 11;
const HALF = 1 << (PROBABILITY_BITS - 1);
const MOVE_BITS = 5;
const TOP = 2 ** 24;
const LC = 3;
const POS_STATES = 4;

class RangeEncoder {
  private low = 0;
  private range = 0xffffffff;
  private cache = 0;
  private cacheSize = 1;
  readonly out: number[] = [];

  bit(probabilities: Uint16Array, index: number, bit: number): void {
    const p = probabilities[index]!;
    const bound = (this.range >>> PROBABILITY_BITS) * p;
    if (bit === 0) {
      this.range = bound;
      probabilities[index] = p + (((1 << PROBABILITY_BITS) - p) >>> MOVE_BITS);
    } else {
      this.low += bound;
      this.range -= bound;
      probabilities[index] = p - (p >>> MOVE_BITS);
    }
    while (this.range < TOP) {
      this.range = (this.range * 256) >>> 0;
      this.shiftLow();
    }
  }

  private shiftLow(): void {
    if (this.low < 0xff000000 || this.low >= 2 ** 32) {
      const carry = this.low >= 2 ** 32 ? 1 : 0;
      let pending = this.cache;
      do {
        this.out.push((pending + carry) & 0xff);
        pending = 0xff;
      } while (--this.cacheSize !== 0);
      this.cache = Math.floor(this.low / TOP) & 0xff;
    }
    this.cacheSize++;
    this.low = (this.low % TOP) * 256;
  }

  flush(): void {
    for (let i = 0; i < 5; i++) this.shiftLow();
  }
}

export function lzmaLiterals(data: Uint8Array): Uint8Array {
  const encoder = new RangeEncoder();
  const isMatch = new Uint16Array(POS_STATES).fill(HALF);
  const literals = new Uint16Array((1 << LC) * 0x300).fill(HALF);
  let previous = 0;
  for (let position = 0; position < data.length; position++) {
    encoder.bit(isMatch, position % POS_STATES, 0);
    const base = (previous >>> (8 - LC)) * 0x300;
    const byte = data[position]!;
    let symbol = 1;
    for (let i = 7; i >= 0; i--) {
      const bit = (byte >>> i) & 1;
      encoder.bit(literals, base + symbol, bit);
      symbol = (symbol << 1) | bit;
    }
    previous = byte;
  }
  encoder.flush();
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  // lc 3, lp 0, pb 2, and a dictionary of 1 MiB.
  header[0] = (2 * 5 + 0) * 9 + LC;
  view.setUint32(1, 1 << 20, true);
  view.setBigUint64(5, BigInt(data.length), true);
  const out = new Uint8Array(header.length + encoder.out.length);
  out.set(header);
  out.set(encoder.out, header.length);
  return out;
}
