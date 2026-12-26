/** Vorbis headers made bit by bit, as the Vorbis I specification lays them out. */

/** Writes bits least significant first, as Vorbis packs them. */
class BitWriter {
  readonly bits: number[] = [];
  write(value: number, count: number): this {
    for (let i = 0; i < count; i++) this.bits.push(Math.floor(value / 2 ** i) % 2);
    return this;
  }
  bytes(): Uint8Array {
    const out = new Uint8Array(Math.ceil(this.bits.length / 8));
    this.bits.forEach((bit, i) => {
      out[i >> 3]! |= bit << (i & 7);
    });
    return out;
  }
}

const VORBIS = Uint8Array.from('vorbis', (c) => c.charCodeAt(0));
const withPrefix = (type: number, body: Uint8Array): Uint8Array =>
  Uint8Array.from([type, ...VORBIS, ...body]);

function identification(channels: number, rate: number, small: number, large: number): Uint8Array {
  const w = new BitWriter().write(0, 32).write(channels, 8).write(rate, 32);
  w.write(0, 32).write(0, 32).write(0, 32).write(small, 4).write(large, 4).write(1, 8);
  return withPrefix(1, w.bytes());
}

export interface SetupOptions {
  channels: number;
  /** Whether each mode uses the long block. */
  modes: boolean[];
  ordered?: boolean;
  lookup?: 0 | 1 | 2;
  coupling?: boolean;
  floorType?: 0 | 1;
  /** The dimensions of the codebook (1 by default). */
  dimensions?: number;
  /** The sample rate the identification header gives (44,100 by default). */
  rate?: number;
}

/** A setup header with one codebook, one floor, one residue, one mapping and the given modes. */
function setup(options: SetupOptions): Uint8Array {
  const w = new BitWriter();
  w.write(0, 8); // one codebook
  w.write(0x564342, 24)
    .write(options.dimensions ?? 1, 16)
    .write(4, 24);
  if (options.ordered) {
    // Ordered: the first length, then runs of 2, 2 entries.
    w.write(1, 1).write(0, 5);
    w.write(2, 3).write(2, 2);
  } else {
    w.write(0, 1).write(0, 1);
    for (let i = 0; i < 4; i++) w.write(0, 5);
  }
  w.write(options.lookup ?? 0, 4);
  if (options.lookup) {
    // lookup1_values(4 entries, 1 dimension) is 4; lookup2 has 4 * 1 values of 3 bits.
    w.write(0, 32).write(0, 32).write(2, 4).write(0, 1);
    w.write(0, options.lookup === 1 ? 4 * 3 : 4 * 3);
  }
  w.write(0, 6).write(0, 16); // one time domain transform
  w.write(0, 6); // one floor
  if (options.floorType === 0) {
    w.write(0, 16).write(0, 8).write(0, 16).write(0, 16).write(0, 6).write(0, 8).write(1, 4);
    w.write(0, 8 * 2);
  } else {
    w.write(1, 16).write(1, 5).write(0, 4); // one partition of class 0
    w.write(0, 3).write(1, 2).write(0, 8); // class 0: 1 dimension, 1 subclass bit, master book
    w.write(0, 8 * 2); // two subclass books
    w.write(0, 2)
      .write(3, 4)
      .write(0, 3 * 1); // multiplier, range bits 3, one X value
  }
  w.write(0, 6).write(0, 16).write(0, 24).write(0, 24).write(0, 24); // one residue
  w.write(0, 6).write(0, 8).write(0, 3).write(0, 1); // one classification, class book, cascade
  w.write(0, 6).write(0, 16).write(0, 1); // one mapping, one submap
  if (options.coupling) w.write(1, 1).write(0, 8).write(0, 1).write(0, 1);
  else w.write(0, 1);
  w.write(0, 2).write(0, 24); // reserved, submap 0's three numbers
  w.write(options.modes.length - 1, 6);
  for (const long of options.modes)
    w.write(long ? 1 : 0, 1)
      .write(0, 16)
      .write(0, 16)
      .write(0, 8);
  w.write(1, 1);
  return withPrefix(5, w.bytes());
}

/** A `CodecPrivate` of the three headers in Xiph lacing. */
function codecPrivate(...headers: Uint8Array[]): Uint8Array {
  const lace = (size: number): number[] => [...Array(Math.floor(size / 255)).fill(255), size % 255];
  return Uint8Array.from([
    2,
    ...lace(headers[0]!.length),
    ...lace(headers[1]!.length),
    ...headers.flatMap((header) => [...header]),
  ]);
}

const comment = withPrefix(3, new Uint8Array(8));
/** The three headers of a stream (of 44.1 kHz unless `rate` says) with a short block of 256 and a long one of 2048. */
export const vorbisConfig = (options: SetupOptions): Uint8Array =>
  codecPrivate(
    identification(options.channels, options.rate ?? 44100, 8, 11),
    comment,
    setup(options),
  );
