/** Sound with marks at known times (short chirps), and where a reading of it puts them. */
import { spawnSync } from 'node:child_process';
import { FFMPEG, FFPROBE } from './ffmpeg.ts';

export const MARK_RATE = 48_000;
/** Where the marks start on the sound's clock, seconds. */
const MARK_TIMES = [1, 2.5] as const;
const MARK_SECONDS = 0.03;
const LOW_HZ = 500;
const HIGH_HZ = 8000;

const sweep = (t: string): string =>
  `0.3*(1-cos(2*PI*${t}/${MARK_SECONDS}))*sin(2*PI*(${LOW_HZ}*${t}+${(HIGH_HZ - LOW_HZ) / (2 * MARK_SECONDS)}*${t}*${t}))`;

/** ffmpeg's `aevalsrc` input of `seconds` of silence with the marks in it, at {@link MARK_RATE}. */
export function markedSoundInput(seconds: number): string[] {
  const parts = MARK_TIMES.map(
    (at) => `if(between(t,${at},${at + MARK_SECONDS}),${sweep(`(t-${at})`)},0)`,
  );
  return ['-f', 'lavfi', '-i', `aevalsrc='${parts.join('+')}':s=${MARK_RATE}:d=${seconds}`];
}

function mark(): Float32Array {
  const samples = new Float32Array(Math.round(MARK_SECONDS * MARK_RATE));
  for (let i = 0; i < samples.length; i++) {
    const t = i / MARK_RATE;
    samples[i] =
      0.3 *
      (1 - Math.cos((2 * Math.PI * t) / MARK_SECONDS)) *
      Math.sin(2 * Math.PI * (LOW_HZ * t + ((HIGH_HZ - LOW_HZ) / (2 * MARK_SECONDS)) * t * t));
  }
  return samples;
}

/**
 * Where each mark is in `samples` (at {@link MARK_RATE}, sample 0 at `firstSeconds`), seconds,
 * each looked for within 0.2 s of where it was put plus `shift`.
 */
export function findMarks(samples: Float32Array, firstSeconds: number, shift = 0): number[] {
  const wanted = mark();
  const score = (at: number): number => {
    let sum = 0;
    for (let i = 0; i < wanted.length; i++) sum += wanted[i]! * (samples[at + i] ?? 0);
    return sum;
  };
  return MARK_TIMES.map((time) => {
    const centre = Math.round((time + shift - firstSeconds) * MARK_RATE);
    let best = centre;
    for (let at = Math.max(1, centre - 0.2 * MARK_RATE); at < centre + 0.2 * MARK_RATE; at++) {
      if (score(at) > score(best)) best = at;
    }
    const [before, here, after] = [score(best - 1), score(best), score(best + 1)];
    const curve = before - 2 * here + after;
    const fraction = curve === 0 ? 0 : (before - after) / (2 * curve);
    return firstSeconds + (best + fraction) / MARK_RATE;
  });
}

/** The first number ffprobe prints for `args`; null when it prints none. */
function ffprobeNumber(file: string, args: readonly string[]): number | null {
  const result = spawnSync(FFPROBE, ['-v', 'error', ...args, '-of', 'csv=p=0', file], {
    encoding: 'utf8',
    windowsHide: true,
  });
  const values = result.stdout.split(/\r?\n/).map((line) => Number.parseFloat(line));
  return values.find((value) => Number.isFinite(value)) ?? null;
}

/** The time ffmpeg gives the file's first timestamp, seconds (its `start`). */
export function ffmpegStart(file: string): number {
  return ffprobeNumber(file, ['-show_entries', 'format=start_time']) ?? 0;
}

/** Where ffmpeg plays the first picture of `file`, seconds; null for a file without one. */
export function ffmpegPictureStart(file: string): number | null {
  return ffprobeNumber(file, [
    ...['-select_streams', 'v:0', '-show_frames', '-read_intervals', '%+#8'],
    ...['-show_entries', 'frame=pts_time'],
  ]);
}

/** Where ffmpeg plays the first sample of sound track `track` of `file`, seconds. */
export function ffmpegSoundStart(file: string, track = 0): number {
  return (
    ffprobeNumber(file, [
      ...['-select_streams', `a:${track}`, '-show_frames', '-read_intervals', '%+#8'],
      ...['-show_entries', 'frame=pts_time'],
    ]) ?? 0
  );
}

/** Where ffmpeg plays the marks of sound track `track` of `file`, seconds on the file's clock. */
export function ffmpegMarks(file: string, shift = 0, track = 0): number[] {
  const first = ffmpegSoundStart(file, track);
  const result = spawnSync(
    FFMPEG,
    [
      ...['-v', 'error', '-i', file, '-map', `0:a:${track}`, '-ac', '1'],
      ...['-ar', String(MARK_RATE), '-f', 'f32le', '-'],
    ],
    { maxBuffer: 256 * 1024 * 1024, windowsHide: true },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr.toString()}`);
  const bytes = result.stdout;
  const samples = new Float32Array(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  );
  return findMarks(samples, first, shift);
}
