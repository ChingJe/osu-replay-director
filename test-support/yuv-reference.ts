// The conversion of 8-bit RGBA to BT.709 limited-range YUV 4:2:0 in plain TypeScript, as the
// packing shader makes it (see `yuv.ts` in `@ord/core`), and the measures the colour tests
// compare pictures with.
import { spawnSync } from 'node:child_process';
import {
  BT709_LUMA,
  CB_SCALE,
  CHROMA_LEVELS,
  CHROMA_OFFSET,
  CHROMA_TAPS,
  CR_SCALE,
  LUMA_LEVELS,
  LUMA_OFFSET,
} from '@ord/core';
import type { YuvLayout } from '@ord/core';
import { FFMPEG } from './ffmpeg.ts';
import type { Card } from './frame-card.ts';

const clampByte = (value: number): number => Math.min(255, Math.max(0, Math.round(value)));

/** The Y plane, then the chroma as `yuv420p` (U plane, V plane) or `nv12` (U, V interleaved). */
export function rgbaToYuv(
  rgba: Uint8Array,
  width: number,
  height: number,
  layout: YuvLayout,
): Uint8Array {
  const out = new Uint8Array((width * height * 3) / 2);
  const { r: kr, g: kg, b: kb } = BT709_LUMA;
  for (let i = 0; i < width * height; i++) {
    const luma =
      kr * (rgba[i * 4]! / 255) + kg * (rgba[i * 4 + 1]! / 255) + kb * (rgba[i * 4 + 2]! / 255);
    out[i] = clampByte(LUMA_OFFSET + LUMA_LEVELS * luma);
  }
  const cw = width / 2;
  const ch = height / 2;
  const planeSize = cw * ch;
  for (let cy = 0; cy < ch; cy++) {
    for (let cx = 0; cx < cw; cx++) {
      let r = 0;
      let g = 0;
      let b = 0;
      CHROMA_TAPS.forEach((tap, k) => {
        const y = Math.min(height - 1, Math.max(0, 2 * cy - 3 + k));
        const left = (y * width + 2 * cx) * 4;
        const right = left + 4;
        r += (tap * (rgba[left]! + rgba[right]!)) / 510;
        g += (tap * (rgba[left + 1]! + rgba[right + 1]!)) / 510;
        b += (tap * (rgba[left + 2]! + rgba[right + 2]!)) / 510;
      });
      const luma = kr * r + kg * g + kb * b;
      const u = clampByte(CHROMA_OFFSET + (CHROMA_LEVELS * (b - luma)) / CB_SCALE);
      const v = clampByte(CHROMA_OFFSET + (CHROMA_LEVELS * (r - luma)) / CR_SCALE);
      const at = cy * cw + cx;
      if (layout === 'yuv420p') {
        out[width * height + at] = u;
        out[width * height + planeSize + at] = v;
      } else {
        out[width * height + at * 2] = u;
        out[width * height + at * 2 + 1] = v;
      }
    }
  }
  return out;
}

export interface PlaneError {
  /** Largest absolute difference. */
  max: number;
  /** Mean absolute difference. */
  mean: number;
  /** Peak signal-to-noise ratio in dB (Infinity when equal). */
  psnr: number;
}

/** The difference of `a` and `b` over the bytes `[from, to)` (stepping by `step`). */
export function planeError(
  a: Uint8Array,
  b: Uint8Array,
  from = 0,
  to = a.length,
  step = 1,
): PlaneError {
  let max = 0;
  let sum = 0;
  let squares = 0;
  let count = 0;
  for (let i = from; i < to; i += step) {
    const d = Math.abs(a[i]! - b[i]!);
    max = Math.max(max, d);
    sum += d;
    squares += d * d;
    count++;
  }
  const mse = squares / Math.max(1, count);
  return {
    max,
    mean: sum / Math.max(1, count),
    psnr: mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse),
  };
}

/**
 * The chroma errors of `a` against `b` band by band of `card`: for each band the error of its
 * chroma rows, in each chroma plane (U and V for `yuv420p`, the one interleaved plane for `nv12`).
 */
export function chromaBandErrors(
  a: Uint8Array,
  b: Uint8Array,
  card: Card,
  layout: YuvLayout,
): Array<{ band: string; errors: PlaneError[] }> {
  const { width, height } = card;
  const chromaRows = height / 2;
  return card.bands.map(([band, from, to]) => {
    const start = from / 2;
    const end = to / 2;
    const area = (offset: number, columns: number) =>
      planeError(
        a,
        b,
        width * height + offset + start * columns,
        width * height + offset + end * columns,
      );
    const errors =
      layout === 'yuv420p'
        ? [area(0, width / 2), area((width / 2) * chromaRows, width / 2)]
        : [area(0, width)];
    return { band, errors };
  });
}

/** The errors of the Y plane and of the chroma planes (U and V together) between two frames. */
export function frameError(
  a: Uint8Array,
  b: Uint8Array,
  width: number,
  height: number,
): { y: PlaneError; chroma: PlaneError } {
  return {
    y: planeError(a, b, 0, width * height),
    chroma: planeError(a, b, width * height, a.length),
  };
}

/** What ffmpeg makes of `input` (raw frames of `size` in `inputFormat`) with `filter`, as raw `outputFormat`. */
function ffmpegConvert(
  input: Uint8Array,
  size: { width: number; height: number },
  inputFormat: string,
  filter: string,
  outputFormat: string,
): Uint8Array {
  const result = spawnSync(
    FFMPEG,
    [
      ...['-v', 'error', '-f', 'rawvideo', '-pix_fmt', inputFormat],
      ...['-s', `${size.width}x${size.height}`, '-i', 'pipe:0', '-vf', filter],
      ...['-f', 'rawvideo', '-pix_fmt', outputFormat, 'pipe:1'],
    ],
    { input, maxBuffer: 1 << 28 },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr.toString()}`);
  return new Uint8Array(result.stdout);
}

/** What ffmpeg's own conversion (the one the earlier route used) makes of RGBA frames. */
export function ffmpegRgbaToYuv(
  rgba: Uint8Array,
  width: number,
  height: number,
  layout: YuvLayout,
): Uint8Array {
  return ffmpegConvert(
    rgba,
    { width, height },
    'rgba',
    `scale=out_color_matrix=bt709:out_range=tv,format=${layout}`,
    layout,
  );
}
