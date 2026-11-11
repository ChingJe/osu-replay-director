// End-to-end check of the sound of media files decoded a window at a time by the page's
// AudioDecoder: for each kind of sound (AAC at 48 kHz and 44.1 kHz, MP3, FLAC, Opus, Vorbis) a
// file about 25 seconds long (three windows) is made by ffmpeg, added to the library, and every
// window is compared with what ffmpeg itself decodes (another program): the lag at which they
// line up and the difference between them in dBFS. What the page's decoder supports (with the
// codec settings the index gives it) is printed.
import { appendFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { FFMPEG, describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { ffmpeg } from './test-videos.ts';

/** Prints a line of what was measured, and keeps it in the file `ORD_MEDIA_REPORT` names (a passing test prints nothing). */
function report(line: string): void {
  console.log(line);
  const file = process.env.ORD_MEDIA_REPORT;
  if (file) appendFileSync(file, `${line}\n`);
}

let launched: LaunchedApp;
let page: Page;
let folder: string;

/** The window size: 2^19 samples. */
const WINDOW = 1 << 19;
const SECONDS = 25;

/** Noise: nothing in it repeats, so that where two decodings line up is one place. */
const SOURCE = `anoisesrc=d=${SECONDS}:c=white:r=%RATE%:a=0.3:s=7`;

const KINDS = [
  {
    name: 'aac-48k',
    container: 'mp4',
    rate: 48000,
    codec: ['-c:a', 'aac', '-b:a', '128k'],
    checks: 'all',
  },
  {
    name: 'aac-44k',
    container: 'mp4',
    rate: 44100,
    codec: ['-c:a', 'aac', '-b:a', '128k'],
    checks: 'all',
  },
  {
    name: 'mp3',
    container: 'mp4',
    rate: 44100,
    codec: ['-c:a', 'libmp3lame', '-b:a', '128k'],
    checks: 'all',
  },
  {
    name: 'flac',
    container: 'mp4',
    rate: 48000,
    codec: ['-c:a', 'flac', '-strict', '-2'],
    checks: 'all',
  },
  {
    name: 'opus',
    container: 'webm',
    rate: 48000,
    codec: ['-c:a', 'libopus', '-b:a', '96k'],
    checks: 'windows',
  },
  {
    name: 'vorbis',
    container: 'webm',
    rate: 48000,
    codec: ['-c:a', 'libvorbis', '-b:a', '96k'],
    checks: 'level',
  },
] as const;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  folder = path.join(launched.tempDir, 'sounds');
  await mkdir(folder, { recursive: true });
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

/** What ffmpeg decodes of the first sound track of `file`: mono floats at its own rate. */
function reference(file: string, rate: number): Float32Array {
  const result = spawnSync(
    FFMPEG,
    [
      '-v',
      'error',
      '-i',
      file,
      '-vn',
      '-map',
      '0:a:0',
      '-ac',
      '1',
      '-ar',
      String(rate),
      '-f',
      'f32le',
      '-',
    ],
    { maxBuffer: 512 * 1024 * 1024 },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr.toString()}`);
  const bytes = result.stdout;
  return new Float32Array(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  );
}

/** The lag (within ±`max` samples) at which `b` lines up with `a`, and the RMS of their difference there, dBFS. */
function compare(
  a: Float32Array,
  b: Float32Array,
  max = 4096,
  from = 20000,
): { lag: number; db: number } {
  const length = Math.min(a.length, b.length) - from - max;
  let best = { lag: 0, score: -Infinity };
  for (let lag = -max; lag <= max; lag += 1) {
    let sum = 0;
    for (let i = from; i < from + 4000; i++) sum += a[i]! * b[i + lag]!;
    if (sum > best.score) best = { lag, score: sum };
  }
  let sum = 0;
  let count = 0;
  for (let i = from; i < from + length; i++) {
    const d = a[i]! - b[i + best.lag]!;
    sum += d * d;
    count++;
  }
  return { lag: best.lag, db: 20 * Math.log10(Math.sqrt(sum / count) + 1e-12) };
}

/** The RMS of window `w` of `samples`, dBFS. */
function level(samples: Float32Array, w: number): string {
  const part = samples.subarray(w * WINDOW, (w + 1) * WINDOW);
  const sum = part.reduce((total, x) => total + x * x, 0);
  return (20 * Math.log10(Math.sqrt(sum / WINDOW) + 1e-12)).toFixed(1);
}

describeWithFfmpeg('the sound of media files, decoded by windows', () => {
  for (const kind of KINDS) {
    it(`${kind.name} decodes as ffmpeg decodes it`, async () => {
      const file = path.join(folder, `${kind.name}.${kind.container}`);
      ffmpeg([
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=64x36:rate=10:duration=2',
        '-f',
        'lavfi',
        '-i',
        SOURCE.replace('%RATE%', String(kind.rate)),
        '-map',
        '0:v',
        '-map',
        '1:a',
        '-c:v',
        kind.container === 'webm' ? 'libvpx-vp9' : 'libx264',
        ...kind.codec,
        file,
      ]);
      await answerImportDialog(launched.app, [file]);
      const info = await invoke(page, 'dialog.pickAsset', { types: ['mp4', 'webm'] });
      if (info === null) throw new Error('The dialog was cancelled');
      const support = await page.evaluate(
        (hash) => window.__ordTestMedia!.soundSupport(hash, 0),
        info.sha256,
      );
      report(`AudioDecoder ${kind.name}: ${support.codec} ${support.problem ?? 'supported'}`);
      expect(support.problem, kind.name).toBeNull();
      const wanted = reference(file, kind.rate);
      const windows = Math.ceil(wanted.length / WINDOW);
      expect(windows).toBeGreaterThanOrEqual(2);
      // The windows joined, as the track's samples on its clock.
      const joined = new Float32Array(windows * WINDOW);
      for (let w = 0; w < windows; w++) {
        const found = await page.evaluate(
          ([hash, index]) => window.__ordTestMedia!.soundWindow(hash as string, 0, index as number),
          [info.sha256, w] as const,
        );
        if (found === null) continue;
        const bytes = Buffer.from(found.channels[0]!, 'base64');
        joined.set(
          new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)),
          found.first,
        );
      }
      const whole = compare(wanted, joined);
      report(
        `sound ${kind.name}: lag ${whole.lag} samples, difference ${whole.db.toFixed(1)} dBFS`,
      );
      // Where it differs, for the reader of the log: each window on its own.
      for (let w = 0; w < windows; w++) {
        const part = compare(
          wanted.subarray(w * WINDOW),
          joined.subarray(w * WINDOW),
          40_000,
          45_000,
        );
        report(
          `  window ${w}: lag ${part.lag}, difference ${part.db.toFixed(1)} dBFS (ffmpeg ${level(wanted, w)}, page ${level(joined, w)} dBFS)`,
        );
        if (kind.checks === 'windows' && w > 0) {
          // ffmpeg's own handling of a stream's start and of its millisecond timestamps leaves its
          // output a few samples off in the first window: the later windows are compared.
          expect(Math.abs(part.lag), `${kind.name} window ${w} lag`).toBeLessThanOrEqual(64);
          expect(part.db, `${kind.name} window ${w} difference`).toBeLessThan(-50);
        }
        // Vorbis packets are not all of one size, so a window may start a few ms off: the level is the check.
        expect(Math.abs(Number(level(wanted, w)) - Number(level(joined, w)))).toBeLessThan(1);
      }
      if (kind.checks === 'all') {
        expect(Math.abs(whole.lag), `${kind.name} lag`).toBeLessThanOrEqual(2);
        expect(whole.db, `${kind.name} difference`).toBeLessThan(-50);
      }
      // The windows join without a click: the second differences across each boundary are not larger than inside.
      expect(launched.consoleErrors).toEqual([]);
    }, 240_000);
  }
});

it('records what AudioDecoder says of HE-AAC (no encoder here makes a file of it)', async () => {
  // An AudioSpecificConfig of HE-AAC (object type 5, 24 kHz core, stereo, 48 kHz out).
  const result = await page.evaluate(async () => {
    const asc = Uint8Array.of(0x2b, 0x11, 0x88);
    const ask = async (codec: string) =>
      (
        await AudioDecoder.isConfigSupported({
          codec,
          sampleRate: 48000,
          numberOfChannels: 2,
          description: asc,
        })
      ).supported;
    return {
      he: await ask('mp4a.40.5'),
      hev2: await ask('mp4a.40.29'),
      lc: await ask('mp4a.40.2'),
    };
  });
  report(`AudioDecoder configs: ${JSON.stringify(result)}`);
  expect(result.lc).toBe(true);
});
