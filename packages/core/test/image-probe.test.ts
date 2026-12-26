import { describe, expect, it } from 'vitest';
import { deflateSync } from 'node:zlib';
import {
  IMAGE_LIMITS,
  SCALED_IMAGE_SIDE,
  animationFrameAt,
  frameDuration,
} from '../src/images/image-info.ts';
import { pngScanlines } from '../src/images/png.ts';
import { imageSizeProblem, probeImage, readImage } from '../src/images/probe.ts';
import {
  SVG_FILE,
  app1,
  exifOrientationData,
  makeGif,
  makeJpeg,
  makePng,
  makeWebpContainer,
  pngChunk,
  solidPng,
  statingSize,
} from '../../../test-support/images.ts';

const RED = [255, 0, 0, 255] as const;
const PALETTE = [
  [0, 0, 0, 255],
  [255, 0, 0, 255],
  [0, 255, 0, 255],
  [0, 0, 255, 255],
] as const;

function problem(bytes: Uint8Array): string {
  const probe = probeImage(bytes);
  if (probe.ok) throw new Error('The picture was taken.');
  return probe.problem;
}

/** A minimal JPEG structure: SOI, a frame header, a scan with some data, EOI. */
function jpeg(width: number, height: number, end = true): Uint8Array {
  const sof = [
    0xff,
    0xc0,
    0,
    11,
    8,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    1,
    1,
    0x11,
    0,
  ];
  const sos = [0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0];
  const data = [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56];
  return Uint8Array.from([0xff, 0xd8, ...sof, ...sos, ...data, ...(end ? [0xff, 0xd9] : [])]);
}

describe('probeImage', () => {
  it('reads a PNG', () => {
    expect(probeImage(solidPng(7, 5, RED))).toEqual({
      ok: true,
      info: { type: 'png', width: 7, height: 5, frames: 1, durations: [], plays: 1 },
    });
  });

  it('refuses a PNG whose chunk checksum is wrong, or that is cut short', () => {
    const png = solidPng(4, 4, RED);
    const broken = png.slice();
    broken[20] = (broken[20]! + 1) & 0xff;
    expect(problem(broken)).toMatch(/checksum/);
    expect(problem(png.subarray(0, png.length - 8))).toMatch(/cut short/);
  });

  it('refuses a PNG without pixels or with an unknown pixel format', () => {
    const header = new Uint8Array(13);
    new DataView(header.buffer).setUint32(0, 4);
    new DataView(header.buffer).setUint32(4, 4);
    header.set([8, 6], 8);
    const signature = solidPng(1, 1, RED).subarray(0, 8);
    const noData = Uint8Array.from([
      ...signature,
      ...pngChunk('IHDR', header),
      ...pngChunk('IEND', new Uint8Array()),
    ]);
    expect(problem(noData)).toMatch(/no pixels/);
    header[9] = 5;
    const badFormat = Uint8Array.from([...signature, ...pngChunk('IHDR', header)]);
    expect(problem(badFormat)).toMatch(/pixel format/);
  });

  it('refuses a PNG of palette indices without its palette', () => {
    const header = new Uint8Array(13);
    new DataView(header.buffer).setUint32(0, 2);
    new DataView(header.buffer).setUint32(4, 1);
    header.set([8, 3, 0, 0, 0], 8);
    const png = (...chunks: Uint8Array[]) =>
      Uint8Array.from([
        0x89,
        0x50,
        0x4e,
        0x47,
        0x0d,
        0x0a,
        0x1a,
        0x0a,
        ...pngChunk('IHDR', header),
        ...chunks.flatMap((chunk) => [...chunk]),
        ...pngChunk('IEND', new Uint8Array()),
      ]);
    const idat = pngChunk('IDAT', deflateSync(Uint8Array.of(0, 0, 0)));
    expect(problem(png(idat))).toMatch(/no palette/);
    expect(probeImage(png(pngChunk('PLTE', Uint8Array.of(255, 0, 0)), idat)).ok).toBe(true);
  });

  it('gives the rows a PNG must inflate to, interlaced or not', () => {
    const read = readImage(solidPng(10, 3, RED));
    expect(pngScanlines(read.png!)).toEqual([41, 41, 41]);
    // Adam7 of a 3×3 RGBA picture: passes 1 and 4 (a pixel each), 5, 6 (two rows) and 7.
    const interlaced = { ...read.png!, width: 3, height: 3, interlaced: true };
    expect(pngScanlines(interlaced)).toEqual([5, 5, 9, 5, 5, 13]);
  });

  it('reads a JPEG and refuses one cut short', () => {
    expect(probeImage(jpeg(640, 360))).toMatchObject({
      ok: true,
      info: { type: 'jpeg', width: 640, height: 360 },
    });
    expect(problem(jpeg(640, 360, false))).toMatch(/cut short/);
    expect(problem(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]))).toMatch(/no pixels/);
  });

  describe('a JPEG with an EXIF orientation', () => {
    const size = (bytes: Uint8Array): number[] => {
      const probe = probeImage(bytes);
      if (!probe.ok) throw new Error(probe.problem);
      return [probe.info.width, probe.info.height];
    };
    const turned = (orientation: number, order: 'II' | 'MM' = 'II'): Uint8Array =>
      makeJpeg(200, 100, [app1(exifOrientationData(orientation, order))]);

    it.each([
      { orientation: 1, shown: [200, 100] },
      { orientation: 3, shown: [200, 100] },
      { orientation: 5, shown: [100, 200] },
      { orientation: 6, shown: [100, 200] },
      { orientation: 7, shown: [100, 200] },
      { orientation: 8, shown: [100, 200] },
    ])('is $shown at orientation $orientation', ({ orientation, shown }) => {
      expect(size(turned(orientation, 'II'))).toEqual(shown);
      expect(size(turned(orientation, 'MM'))).toEqual(shown);
    });

    it('is as stored without EXIF data, or with an orientation out of range', () => {
      expect(size(makeJpeg(200, 100))).toEqual([200, 100]);
      expect(size(makeJpeg(200, 100, [app1(Uint8Array.of(1, 2, 3))]))).toEqual([200, 100]);
      expect(size(turned(9))).toEqual([200, 100]);
      expect(size(turned(0))).toEqual([200, 100]);
    });

    it('is as stored, and still taken, when its EXIF data cannot be read', () => {
      const whole = exifOrientationData(6);
      const damaged = [
        whole.subarray(0, 20),
        Uint8Array.from([...whole.subarray(0, 6), 0x58, 0x58, ...whole.subarray(8)]),
        Uint8Array.from([...whole.subarray(0, 8), 43, 0, ...whole.subarray(10)]),
        Uint8Array.from([...whole.subarray(0, 30), 4, 0, ...whole.subarray(32)]),
        Uint8Array.from([...whole.subarray(0, 10), 0xff, 0xff, 0xff, 0x7f, ...whole.subarray(14)]),
      ];
      for (const data of damaged)
        expect(size(makeJpeg(200, 100, [app1(data)]))).toEqual([200, 100]);
    });

    it('goes by the first EXIF segment, after any other APP1 segment', () => {
      const xmp = app1(new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\0<x/>'));
      const first = app1(exifOrientationData(6));
      const second = app1(exifOrientationData(1));
      expect(size(makeJpeg(200, 100, [xmp, first, second]))).toEqual([100, 200]);
      const stored = makeJpeg(200, 100);
      const afterScan = [...stored.subarray(0, -2), ...first, 0xff, 0xd9];
      expect(size(Uint8Array.from(afterScan))).toEqual([200, 100]);
    });
  });

  it('reads a GIF animation with its delays and loop count', () => {
    const frames = [10, 50, 0, 120].map((delayMs, n) => ({ pixels: () => n % 4, delayMs }));
    const info = { type: 'gif', width: 3, height: 2, frames: 4, durations: [100, 50, 100, 120] };
    expect(probeImage(makeGif(3, 2, PALETTE, frames, 0))).toEqual({
      ok: true,
      info: { ...info, plays: 0 },
    });
    expect(probeImage(makeGif(3, 2, PALETTE, frames, 2))).toMatchObject({ info: { plays: 3 } });
    expect(probeImage(makeGif(3, 2, PALETTE, frames, null))).toMatchObject({ info: { plays: 1 } });
  });

  it('reads a GIF of one frame as a still picture', () => {
    const gif = makeGif(4, 4, PALETTE, [{ pixels: (x) => x % 4, delayMs: 70 }]);
    expect(probeImage(gif)).toMatchObject({
      ok: true,
      info: { frames: 1, durations: [], plays: 1 },
    });
  });

  it('refuses a GIF whose LZW codes cannot be decoded', () => {
    const gif = makeGif(4, 1, PALETTE, [{ pixels: () => 1, delayMs: 0 }]);
    // The image data's first code (after the code size and block length) becomes 7: not yet in
    // the table.
    const at = gif.indexOf(0x2c, 25) + 10;
    const broken = gif.slice();
    broken[at + 2] = 0x3f;
    expect(problem(broken)).toMatch(/LZW/);
    expect(problem(gif.subarray(0, gif.length - 4))).toMatch(/cut short/);
  });

  /** `gif` with its logical screen set to `width`×`height`. */
  function withScreen(gif: Uint8Array, width: number, height: number): Uint8Array {
    const changed = gif.slice();
    const view = new DataView(changed.buffer);
    view.setUint16(6, width, true);
    view.setUint16(8, height, true);
    return changed;
  }

  /** `gif` with its first image's rectangle set to `left`, `top`, `width`×`height`. */
  function withImage(
    gif: Uint8Array,
    left: number,
    top: number,
    width: number,
    height: number,
  ): Uint8Array {
    const changed = gif.slice();
    const at = changed.indexOf(0x2c, 13 + 12);
    const view = new DataView(changed.buffer);
    view.setUint16(at + 1, left, true);
    view.setUint16(at + 3, top, true);
    view.setUint16(at + 5, width, true);
    view.setUint16(at + 7, height, true);
    return changed;
  }

  it('refuses a GIF whose image does not fit its screen, or gives more pixels than its size', () => {
    const gif = makeGif(4, 2, PALETTE, [{ pixels: () => 1, delayMs: 0 }]);
    expect(probeImage(gif).ok).toBe(true);
    // A tiny screen with a huge image: a decoder would allocate the image's size.
    expect(problem(withImage(withScreen(gif, 1, 1), 0, 0, 65535, 65535))).toMatch(
      /outside the screen/,
    );
    expect(problem(withImage(gif, 1, 0, 4, 2))).toMatch(/outside the screen/);
    expect(problem(withImage(gif, 0, 1, 4, 2))).toMatch(/outside the screen/);
    expect(problem(withImage(gif, 0, 0, 0, 2))).toMatch(/without pixels/);
    // The codes give 8 pixels for an image of 2×2.
    expect(problem(withImage(gif, 0, 0, 2, 2))).toMatch(/more pixels than its size/);
    // Fewer pixels than its size (codes stopping early) is read, as browsers do.
    expect(probeImage(withImage(withScreen(gif, 4, 3), 0, 0, 4, 3)).ok).toBe(true);
  });

  it('refuses a GIF or WebP of too many frames without reading them all', () => {
    const frame = { pixels: () => 0, delayMs: 20 };
    const gif = makeGif(
      1,
      1,
      PALETTE,
      Array.from({ length: 100_000 }, () => frame),
    );
    expect(problem(gif)).toMatch(/more than 1000 frames/);
    const webp = makeWebpContainer(
      2,
      2,
      Array.from({ length: IMAGE_LIMITS.frames + 1 }, () => 50),
    );
    expect(problem(webp)).toMatch(/more than 1000 frames/);
  });

  it('refuses an animation of more pixels in all its frames than the limit', () => {
    const frames = Array.from({ length: 501 }, () => ({ pixels: () => 0, delayMs: 20 }));
    // 501 frames of 2000×1000: a little more than 1,000 million pixels.
    const gif = withScreen(makeGif(1, 1, PALETTE, frames), 2000, 1000);
    expect(problem(gif)).toMatch(/1000 million pixels in all/);
    expect(probeImage(withScreen(makeGif(1, 1, PALETTE, frames.slice(1)), 2000, 1000)).ok).toBe(
      true,
    );
  });

  it('reads WebP containers, still and animated', () => {
    expect(probeImage(makeWebpContainer(30, 20))).toMatchObject({
      ok: true,
      info: { type: 'webp', width: 30, height: 20, frames: 1, plays: 1 },
    });
    expect(probeImage(makeWebpContainer(30, 20, [40, 5, 200], 3))).toEqual({
      ok: true,
      info: { type: 'webp', width: 30, height: 20, frames: 3, durations: [40, 100, 200], plays: 3 },
    });
  });

  it('refuses SVG and files whose first bytes are of no picture, whatever their name', () => {
    expect(problem(SVG_FILE)).toMatch(/not a PNG, JPEG, WebP or GIF/);
    expect(problem(new TextEncoder().encode('GIF8 not really'))).toMatch(/not a PNG/);
    // A video is no picture.
    expect(problem(Uint8Array.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0, 0, 0, 0]))).toMatch(
      /not a PNG/,
    );
  });

  it('refuses pictures beyond the limits', () => {
    const wide = makePng(IMAGE_LIMITS.side + 1, 1, () => RED, {
      raw: new Uint8Array(0),
    });
    expect(problem(wide)).toMatch(/8192 pixels a side/);
    const many = makePng(8000, 6000, () => RED, { raw: new Uint8Array(0) });
    expect(problem(many)).toMatch(/40 million pixels/);
    const frames = Array.from({ length: IMAGE_LIMITS.frames + 1 }, () => ({
      pixels: () => 0,
      delayMs: 20,
    }));
    expect(problem(makeGif(1, 1, PALETTE, frames))).toMatch(/1000 frames/);
    const big = new Uint8Array(IMAGE_LIMITS.bytes + 1);
    big.set(solidPng(1, 1, RED));
    expect(problem(big)).toMatch(/larger than 128 MB/);
  });

  it('answers every cut-short or garbled file with a refusal, never an exception', () => {
    const files = [
      solidPng(3, 3, RED),
      jpeg(8, 8),
      makeGif(3, 3, PALETTE, [
        { pixels: (x) => x, delayMs: 20 },
        { pixels: () => 2, delayMs: 30 },
      ]),
      makeWebpContainer(5, 5, [30, 40]),
    ];
    for (const file of files) {
      for (let length = 0; length < file.length; length++) {
        expect(() => probeImage(file.subarray(0, length))).not.toThrow();
      }
      for (let at = 0; at < file.length; at++) {
        const garbled = file.slice();
        garbled[at] = garbled[at]! ^ 0xa5;
        expect(() => probeImage(garbled)).not.toThrow();
      }
    }
  });

  it('never inflates anything itself (a PNG of wrong data still reads)', () => {
    const png = makePng(2, 2, () => RED, { raw: deflateSync(new Uint8Array(3)) });
    expect(probeImage(png).ok).toBe(true);
  });
});

describe('animationFrameAt', () => {
  const durations = [100, 50, 250];

  it('shows each frame for its duration, looping for ever', () => {
    const at = (time: number) => animationFrameAt(durations, 0, time);
    expect([0, 99.9, 100, 149, 150, 399, 400, 500, 4000 + 160].map(at)).toEqual([
      0, 0, 1, 1, 2, 2, 0, 1, 2,
    ]);
  });

  it('stops on the last frame after its plays, and starts on the first', () => {
    expect(animationFrameAt(durations, 2, 799)).toBe(2);
    expect(animationFrameAt(durations, 2, 800)).toBe(2);
    expect(animationFrameAt(durations, 2, 10_000)).toBe(2);
    expect(animationFrameAt(durations, 2, 450)).toBe(0);
    expect(animationFrameAt(durations, 0, -50)).toBe(0);
    expect(animationFrameAt([], 0, 500)).toBe(0);
  });

  it('depends on the time only, not on the order times are asked in', () => {
    const times = Array.from({ length: 200 }, (_, i) => (i * 37.3) % 2000);
    const forward = times.map((time) => animationFrameAt(durations, 0, time));
    const backward = [...times].reverse().map((time) => animationFrameAt(durations, 0, time));
    expect(backward.reverse()).toEqual(forward);
  });

  it('shows frames of 10 ms or less for 100 ms, as browsers do', () => {
    expect([0, 10, 11, 70].map(frameDuration)).toEqual([100, 100, 11, 70]);
  });
});

describe('imageSizeProblem', () => {
  /** A BMP file header and a DIB header (`BITMAPINFOHEADER`, or the 12-byte core header) of the size, with no pixels. */
  function bmp(width: number, height: number, core = false): Uint8Array {
    const bytes = new Uint8Array(core ? 26 : 54);
    const view = new DataView(bytes.buffer);
    bytes.set([0x42, 0x4d]);
    view.setUint32(14, core ? 12 : 40, true);
    if (core) {
      view.setUint16(18, width, true);
      view.setUint16(20, height, true);
    } else {
      view.setInt32(18, width, true);
      view.setInt32(22, height, true);
    }
    return bytes;
  }

  it('takes a picture within the limits', () => {
    expect(imageSizeProblem(solidPng(4, 4, RED))).toBeNull();
    expect(imageSizeProblem(statingSize(solidPng(4, 4, RED), 8192, 4000))).toBeNull();
  });

  it('refuses a PNG whose header states a size beyond the limits, without reading its pixels', () => {
    const png = solidPng(4, 4, RED);
    expect(imageSizeProblem(statingSize(png, 8193, 1))).toMatch(/8192 pixels a side/);
    expect(imageSizeProblem(statingSize(png, 8000, 8000))).toMatch(/million pixels/);
    expect(imageSizeProblem(statingSize(png, 0, 5))).toMatch(/no pixels/);
  });

  it('takes a longer side where it is asked to, and holds every other limit', () => {
    const png = solidPng(4, 4, RED);
    const problem = (width: number, height: number): string | null =>
      imageSizeProblem(statingSize(png, width, height), SCALED_IMAGE_SIDE);
    expect(problem(10_240, 855)).toBeNull();
    expect(problem(1, SCALED_IMAGE_SIDE)).toBeNull();
    expect(problem(SCALED_IMAGE_SIDE + 1, 1)).toMatch(/32767 pixels a side/);
    expect(problem(10_000, 4001)).toMatch(/million pixels/);
    expect(problem(0, 5)).toMatch(/no pixels/);
  });

  it('does not refuse a PNG that only has a wrong checksum, which browsers show', () => {
    expect(imageSizeProblem(statingSize(solidPng(4, 4, RED), 100, 100))).toBeNull();
  });

  it('reads a JPEG by its frame header alone: one cut short is taken, a huge one is not', () => {
    expect(imageSizeProblem(jpeg(100, 100))).toBeNull();
    const whole = jpeg(100, 100);
    expect(imageSizeProblem(whole.subarray(0, whole.length - 12))).toBeNull(); // no scan, no end
    expect(imageSizeProblem(jpeg(9000, 10))).toMatch(/8192 pixels a side/);
    expect(imageSizeProblem(jpeg(8000, 8000, false))).toMatch(/million pixels/);
    // Cut off before the frame header can be read.
    expect(imageSizeProblem(whole.subarray(0, 8))).toMatch(/header cannot be read/);
  });

  it('reads a JPEG whose frame header follows other segments', () => {
    const whole = jpeg(640, 480);
    const comment = Uint8Array.from([0xff, 0xfe, 0, 6, 1, 2, 3, 4]);
    const withComment = Uint8Array.from([
      ...whole.subarray(0, 2),
      ...comment,
      ...whole.subarray(2),
    ]);
    expect(imageSizeProblem(withComment)).toBeNull();
  });

  it('takes a small BMP, of either header kind, and refuses a huge one', () => {
    expect(imageSizeProblem(bmp(640, 480))).toBeNull();
    expect(imageSizeProblem(bmp(640, -480))).toBeNull();
    expect(imageSizeProblem(bmp(64, 48, true))).toBeNull();
    expect(imageSizeProblem(bmp(30000, 30000))).toMatch(/8192 pixels a side/);
    expect(imageSizeProblem(bmp(8000, -8000))).toMatch(/million pixels/);
  });

  it('judges a GIF and a WebP by their headers', () => {
    expect(
      imageSizeProblem(makeGif(5, 4, PALETTE, [{ pixels: () => 0, delayMs: 100 }])),
    ).toBeNull();
    expect(imageSizeProblem(makeWebpContainer(50, 40))).toBeNull();
    expect(imageSizeProblem(makeWebpContainer(9000, 10))).toMatch(/8192 pixels a side/);
    expect(imageSizeProblem(makeWebpContainer(100, 100, [100, 100]))).toBeNull();
  });

  it('refuses what is no picture, and a file larger than the limit', () => {
    expect(imageSizeProblem(SVG_FILE)).toMatch(/header cannot be read/);
    expect(imageSizeProblem(new Uint8Array(0))).toMatch(/header cannot be read/);
    expect(imageSizeProblem(new Uint8Array(IMAGE_LIMITS.bytes + 1))).toMatch(/larger than 128 MB/);
  });
});
