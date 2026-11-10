import type { RawFrameFormat } from '../api-export.ts';

/** Bytes a raw frame takes in `format` (`yuv420p` and `nv12` hold the same 12 bits a pixel). */
export function rawFrameBytes(
  format: Pick<RawFrameFormat, 'width' | 'height' | 'pixelFormat'>,
): number {
  const pixels = format.width * format.height;
  return format.pixelFormat === 'rgba' ? pixels * 4 : (pixels * 3) / 2;
}
