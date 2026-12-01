/** ffmpeg's measure of the loudness of a video's sound, for the end-to-end checks of what an export normalises. */
import { spawnSync } from 'node:child_process';
import { FFMPEG } from '../test-support/ffmpeg.ts';

/** ffmpeg's integrated loudness (LUFS) and sample peak (dBFS) of `file`'s audio. */
export function loudness(file: string): { lufs: number; peakDbfs: number } {
  const run = spawnSync(
    FFMPEG,
    [
      '-v',
      'error',
      '-i',
      file,
      '-map',
      '0:a:0',
      '-af',
      'ebur128=metadata=1:peak=sample,ametadata=print:file=-',
      '-f',
      'null',
      '-',
    ],
    { encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true },
  );
  if (run.status !== 0) throw new Error(`ffmpeg ebur128 failed: ${run.stderr}`);
  const lines = run.stdout.trim().split('\n');
  const last = (key: string): number =>
    Number(lines.findLast((line) => line.startsWith(`${key}=`))?.split('=')[1]);
  const peak = Math.max(last('lavfi.r128.sample_peaks_ch0'), last('lavfi.r128.sample_peaks_ch1'));
  return { lufs: last('lavfi.r128.I'), peakDbfs: 20 * Math.log10(peak) };
}
