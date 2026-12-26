/**
 * Small pictures made in code for the tests (no picture files of anyone else's): PNG files of
 * plain colours, GIF files with frames, delays and a loop count, and WebP containers whose
 * bitstream headers are right (their compressed pixels are not, so only readers of the container
 * take them), and JPEG structures with EXIF segments (with no real pixels either).
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const ascii = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0));

/**
 * `data` as a zlib stream of stored (uncompressed) blocks: what PNG files hold, made without a
 * compressor so that the pages' tests can use it too.
 */
function zlibStored(data: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [Uint8Array.of(0x78, 0x01)];
  for (let at = 0; at === 0 || at < data.length; at += 0xffff) {
    const block = data.subarray(at, at + 0xffff);
    const final = at + 0xffff >= data.length ? 1 : 0;
    const n = block.length;
    parts.push(Uint8Array.of(final, n & 0xff, n >> 8, ~n & 0xff, (~n >> 8) & 0xff), block);
  }
  let a = 1;
  let b = 0;
  for (const byte of data) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  const adler = ((b << 16) | a) >>> 0;
  parts.push(Uint8Array.of(adler >>> 24, (adler >> 16) & 0xff, (adler >> 8) & 0xff, adler & 0xff));
  return concat(parts);
}

/** A PNG chunk with its length and CRC. */
export function pngChunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  out.set(ascii(type), 4);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

/** An RGBA colour as four bytes. */
export type Rgba = readonly [number, number, number, number];

/**
 * A PNG file (8-bit RGBA, not interlaced) of `width`×`height` whose pixel at (x, y) is
 * `pixel(x, y)`. `options.raw` replaces the inflated pixel data, `options.idat` the compressed
 * data (to make wrong files).
 */
export function makePng(
  width: number,
  height: number,
  pixel: (x: number, y: number) => Rgba,
  options: { raw?: Uint8Array; idat?: Uint8Array } = {},
): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 6, 0, 0, 0], 8);
  let raw = options.raw;
  if (raw === undefined) {
    raw = new Uint8Array(height * (1 + width * 4));
    let at = 0;
    for (let y = 0; y < height; y++) {
      raw[at++] = 0;
      for (let x = 0; x < width; x++) {
        raw.set(pixel(x, y), at);
        at += 4;
      }
    }
  }
  return concat([
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    pngChunk('IHDR', header),
    pngChunk('IDAT', options.idat ?? zlibStored(raw)),
    pngChunk('IEND', new Uint8Array()),
  ]);
}

/** A PNG of one colour. */
export function solidPng(width: number, height: number, colour: Rgba): Uint8Array {
  return makePng(width, height, () => colour);
}

/** One frame of a GIF: its pixels as indexes of the palette (0–3) and its delay, ms. */
export interface GifFrame {
  readonly pixels: (x: number, y: number) => number;
  readonly delayMs: number;
}

/**
 * LZW codes for `indexes` with 2-bit colours: a clear code before every pair of pixels keeps
 * the table (and the code width, 3 bits) from growing, which every decoder reads.
 */
function lzw(indexes: readonly number[]): Uint8Array[] {
  const CLEAR = 4;
  const END = 5;
  const codes: number[] = [];
  for (let i = 0; i < indexes.length; i += 2) {
    codes.push(CLEAR, indexes[i]!);
    if (i + 1 < indexes.length) codes.push(indexes[i + 1]!);
  }
  codes.push(END);
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const code of codes) {
    buffer |= code << bits;
    bits += 3;
    while (bits >= 8) {
      bytes.push(buffer & 0xff);
      buffer >>= 8;
      bits -= 8;
    }
  }
  if (bits > 0) bytes.push(buffer & 0xff);
  const blocks: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += 255) {
    const part = bytes.slice(i, i + 255);
    blocks.push(Uint8Array.of(part.length, ...part));
  }
  return blocks;
}

export function statingSize(png: Uint8Array, width: number, height: number): Uint8Array {
  const copy = png.slice();
  const view = new DataView(copy.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return copy;
}

/**
 * A GIF of `width`×`height` with a palette of four colours and `frames`, looping `loops` times
 * after the first play (0: for ever; null: no loop extension, it plays once).
 */
export function makeGif(
  width: number,
  height: number,
  palette: readonly [Rgba, Rgba, Rgba, Rgba],
  frames: readonly GifFrame[],
  loops: number | null = 0,
): Uint8Array {
  const parts: Uint8Array[] = [ascii('GIF89a')];
  // The logical screen with a global table of 4 colours (2 bits).
  parts.push(Uint8Array.of(width & 0xff, width >> 8, height & 0xff, height >> 8, 0x81, 0, 0));
  parts.push(Uint8Array.from(palette.flatMap((colour) => colour.slice(0, 3))));
  if (loops !== null) {
    parts.push(Uint8Array.of(0x21, 0xff, 11), ascii('NETSCAPE2.0'));
    parts.push(Uint8Array.of(3, 1, loops & 0xff, loops >> 8, 0));
  }
  for (const frame of frames) {
    const delay = Math.round(frame.delayMs / 10);
    parts.push(Uint8Array.of(0x21, 0xf9, 4, 0, delay & 0xff, delay >> 8, 0, 0));
    parts.push(
      Uint8Array.of(0x2c, 0, 0, 0, 0, width & 0xff, width >> 8, height & 0xff, height >> 8, 0),
    );
    const indexes: number[] = [];
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) indexes.push(frame.pixels(x, y));
    parts.push(Uint8Array.of(2), ...lzw(indexes), Uint8Array.of(0));
  }
  parts.push(Uint8Array.of(0x3b));
  return concat(parts);
}

function riffChunk(type: string, body: Uint8Array): Uint8Array {
  const header = new Uint8Array(8);
  header.set(ascii(type), 0);
  new DataView(header.buffer).setUint32(4, body.length, true);
  return concat([header, body, body.length & 1 ? new Uint8Array(1) : new Uint8Array()]);
}

/** A `VP8L` chunk of `width`×`height` (right header, made-up pixels). */
function losslessChunk(width: number, height: number): Uint8Array {
  const body = new Uint8Array(12);
  body[0] = 0x2f;
  new DataView(body.buffer).setUint32(1, ((width - 1) | ((height - 1) << 14)) >>> 0, true);
  return riffChunk('VP8L', body);
}

function u24(value: number): number[] {
  return [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff];
}

/**
 * A WebP container of `width`×`height`: a still lossless picture, or, with `frames` (durations,
 * ms), an animation that plays `loops` times (0: for ever).
 */
export function makeWebpContainer(
  width: number,
  height: number,
  frames: readonly number[] = [],
  loops = 0,
): Uint8Array {
  let chunks: Uint8Array[];
  if (frames.length === 0) {
    chunks = [losslessChunk(width, height)];
  } else {
    chunks = [
      riffChunk('VP8X', Uint8Array.of(0x02, 0, 0, 0, ...u24(width - 1), ...u24(height - 1))),
      riffChunk('ANIM', Uint8Array.of(0, 0, 0, 0, loops & 0xff, loops >> 8)),
      ...frames.map((duration) =>
        riffChunk(
          'ANMF',
          concat([
            Uint8Array.of(
              0,
              0,
              0,
              0,
              0,
              0,
              ...u24(width - 1),
              ...u24(height - 1),
              ...u24(duration),
              0,
            ),
            losslessChunk(width, height),
          ]),
        ),
      ),
    ];
  }
  const body = concat([ascii('WEBP'), ...chunks]);
  return concat([
    ascii('RIFF'),
    Uint8Array.from(u24(body.length).concat(body.length >>> 24)),
    body,
  ]);
}

/**
 * A JPEG structure of `width`×`height` as stored (SOI, `segments`, a frame header, a scan with a
 * little data, EOI); its pixels are not real ones.
 */
export function makeJpeg(
  width: number,
  height: number,
  segments: readonly Uint8Array[] = [],
): Uint8Array {
  const frame = [0xff, 0xc0, 0, 11, 8, height >> 8, height & 0xff, width >> 8, width & 0xff];
  const scan = [0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0];
  return concat([
    Uint8Array.of(0xff, 0xd8),
    ...segments,
    Uint8Array.of(...frame, 1, 1, 0x11, 0, ...scan, 0x12, 0xff, 0x00, 0x34, 0xff, 0xd9),
  ]);
}

/** A JPEG `APP1` segment holding `data`. */
export function app1(data: Uint8Array): Uint8Array {
  const length = data.length + 2;
  return concat([Uint8Array.of(0xff, 0xe1, length >> 8, length & 0xff), data]);
}

/**
 * EXIF data (for {@link app1}) whose first directory has an Orientation of `orientation`, in
 * the byte order `order` (`II` little-endian, `MM` big-endian), after an entry of another tag.
 */
export function exifOrientationData(orientation: number, order: 'II' | 'MM' = 'II'): Uint8Array {
  const little = order === 'II';
  const tiff = new DataView(new ArrayBuffer(8 + 2 + 2 * 12 + 4));
  tiff.setUint8(0, order.charCodeAt(0));
  tiff.setUint8(1, order.charCodeAt(1));
  tiff.setUint16(2, 42, little);
  tiff.setUint32(4, 8, little);
  tiff.setUint16(8, 2, little);
  // ImageWidth, a LONG, then Orientation, a SHORT.
  tiff.setUint16(10, 0x0100, little);
  tiff.setUint16(12, 4, little);
  tiff.setUint32(14, 1, little);
  tiff.setUint32(18, 640, little);
  tiff.setUint16(22, 0x0112, little);
  tiff.setUint16(24, 3, little);
  tiff.setUint32(26, 1, little);
  tiff.setUint16(30, orientation, little);
  return concat([ascii('Exif'), Uint8Array.of(0, 0), new Uint8Array(tiff.buffer)]);
}

/** A small SVG file (refused whatever its name). */
export const SVG_FILE = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><script>1</script></svg>',
);
