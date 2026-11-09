import type { RawFrameFormat } from '../api-export.ts';

/** Bytes a raw frame takes in `format`. */
export function rawFrameBytes(
  format: Pick<RawFrameFormat, 'width' | 'height' | 'pixelFormat'>,
): number {
  const pixels = format.width * format.height;
  return format.pixelFormat === 'rgba'
    ? pixels * 4
    : pixels + 2 * ((format.width / 2) * (format.height / 2));
}
