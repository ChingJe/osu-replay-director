// Videos made by ffmpeg at test time for the tests of the video element (no video files of
// anyone else's), and what the tests read back of exported files: a pixel of a frame, the
// decoded sound.
import { spawnSync } from 'node:child_process';
import { FFMPEG } from '../test-support/ffmpeg.ts';

/** The colours of the videos, half a second each, then again from the start when looping. */
export const COLOURS = [
  ['red', [255, 0, 0]],
  ['green', [0, 255, 0]],
  ['blue', [0, 0, 255]],
  ['white', [255, 255, 255]],
] as const;
export const SEGMENT_MS = 500;
export const VIDEO_MS = SEGMENT_MS * COLOURS.length;

/** Runs ffmpeg with `args`, quietly, overwriting; throws when it fails. */
export function ffmpeg(args: readonly string[]): void {
  const result = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
    encoding: 'utf8',
    timeout: 120_000,
    windowsHide: true,
  });
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr}`);
}

/** The test video in `file`: the colours above at 10 frames a second, and a 440 Hz tone. */
export function makeVideo(file: string, video: readonly string[], audio: readonly string[]): void {
  const inputs = COLOURS.flatMap(([name]) => [
    '-f',
    'lavfi',
    '-i',
    `color=c=${name}:s=160x90:r=10:d=${SEGMENT_MS / 1000}`,
  ]);
  ffmpeg([
    ...inputs,
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=440:sample_rate=48000:duration=${VIDEO_MS / 1000}`,
    '-filter_complex',
    `${COLOURS.map((_, i) => `[${i}:v]`).join('')}concat=n=${COLOURS.length}:v=1:a=0,format=yuv420p[v]`,
    '-map',
    '[v]',
    '-map',
    `${COLOURS.length}:a`,
    ...video,
    '-g',
    '6',
    ...audio,
    file,
  ]);
}

export const NUMBERED_FPS = 60;
/** How many blocks along the top edge of the numbered video hold a frame's number, lowest bit first. */
export const NUMBER_BITS = 12;

/**
 * A video whose frames hold their number in binary along the top edge (a fifth of the height, light
 * blocks for ones) over a busy picture, with a key frame every eight seconds and no sound.
 */
export function makeNumberedVideo(file: string, seconds: number): void {
  ffmpeg([
    '-f',
    'lavfi',
    '-i',
    `testsrc2=size=640x360:rate=${NUMBERED_FPS}:duration=${seconds}`,
    '-f',
    'lavfi',
    '-i',
    `color=c=black:s=${NUMBER_BITS}x2:r=${NUMBERED_FPS}:d=${seconds},format=gray,geq=lum='if(gte(mod(floor(N/pow(2,X)),2),1),235,16)'`,
    '-filter_complex',
    '[0:v]hue=h=t*180,format=yuv420p[bg];[1:v]scale=640:72:flags=neighbor,format=yuv420p[bar];[bg][bar]overlay=0:0',
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-g',
    '480',
    '-keyint_min',
    '480',
    '-sc_threshold',
    '0',
    '-bf',
    '2',
    '-pix_fmt',
    'yuv420p',
    '-an',
    file,
  ]);
}

/**
 * A video `seconds` long that costs little to make and to read (64×36 at one frame a second) with
 * a 440 Hz tone for its sound: for the tests of sounds of media files that are longer than the
 * mixer holds at once.
 */
export function makeLongVideo(file: string, seconds: number): void {
  ffmpeg([
    '-f',
    'lavfi',
    '-i',
    `testsrc=size=64x36:rate=1:duration=${seconds}`,
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=440:sample_rate=48000:duration=${seconds}`,
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-g',
    '10',
    '-c:a',
    'aac',
    '-b:a',
    '64k',
    file,
  ]);
}

/** The colour at (`x`, `y`) of the frame of `file` (1280 pixels wide) at `seconds`. */
export function pixelAt(
  file: string,
  seconds: number,
  x: number,
  y: number,
): [number, number, number] {
  const result = spawnSync(
    FFMPEG,
    [
      '-v',
      'error',
      '-ss',
      String(seconds),
      '-i',
      file,
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ],
    { maxBuffer: 64 * 1024 * 1024, windowsHide: true },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr.toString()}`);
  const at = (y * 1280 + x) * 3;
  const frame = result.stdout as Buffer;
  return [frame[at]!, frame[at + 1]!, frame[at + 2]!];
}

/** The name of the colour of `COLOURS` nearest `rgb`. */
export function colourName(rgb: readonly number[]): string {
  let best = '';
  let distance = Number.POSITIVE_INFINITY;
  for (const [name, value] of COLOURS) {
    const d = (value as readonly number[]).reduce(
      (sum, channel, i) => sum + (channel - rgb[i]!) ** 2,
      0,
    );
    if (d < distance) {
      distance = d;
      best = name;
    }
  }
  return best;
}

/** The audio of `file`, decoded by ffmpeg to 48 kHz mono float. */
export function decodeAudio(file: string): Float32Array {
  const run = spawnSync(
    FFMPEG,
    ['-v', 'error', '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'],
    { maxBuffer: 1 << 30, windowsHide: true },
  );
  if (run.status !== 0) throw new Error(`ffmpeg failed: ${run.stderr}`);
  const bytes = run.stdout as Buffer;
  return new Float32Array(new Uint8Array(bytes).buffer, 0, bytes.length / 4);
}

/** The frequency in `low`–`high` Hz (1 Hz steps) with the most energy in `samples` (48 kHz) between ms `from` and `to`. */
export function dominantFrequency(
  samples: Float32Array,
  from: number,
  to: number,
  low: number,
  high: number,
): number {
  const a = Math.round((from / 1000) * 48_000);
  const b = Math.min(samples.length, Math.round((to / 1000) * 48_000));
  let best = low;
  let bestPower = -1;
  for (let frequency = low; frequency <= high; frequency++) {
    const coefficient = 2 * Math.cos((2 * Math.PI * frequency) / 48_000);
    let s1 = 0;
    let s2 = 0;
    for (let i = a; i < b; i++) {
      const s0 = samples[i]! + coefficient * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    const power = s1 * s1 + s2 * s2 - coefficient * s1 * s2;
    if (power > bestPower) {
      bestPower = power;
      best = frequency;
    }
  }
  return best;
}
