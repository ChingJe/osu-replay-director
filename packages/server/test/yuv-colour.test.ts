import { expect, it } from 'vitest';
import type { YuvLayout } from '@ord/core';
import { describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
import { testCard } from '../../../test-support/frame-card.ts';
import {
  ffmpegRgbaToYuv,
  frameError,
  planeError,
  rgbaToYuv,
} from '../../../test-support/yuv-reference.ts';

// The conversion the packing shader makes (`rgbaToYuv` is its plain TypeScript twin) against
// the conversion the ffmpeg route used to make (`scale=out_color_matrix=bt709:out_range=tv`).
describeWithFfmpeg('the YUV 4:2:0 conversion against ffmpeg', () => {
  const WIDTH = 512;
  const HEIGHT = 256;
  const card = testCard(WIDTH, HEIGHT);

  it.each(['yuv420p', 'nv12'] as const)('matches ffmpeg on the test card as %s', (layout) => {
    const ours = rgbaToYuv(card.rgba, WIDTH, HEIGHT, layout);
    const theirs = ffmpegRgbaToYuv(card.rgba, WIDTH, HEIGHT, layout);
    expect(ours.length).toBe(theirs.length);
    const total = frameError(ours, theirs, WIDTH, HEIGHT);
    console.info(
      `${layout}: Y max ${total.y.max} PSNR ${total.y.psnr.toFixed(1)} dB; ` +
        `chroma max ${total.chroma.max} PSNR ${total.chroma.psnr.toFixed(1)} dB`,
    );
    expect(total.y.max).toBeLessThanOrEqual(1);
    expect(total.y.psnr).toBeGreaterThan(50);
    expect(total.chroma.psnr).toBeGreaterThan(45);
    // Chroma band by band: the flat areas (grey ramp, colour blocks) to within a level.
    const chromaRows = HEIGHT / 2;
    for (const [name, from, to] of card.bands) {
      const rows = (to - from) / 2;
      const start = from / 2;
      const area = (offset: number, columns: number) =>
        planeError(
          ours,
          theirs,
          WIDTH * HEIGHT + offset + start * columns,
          WIDTH * HEIGHT + offset + (start + rows) * columns,
        );
      // `yuv420p` has U then V planes of half the width; `nv12` one plane of the full width.
      const errors =
        layout === 'yuv420p'
          ? [area(0, WIDTH / 2), area((WIDTH / 2) * chromaRows, WIDTH / 2)]
          : [area(0, WIDTH)];
      for (const error of errors) {
        expect(error.psnr, name).toBeGreaterThan(45);
        if (name === 'ramp' || name === 'blocks') expect(error.max, name).toBeLessThanOrEqual(1);
      }
    }
  });

  it('keeps the primaries, white and black at the limited range of BT.709', () => {
    type Triple = readonly [number, number, number];
    const colours: Array<readonly [Triple, Triple]> = [
      [
        [0, 0, 0],
        [16, 128, 128],
      ],
      [
        [255, 255, 255],
        [235, 128, 128],
      ],
      [
        [255, 0, 0],
        [63, 102, 240],
      ],
      [
        [0, 255, 0],
        [173, 42, 26],
      ],
      [
        [0, 0, 255],
        [32, 240, 118],
      ],
    ];
    for (const [rgb, [y, u, v]] of colours) {
      const rgba = new Uint8Array(8 * 8 * 4);
      for (let i = 0; i < 64; i++) rgba.set([rgb[0], rgb[1], rgb[2], 255], i * 4);
      const layouts: YuvLayout[] = ['yuv420p', 'nv12'];
      for (const layout of layouts) {
        const packed = rgbaToYuv(rgba, 8, 8, layout);
        const chroma =
          layout === 'yuv420p' ? [packed[64]!, packed[64 + 16]!] : [packed[64]!, packed[65]!];
        expect([packed[0], ...chroma], `${rgb} as ${layout}`).toEqual([y, u, v]);
        // And ffmpeg agrees to within a level.
        const theirs = ffmpegRgbaToYuv(rgba, 8, 8, layout);
        expect(Math.abs(theirs[0]! - y)).toBeLessThanOrEqual(1);
      }
    }
  });
});
