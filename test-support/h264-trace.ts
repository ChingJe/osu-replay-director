/** What ffmpeg's header trace reads out of H.264 NAL units: a reader that is not ours. */
import { spawnSync } from 'node:child_process';
import { FFMPEG } from './ffmpeg.ts';

/** The values ffmpeg's header trace reads from `nals`, by syntax element's name, in order. */
export function traceHeaders(nals: readonly Uint8Array[]): Map<string, number[]> {
  const stream = Uint8Array.from(nals.flatMap((nal) => [0, 0, 0, 1, ...nal]));
  const result = spawnSync(
    FFMPEG,
    [
      '-v',
      'trace',
      '-f',
      'h264',
      '-i',
      'pipe:0',
      '-c',
      'copy',
      '-bsf:v',
      'trace_headers',
      '-f',
      'null',
      '-',
    ],
    { input: stream, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true },
  );
  const values = new Map<string, number[]>();
  for (const line of result.stderr.split('\n')) {
    const match = /trace_headers[^\]]*\]\s+\d+\s+(\S+)\s+[01]+ = (-?\d+)/.exec(line);
    if (match === null) continue;
    const list = values.get(match[1]!) ?? [];
    list.push(Number(match[2]));
    values.set(match[1]!, list);
  }
  return values;
}
