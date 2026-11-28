import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import type { RawFrameFormat } from '@ord/core';
import { rawFrameBytes } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FfmpegEncoder } from '../src/ffmpeg/encoder.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';
import { nextTurn, quietFor, until } from '../../../test-support/timing.ts';

const FRAME: RawFrameFormat = { width: 64, height: 36, fps: 30, pixelFormat: 'rgba' };
const FRAME_BYTES = rawFrameBytes(FRAME);

/** Runs a full garbage collection (V8's `gc`, made available for this). */
function collectGarbage(): void {
  setFlagsFromString('--expose-gc');
  (runInNewContext('gc') as () => void)();
}

interface FakeBehaviour {
  /** Never reads standard input (a stuck encoder). */
  stall?: boolean;
  /** Exits with code 1 after this many frames, printing an error that names the output file. */
  crashAfter?: number;
  /** Progress blocks per frame. */
  progressPerFrame?: number;
  /** Lists the first byte of every frame, in the order they came, in the output file. */
  recordOrder?: boolean;
}

/**
 * A stand-in for ffmpeg: a Node script (run by this Node, so that it works on every system) that reads the raw frames from standard input as ffmpeg
 * does, prints `-progress` blocks on standard error, writes the output file and can crash or
 * stall. Its arguments are checked enough to catch a wrong command line.
 */
function fakeFfmpegScript(behaviour: FakeBehaviour): string {
  return `const fs = require('node:fs');
const behaviour = ${JSON.stringify(behaviour)};
const args = process.argv.slice(2);
const at = (flag) => args[args.indexOf(flag) + 1];
const [width, height] = at('-s').split('x').map(Number);
const frameBytes = at('-pix_fmt') === 'rgba' ? width * height * 4 : width * height * 1.5;
const output = args[args.length - 1];
if (at('-progress') !== 'pipe:2' || !args.includes('pipe:0')) process.exit(9);
fs.writeFileSync(output, 'partial');
let bytes = 0;
let frames = 0;
const chunks = [];
function progress(end) {
  process.stderr.write('frame=' + frames + '\\nfps=30.0\\nout_time_us=' + frames * 33333 +
    '\\nspeed=   1x\\nprogress=' + (end ? 'end' : 'continue') + '\\n');
}
if (!behaviour.stall) {
  process.stdin.on('data', (chunk) => {
    if (behaviour.recordOrder) chunks.push(chunk);
    bytes += chunk.length;
    while (frames < Math.floor(bytes / frameBytes)) {
      frames++;
      for (let k = 0; k < (behaviour.progressPerFrame ?? 1); k++) progress(false);
      if (behaviour.crashAfter !== undefined && frames >= behaviour.crashAfter) {
        process.stderr.write('[libx264 @ 0x5581] broken pipe\\n');
        process.stderr.write('Error writing trailer of ' + output + ': No space left on device\\n');
        process.stderr.write('Conversion failed!\\n');
        process.exitCode = 1;
        process.stdin.destroy();
        return;
      }
    }
  });
  process.stdin.on('end', () => {
    let order = '';
    if (behaviour.recordOrder) {
      const all = Buffer.concat(chunks);
      const first = [];
      for (let k = 0; k < frames; k++) first.push(all[k * frameBytes]);
      order = ', order ' + first.join(',');
    }
    fs.writeFileSync(output, 'video of ' + frames + ' frames, ' + bytes + ' bytes' + order);
    progress(true);
  });
} else {
  setInterval(() => {}, 1000);
}
`;
}

describe('FfmpegEncoder', () => {
  let root: string;
  let outputFile: string;
  beforeEach(async () => {
    root = await makeTempRoot();
    outputFile = path.join(root, 'Some Video.mp4.part');
  });
  afterEach(async () => {
    await removeTempRoot(root);
  });

  async function start(behaviour: FakeBehaviour, onProgress?: (frame: number) => void) {
    const script = path.join(root, 'fake-ffmpeg.cjs');
    await writeFile(script, fakeFfmpegScript(behaviour));
    return FfmpegEncoder.start({
      executable: process.execPath,
      executableArgs: [script],
      encoder: 'libx264',
      quality: 'balanced',
      frame: FRAME,
      audioFile: path.join(root, 'audio.f32'),
      audioBitrate: 192_000,
      outputFile,
      ...(onProgress ? { onProgress } : {}),
    });
  }

  const exists = (file: string) =>
    stat(file).then(
      () => true,
      () => false,
    );

  it('feeds the frames to ffmpeg and waits for the file', async () => {
    const progress: number[] = [];
    const encoder = await start({}, (frame) => progress.push(frame));
    for (let k = 0; k < 10; k++) await encoder.write(new Uint8Array(FRAME_BYTES * 3).fill(k));
    await encoder.finish();
    expect(await readFile(outputFile, 'utf8')).toBe(
      `video of 30 frames, ${30 * FRAME_BYTES} bytes`,
    );
    expect(progress.at(-1)).toBe(30);
    for (let k = 1; k < progress.length; k++) {
      expect(progress[k]).toBeGreaterThanOrEqual(progress[k - 1] ?? 0);
    }
  });

  it('writes the frames of calls made without waiting in the order of the calls', async () => {
    // The render window has up to three calls on their way; they must reach ffmpeg in order.
    const encoder = await start({ recordOrder: true });
    const writes = [1, 2, 3, 4].map((k) => encoder.write(new Uint8Array(FRAME_BYTES * k).fill(k)));
    await Promise.all(writes);
    await encoder.finish();
    expect(await readFile(outputFile, 'utf8')).toBe(
      `video of 10 frames, ${10 * FRAME_BYTES} bytes, order 1,2,2,3,3,3,4,4,4,4`,
    );
  });

  it('reports progress at most 4 times a second', async () => {
    const progress: number[] = [];
    const encoder = await start({ progressPerFrame: 20 }, (frame) => progress.push(frame));
    const started = performance.now();
    await encoder.write(new Uint8Array(FRAME_BYTES * 50));
    await encoder.finish();
    const seconds = (performance.now() - started) / 1000;
    // The first block, the last one, and at most one per 250 ms in between.
    expect(progress.length).toBeLessThanOrEqual(2 + Math.ceil(seconds * 4));
    expect(progress.at(-1)).toBe(50);
  });

  it('keeps no written frame while ffmpeg runs', async () => {
    // A long export passes gigabytes through `write`: each frame must be garbage once the pipe
    // has taken it, not held until ffmpeg exits.
    const encoder = await start({});
    // The frames are made in a function of their own, which holds none of them once it returns.
    const writeFrames = async (count: number) => {
      const refs: WeakRef<Uint8Array>[] = [];
      for (let k = 0; k < count; k++) {
        const frame = new Uint8Array(FRAME_BYTES);
        refs.push(new WeakRef(frame));
        await encoder.write(frame);
      }
      return refs;
    };
    const written = await writeFrames(20);
    // A WeakRef keeps its target until the current job ends.
    await nextTurn();
    collectGarbage();
    expect(written.flatMap((ref, k) => (ref.deref() === undefined ? [] : [k]))).toEqual([]);
    await encoder.finish();
  });

  it('rejects writes that are not whole frames', async () => {
    const encoder = await start({});
    await expect(encoder.write(new Uint8Array(FRAME_BYTES + 1))).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await encoder.cancel();
  });

  it('holds a write until ffmpeg takes the bytes', async () => {
    const encoder = await start({ stall: true });
    // Far more than a pipe buffers.
    let settled = false;
    const write = encoder.write(new Uint8Array(FRAME_BYTES * 200)).finally(() => {
      settled = true;
    });
    write.catch(() => {});
    // The write must stay held for as long as ffmpeg takes no bytes.
    await quietFor(300);
    expect(settled).toBe(false);
    await encoder.cancel();
    await expect(write).rejects.toMatchObject({ code: 'CANCELLED' });
  });

  it('kills ffmpeg and deletes the output when cancelled', async () => {
    let firstFrame: () => void = () => {};
    const encoding = new Promise<void>((resolve) => {
      firstFrame = resolve;
    });
    const encoder = await start({}, () => firstFrame());
    await encoder.write(new Uint8Array(FRAME_BYTES));
    await encoding;
    expect(await exists(outputFile)).toBe(true);
    await Promise.all([encoder.cancel(), encoder.cancel()]);
    await encoder.cancel();
    expect(await exists(outputFile)).toBe(false);
    await expect(encoder.write(new Uint8Array(FRAME_BYTES))).rejects.toMatchObject({
      code: 'CANCELLED',
    });
    await expect(encoder.finish()).rejects.toMatchObject({ code: 'CANCELLED' });
  });

  it('fails with ffmpeg’s last lines, without paths, when it crashes', async () => {
    const encoder = await start({ crashAfter: 2 });
    let error: unknown;
    try {
      for (let k = 0; k < 100; k++) await encoder.write(new Uint8Array(FRAME_BYTES));
      await encoder.finish();
    } catch (caught) {
      error = caught;
    }
    expect(error).toMatchObject({ code: 'ENCODER_UNAVAILABLE' });
    const message = (error as Error).message;
    expect(message).toContain('ffmpeg stopped unexpectedly.');
    expect(message).toContain('Error writing trailer of <path>: No space left on device');
    expect(message).toContain('Conversion failed!');
    expect(message).not.toContain(root);
    expect(message).not.toContain('Some Video');
    expect(message).not.toContain('frame=');
    expect(await exists(outputFile)).toBe(false);
    await expect(encoder.finish()).rejects.toMatchObject({ code: 'ENCODER_UNAVAILABLE' });
    await encoder.cancel();
  });

  it('fails when ffmpeg ends before the input is closed', async () => {
    const encoder = await start({ crashAfter: 1 });
    await encoder.write(new Uint8Array(FRAME_BYTES));
    // The fake ffmpeg crashes after the first frame; how soon a write notices depends on how fast
    // its process starts, so keep writing until one is refused (or give up after a deadline).
    let error: unknown;
    await until(
      async () => {
        await encoder.write(new Uint8Array(FRAME_BYTES)).catch((caught: unknown) => {
          error = caught;
        });
        return error !== undefined;
      },
      { timeoutMs: 30_000, intervalMs: 50, what: 'a write to be refused after ffmpeg crashed' },
    );
    expect(error).toMatchObject({ code: 'ENCODER_UNAVAILABLE' });
  });

  it('rejects with ENCODER_UNAVAILABLE when ffmpeg does not start', async () => {
    const error = await FfmpegEncoder.start({
      executable: path.join(root, 'no-such-ffmpeg'),
      encoder: 'libx264',
      quality: 'draft',
      frame: FRAME,
      audioFile: path.join(root, 'audio.f32'),
      audioBitrate: 192_000,
      outputFile,
    }).catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: 'ENCODER_UNAVAILABLE',
      message: 'ffmpeg could not be started (ENOENT).',
    });
    // The system's message names the executable; neither it nor that error is passed on.
    expect((error as Error).cause).toBeUndefined();
  });
});
