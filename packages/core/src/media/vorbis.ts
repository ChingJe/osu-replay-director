/**
 * How many samples each packet of a Vorbis stream gives, from the stream's headers and the first
 * byte of each packet, following the Vorbis I specification (Xiph.Org, "Vorbis I specification",
 * sections 4 and 1.3.2). A container does not say: the packets are of two block sizes, chosen
 * packet by packet by a mode the setup header defines, and each packet gives the samples from the
 * middle of the window before it to the middle of its own: a quarter of the previous block size
 * and a quarter of its own. The first packet gives nothing.
 *
 * To know which block size a mode has, the setup header is read to its end (its codebooks, time
 * domain transforms, floors, residues and mappings only have to be walked over, not understood),
 * where the modes are. Bits are read least significant first, as Vorbis packs them.
 */

import { VideoProblem } from './video-info.ts';

/** What the headers say that the sample counts need. */
export interface VorbisLayout {
  /** The short and long block sizes, samples. */
  readonly blocksizes: readonly [number, number];
  /** For each mode, whether it uses the long block size. */
  readonly longModes: readonly boolean[];
  readonly channels: number;
  readonly sampleRate: number;
}

class Bits {
  #bit = 0;
  readonly #bytes: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }

  /** The next `count` (at most 32) bits as a number, the first read being the least significant. */
  read(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i++) {
      const byte = this.#bytes[this.#bit >> 3];
      if (byte === undefined) throw new VideoProblem('The Vorbis headers are cut short.');
      value += ((byte >> (this.#bit & 7)) & 1) * 2 ** i;
      this.#bit++;
    }
    return value;
  }

  /** Passes over `count` bits. */
  skip(count: number): void {
    if (this.#bit + count > this.#bytes.length * 8) {
      throw new VideoProblem('The Vorbis headers are cut short.');
    }
    this.#bit += count;
  }
}

/** The number of bits that hold `value`: 0 for 0 (the specification's `ilog`). */
function ilog(value: number): number {
  return value <= 0 ? 0 : Math.floor(Math.log2(value)) + 1;
}

/** The greatest `r` with `r` to the power `dimensions` at most `entries` (the specification's `lookup1_values`). */
function lookup1Values(entries: number, dimensions: number): number {
  let r = Math.floor(entries ** (1 / dimensions));
  while ((r + 1) ** dimensions <= entries) r++;
  while (r > 0 && r ** dimensions > entries) r--;
  return r;
}

const bad = (what: string): VideoProblem =>
  new VideoProblem(`The Vorbis headers are damaged (${what}).`);

/** Walks over a codebook (section 3.2.1). */
function codebook(bits: Bits): void {
  if (bits.read(24) !== 0x564342) throw bad('a codebook is out of place');
  const dimensions = bits.read(16);
  const entries = bits.read(24);
  if (bits.read(1) === 0) {
    const sparse = bits.read(1) === 1;
    for (let entry = 0; entry < entries; entry++) {
      if (!sparse || bits.read(1) === 1) bits.skip(5);
    }
  } else {
    bits.skip(5);
    for (let entry = 0; entry < entries;) entry += bits.read(ilog(entries - entry));
  }
  const lookup = bits.read(4);
  if (lookup > 2) throw bad('a codebook has an unknown lookup');
  if (lookup === 1 && dimensions === 0) throw bad('a codebook has no dimensions');
  if (lookup > 0) {
    bits.skip(32 + 32);
    const valueBits = bits.read(4) + 1;
    bits.skip(1);
    const values = lookup === 1 ? lookup1Values(entries, dimensions) : entries * dimensions;
    bits.skip(values * valueBits);
  }
}

/** Walks over a floor (section 6 and 7). */
function floor(bits: Bits): void {
  const type = bits.read(16);
  if (type === 0) {
    bits.skip(8 + 16 + 16 + 6 + 8);
    bits.skip((bits.read(4) + 1) * 8);
    return;
  }
  if (type !== 1) throw bad('a floor is of an unknown type');
  const partitions = bits.read(5);
  const classes: number[] = [];
  let highest = -1;
  for (let i = 0; i < partitions; i++) {
    classes.push(bits.read(4));
    highest = Math.max(highest, classes[i]!);
  }
  const dimensions: number[] = [];
  for (let c = 0; c <= highest; c++) {
    dimensions.push(bits.read(3) + 1);
    const subclasses = bits.read(2);
    if (subclasses !== 0) bits.skip(8);
    bits.skip(2 ** subclasses * 8);
  }
  bits.skip(2);
  const rangeBits = bits.read(4);
  for (const c of classes) bits.skip(dimensions[c]! * rangeBits);
}

/** Walks over a residue (section 8). */
function residue(bits: Bits): void {
  if (bits.read(16) > 2) throw bad('a residue is of an unknown type');
  bits.skip(24 + 24 + 24);
  const classifications = bits.read(6) + 1;
  bits.skip(8);
  let books = 0;
  for (let i = 0; i < classifications; i++) {
    let cascade = bits.read(3);
    if (bits.read(1) === 1) cascade += bits.read(5) * 8;
    for (let j = 0; j < 8; j++) if ((cascade >> j) & 1) books++;
  }
  bits.skip(books * 8);
}

/** Walks over a mapping (section 4.2.4). */
function mapping(bits: Bits, channels: number): void {
  if (bits.read(16) !== 0) throw bad('a mapping is of an unknown type');
  const submaps = bits.read(1) === 1 ? bits.read(4) + 1 : 1;
  if (bits.read(1) === 1) {
    const steps = bits.read(8) + 1;
    bits.skip(steps * 2 * ilog(channels - 1));
  }
  if (bits.read(2) !== 0) throw bad('a mapping has reserved bits set');
  if (submaps > 1) bits.skip(channels * 4);
  bits.skip(submaps * 24);
}

/** The first three packets of Vorbis headers in a Matroska `CodecPrivate` (Xiph lacing), or null when it is not one. */
function splitHeaders(config: Uint8Array): [Uint8Array, Uint8Array, Uint8Array] | null {
  if (config.length < 3 || config[0] !== 2) return null;
  let at = 1;
  const sizes: number[] = [];
  for (let i = 0; i < 2; i++) {
    let size = 0;
    let byte: number;
    do {
      byte = config[at++] ?? 0;
      size += byte;
    } while (byte === 255 && at < config.length);
    sizes.push(size);
  }
  const first = config.subarray(at, at + sizes[0]!);
  const second = config.subarray(at + sizes[0]!, at + sizes[0]! + sizes[1]!);
  const third = config.subarray(at + sizes[0]! + sizes[1]!);
  return first.length === sizes[0] && second.length === sizes[1] && third.length > 0
    ? [first, second, third]
    : null;
}

const PREFIX = [0x76, 0x6f, 0x72, 0x62, 0x69, 0x73] as const;

/**
 * What the headers in a Matroska track's `CodecPrivate` say of the stream; null when they cannot
 * be read as the three Vorbis headers.
 */
export function readVorbisLayout(config: Uint8Array): VorbisLayout | null {
  const headers = splitHeaders(config);
  if (headers === null) return null;
  const [identification, , setup] = headers;
  if (
    identification.length < 30 ||
    identification[0] !== 1 ||
    setup[0] !== 5 ||
    !PREFIX.every((byte, i) => identification[1 + i] === byte && setup[1 + i] === byte)
  ) {
    return null;
  }
  try {
    const id = new Bits(identification.subarray(7));
    id.skip(32);
    const channels = id.read(8);
    const sampleRate = id.read(32);
    id.skip(96);
    const small = id.read(4);
    const large = id.read(4);
    if (channels < 1 || small < 6 || large < small || large > 13) return null;
    const bits = new Bits(setup.subarray(7));
    const books = bits.read(8) + 1;
    for (let i = 0; i < books; i++) codebook(bits);
    const transforms = bits.read(6) + 1;
    bits.skip(transforms * 16);
    const floors = bits.read(6) + 1;
    for (let i = 0; i < floors; i++) floor(bits);
    const residues = bits.read(6) + 1;
    for (let i = 0; i < residues; i++) residue(bits);
    const mappings = bits.read(6) + 1;
    for (let i = 0; i < mappings; i++) mapping(bits, channels);
    const modes = bits.read(6) + 1;
    const longModes: boolean[] = [];
    for (let i = 0; i < modes; i++) {
      longModes.push(bits.read(1) === 1);
      bits.skip(16 + 16 + 8);
    }
    if (bits.read(1) !== 1) return null;
    return { blocksizes: [2 ** small, 2 ** large], longModes, channels, sampleRate };
  } catch (error) {
    if (error instanceof VideoProblem) return null;
    throw error;
  }
}

/**
 * For each packet, the number of the decoded sample a decoder started at that packet gives
 * first, and the number of samples all give: the packet before the first one is the first one
 * (a decoder that has not seen a window before it gives nothing for the packet), so these are
 * the sums of the samples the packets up to and including each give. `firstByte(i)` is the first
 * byte of packet `i`.
 */
export function vorbisPacketStarts(
  layout: VorbisLayout,
  count: number,
  firstByte: (index: number) => number,
): { starts: Float64Array; total: number } {
  const starts = new Float64Array(count);
  const modeBits = ilog(layout.longModes.length - 1);
  let total = 0;
  let previous = 0;
  for (let i = 0; i < count; i++) {
    const byte = firstByte(i);
    // An audio packet starts with a 0 bit, then the mode number.
    if ((byte & 1) === 0) {
      const mode = (byte >> 1) & (2 ** modeBits - 1);
      const size = layout.blocksizes[layout.longModes[mode] ? 1 : 0];
      if (i > 0) total += previous / 4 + size / 4;
      previous = size;
    }
    starts[i] = total;
  }
  return { starts, total };
}
