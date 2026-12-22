import { NO_FFMPEG } from '@ord/core';
import type { ExportJob, FfmpegInfo } from '@ord/core';
import { OrdError } from '../errors.ts';

/** The ffmpeg executable for `job`; FFMPEG_UNAVAILABLE when none works or lacks the encoder. */
export function ffmpegExecutable(info: FfmpegInfo, job: ExportJob): string {
  if (!info.found || info.path === null) {
    throw new OrdError('FFMPEG_UNAVAILABLE', NO_FFMPEG);
  }
  const { encoder } = job.video;
  const support = info.encoders.find(
    (candidate) => encoder.kind === 'ffmpeg' && candidate.encoder === encoder.encoder,
  );
  if (support?.state === 'missing' || (encoder.kind === 'ffmpeg' && !info.aac)) {
    throw new OrdError('FFMPEG_UNAVAILABLE', 'This ffmpeg cannot encode with these settings.');
  }
  return info.path;
}
