/**
 * Raw video frames in YUV 4:2:0, made on the GPU for ffmpeg: which encoder takes which layout,
 * when a frame can be packed, and the constants of the colour conversion the packing shader and
 * its tests share.
 *
 * The conversion is the one ffmpeg's `scale=out_color_matrix=bt709:out_range=tv` makes of
 * 8-bit `rgba`, so that the pictures of the two routes agree within one level: BT.709 limited
 * range, the red, green and blue values taken as they are (no gamma change). Luma is made per
 * pixel. Chroma is made from the average of each horizontal pair of pixels and then filtered
 * vertically with 8 taps centred between two rows (rows `2k - 3 … 2k + 4` for chroma row `k`,
 * the edge rows repeated beyond the picture); the taps were measured from ffmpeg's output.
 */

import { ffmpegEncoderFamily } from './job.ts';
import type { FfmpegVideoEncoder } from './job.ts';

/** The layouts of YUV frames: planar (`yuv420p`: Y, U, V) and semi-planar (`nv12`: Y, then U and V interleaved). */
export type YuvLayout = 'yuv420p' | 'nv12';

/** The layout an encoder takes: QSV and AMF want `nv12`, the others `yuv420p`. */
export function encoderYuvLayout(encoder: FfmpegVideoEncoder): YuvLayout {
  const family = ffmpegEncoderFamily(encoder);
  return family === 'qsv' || family === 'amf' ? 'nv12' : 'yuv420p';
}

/**
 * Whether a frame of this size can be packed on the GPU: the packed frame is a texture of
 * `width / 4` texels per row, and its chroma rows are whole rows of it.
 */
export function canPackYuv(width: number, height: number): boolean {
  return width >= 4 && height >= 4 && width % 4 === 0 && height % 4 === 0;
}

/** BT.709 luma weights of red, green and blue. */
export const BT709_LUMA = { r: 0.2126, g: 0.7152, b: 0.0722 } as const;
/** `Cb = (B - Y) / CB_SCALE`, `Cr = (R - Y) / CR_SCALE` for values 0..1 (BT.709). */
export const CB_SCALE = 1.8556;
export const CR_SCALE = 1.5748;
/** Limited range: luma 16…235 (219 levels), chroma 16…240 around 128 (224 levels). */
export const LUMA_OFFSET = 16;
export const LUMA_LEVELS = 219;
export const CHROMA_OFFSET = 128;
export const CHROMA_LEVELS = 224;

/**
 * The vertical filter of chroma, from the row pair `2k, 2k + 1` outward: rows `2k - 3 … 2k + 4`.
 * Symmetric, and adding up to 1.
 */
export const CHROMA_TAPS: readonly number[] = [
  -0.014, -0.042, 0.1205, 0.4355, 0.4355, 0.1205, -0.042, -0.014,
];
