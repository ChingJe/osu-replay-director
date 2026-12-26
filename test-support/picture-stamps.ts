/** Pictures that carry their frame number as blocks, and where a reading of a file shows each. */
import { spawnSync } from 'node:child_process';
import { FFMPEG, FFPROBE } from './ffmpeg.ts';

const STAMP_RATE = 60;
const BLOCK = 32;
const BLOCKS = 10;
const HEIGHT = 32;

/**
 * ffmpeg's lavfi input of `seconds` of pictures at {@link STAMP_RATE}, picture n showing n in
 * binary: block b (from the left) is white when bit b is set.
 */
export function stampedPictureInput(seconds: number): string[] {
  const bit = `mod(floor(N/pow(2\\,floor(X/${BLOCK})))\\,2)`;
  return [
    ...['-f', 'lavfi', '-i'],
    `color=c=black:s=${BLOCK * BLOCKS}x${HEIGHT}:r=${STAMP_RATE}:d=${seconds},format=yuv420p,` +
      `geq=lum='16+219*${bit}':cb=128:cr=128`,
  ];
}

/** Each picture of the first video track of `file` as ffmpeg plays it: its time (seconds) and stamp. */
export function pictureStamps(file: string): { time: number; stamp: number }[] {
  const probed = spawnSync(
    FFPROBE,
    [
      ...['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=pts_time'],
      ...['-of', 'csv=p=0', file],
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true },
  );
  const times = probed.stdout
    .split(/\r?\n/)
    .map((line) => Number.parseFloat(line))
    .filter((value) => Number.isFinite(value));
  const decoded = spawnSync(
    FFMPEG,
    [
      ...['-v', 'error', '-i', file, '-map', '0:v:0', '-fps_mode', 'passthrough'],
      ...['-vf', `scale=${BLOCK * BLOCKS}:${HEIGHT}`, '-pix_fmt', 'gray', '-f', 'rawvideo', '-'],
    ],
    { maxBuffer: 256 * 1024 * 1024, windowsHide: true },
  );
  if (decoded.status !== 0) throw new Error(`ffmpeg failed: ${decoded.stderr.toString()}`);
  const size = BLOCK * BLOCKS * HEIGHT;
  const count = decoded.stdout.length / size;
  if (count !== times.length) {
    throw new Error(`${count} pictures decoded, ${times.length} times read`);
  }
  return times.map((time, i) => {
    let stamp = 0;
    for (let b = 0; b < BLOCKS; b++) {
      const at = i * size + (HEIGHT / 2) * BLOCK * BLOCKS + b * BLOCK + BLOCK / 2;
      if (decoded.stdout[at]! > 128) stamp += 2 ** b;
    }
    return { time, stamp };
  });
}
