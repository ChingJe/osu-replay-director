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
  },
  {
    name: 'aac-44k',
    container: 'mp4',
    rate: 44100,
    codec: ['-c:a', 'aac', '-b:a', '128k'],
  },
  {
    name: 'mp3',
    container: 'mp4',
    rate: 44100,
    codec: ['-c:a', 'libmp3lame', '-b:a', '128k'],
  },
  {
    name: 'flac',
    container: 'mp4',
    rate: 48000,
    codec: ['-c:a', 'flac', '-strict', '-2'],
  },
  {
    name: 'opus',
    container: 'webm',
    rate: 48000,
    codec: ['-c:a', 'libopus', '-b:a', '96k'],
  },
  {
    name: 'vorbis',
    container: 'webm',
    rate: 48000,
    codec: ['-c:a', 'libvorbis', '-b:a', '96k'],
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
    { maxBuffer: 512 * 1024 * 1024, windowsHide: true },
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

/** The block of 256 samples in which `b` differs most from `a` (RMS of the difference, dBFS), and where it starts. */
function worstBlock(a: Float32Array, b: Float32Array): { db: number; at: number } {
  let worst = { db: -200, at: 0 };
  for (let at = 0; at + 256 <= Math.min(a.length, b.length); at += 256) {
    let sum = 0;
    for (let i = at; i < at + 256; i++) sum += (a[i]! - b[i]!) ** 2;
    const db = 20 * Math.log10(Math.sqrt(sum / 256) + 1e-12);
    if (db > worst.db) worst = { db, at };
  }
  return worst;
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
        '-pix_fmt',
        'yuv420p',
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
      // The windows against the whole track decoded in one go by the same decoder: they must be
      // the same everywhere, in particular at the seams where one window ends and the next
      // begins (a missing packet there is a dropout of a few hundred samples).
      const all = await page.evaluate(
        ([hash]) => window.__ordTestMedia!.soundWhole(hash as string, 0),
        [info.sha256] as const,
      );
      const bytes = Buffer.from(all.channel, 'base64');
      const track = new Float32Array(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
      );
      const oneGo = new Float32Array(joined.length);
      oneGo.set(track, all.first);
      const seams = windows > 1 ? worstBlock(oneGo, joined) : null;
      const against = compare(wanted, oneGo);
      report(
        `  whole track in one decoder against ffmpeg: lag ${against.lag}, difference ${against.db.toFixed(1)} dBFS; windows against the whole track: ${
          seams === null ? '-' : `worst 256-sample block ${seams.db.toFixed(1)} dBFS at ${seams.at}`
        }`,
      );
      expect(seams?.db ?? -200, `${kind.name} windows against one decoder`).toBeLessThan(-80);
      for (let w = 1; w < windows; w++) {
        // The 512 samples around each seam on their own.
        const edge = worstBlock(
          oneGo.subarray(w * WINDOW - 512, w * WINDOW + 512),
          joined.subarray(w * WINDOW - 512, w * WINDOW + 512),
        );
        expect(edge.db, `${kind.name} seam ${w}`).toBeLessThan(-80);
      }
      // Against ffmpeg, another program, as strict for every codec.
      expect(Math.abs(whole.lag), `${kind.name} lag`).toBeLessThanOrEqual(2);
      expect(whole.db, `${kind.name} difference`).toBeLessThan(-50);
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
