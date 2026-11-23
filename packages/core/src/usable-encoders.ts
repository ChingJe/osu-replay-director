import type { FfmpegInfo } from './api-export.ts';
import type { FfmpegVideoEncoder } from './export/job.ts';

/**
 * The video encoders of this ffmpeg that can be chosen: those that worked or have not been tried
 * yet. None without a working ffmpeg.
 */
export function usableEncoders(info: FfmpegInfo | null): FfmpegVideoEncoder[] {
  if (!info?.found) return [];
  return info.encoders
    .filter((support) => support.state === 'available' || support.state === 'untested')
    .map((support) => support.encoder);
}
