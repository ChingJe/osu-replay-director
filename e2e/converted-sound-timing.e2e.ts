// Where the page plays the sound of imported files, against where ffmpeg plays the original: files
// it converts (several containers and codecs) and files it reads as they are, with marks at known times.
import { appendFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import {
  MARK_RATE,
  ffmpegMarks,
  ffmpegStart,
  findMarks,
  markedSoundInput,
} from '../test-support/sound-marks.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { PANEL, closeOpenDialogs, confirmImportPanel, openImportPanel } from './media-panel.ts';
import { openAutoStudio } from './studio-elements.ts';
import { ffmpeg } from './test-videos.ts';
import { untilValue } from './timing.ts';

const HEVC = ['-c:v', 'libx265', '-tag:v', 'hvc1', '-x265-params', 'log-level=error'];
const H264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'];
const VP9 = ['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-pix_fmt', 'yuv420p'];

interface Case {
  name: string;
  ext: string;
  args: readonly string[];
  converted: boolean;
  video?: boolean;
  /** Copied into another container by ffmpeg after it was made (`-c copy`). */
  remux?: string;
}

const CASES: readonly Case[] = [
  { name: 'mkv-hevc-aac', ext: 'mkv', args: [...HEVC, '-c:a', 'aac'], converted: true },
  { name: 'mkv-hevc-opus', ext: 'mkv', args: [...HEVC, '-c:a', 'libopus'], converted: true },
  { name: 'mkv-hevc-vorbis', ext: 'mkv', args: [...HEVC, '-c:a', 'libvorbis'], converted: true },
  { name: 'mkv-h264-ac3', ext: 'mkv', args: [...H264, '-c:a', 'ac3'], converted: true },
  { name: 'mkv-h264-mp2', ext: 'mkv', args: [...H264, '-c:a', 'mp2'], converted: true },
  { name: 'mp4-hevc-aac', ext: 'mp4', args: [...HEVC, '-c:a', 'aac'], converted: true },
  {
    name: 'mov-prores-pcm',
    ext: 'mov',
    args: ['-c:v', 'prores_ks', '-c:a', 'pcm_s24le'],
    converted: true,
  },
  {
    name: 'avi-mpeg4-mp3',
    ext: 'avi',
    args: ['-c:v', 'mpeg4', '-c:a', 'libmp3lame'],
    converted: true,
  },
  { name: 'ts-h264-aac', ext: 'ts', args: [...H264, '-c:a', 'aac'], converted: true },
  { name: 'flv-h264-aac', ext: 'flv', args: [...H264, '-c:a', 'aac'], converted: true },
  { name: 'mka-ac3', ext: 'mka', args: ['-c:a', 'ac3'], converted: true, video: false },
  { name: 'webm-vp9-opus', ext: 'webm', args: [...VP9, '-c:a', 'libopus'], converted: false },
  {
    name: 'mp4-vp9-opus-copied',
    ext: 'webm',
    args: [...VP9, '-c:a', 'libopus'],
    converted: false,
    remux: 'mp4',
  },
  { name: 'mkv-h264-aac', ext: 'mkv', args: [...H264, '-c:a', 'aac'], converted: false },
  { name: 'webm-vp9-vorbis', ext: 'webm', args: [...VP9, '-c:a', 'libvorbis'], converted: false },
  { name: 'mp4-h264-opus', ext: 'mp4', args: [...H264, '-c:a', 'libopus'], converted: false },
  { name: 'mp4-h264-vorbis', ext: 'mp4', args: [...H264, '-c:a', 'libvorbis'], converted: false },
  {
    name: 'mp4-h264-vorbis-copied',
    ext: 'mkv',
    args: [...H264, '-c:a', 'libvorbis'],
    converted: false,
    remux: 'mp4',
  },
];

let launched: LaunchedApp;
let page: Page;
let folder: string;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  folder = path.join(launched.tempDir, 'marked');
  await mkdir(folder, { recursive: true });
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.click('[data-tab="media"]');
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

function make(entry: Case): string {
  const file = path.join(folder, `${entry.name}.${entry.ext}`);
  const video =
    entry.video === false ? [] : ['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=4'];
  const maps = entry.video === false ? ['-map', '0:a'] : ['-map', '0:v', '-map', '1:a'];
  ffmpeg([...video, ...markedSoundInput(4), ...maps, ...entry.args, file]);
  if (entry.remux === undefined) return file;
  const copied = path.join(folder, `${entry.name}.${entry.remux}`);
  ffmpeg(['-i', file, '-c', 'copy', copied]);
  return copied;
}

/** Imports `file` as a copy (converted when it has to be) and answers the library's key of what was kept. */
async function imported(file: string, converted: boolean): Promise<string> {
  const before = new Set((await invoke(page, 'assets.list', {})).map((asset) => asset.sha256));
  await openImportPanel(launched, [file]);
  const verdict = await page
    .locator(`${PANEL} [data-verdict-card]`)
    .getAttribute('data-verdict-card');
  expect(verdict).toBe(converted ? 'convert' : 'ready');
  if (!converted) await page.locator(`${PANEL} [data-store="copy"]`).check();
  await confirmImportPanel(page);
  const added = await untilValue(
    async () =>
      (await invoke(page, 'assets.list', {})).filter((asset) => !before.has(asset.sha256)),
    (assets) => assets.length === 1,
    { timeoutMs: 120_000, intervalMs: 200 },
  );
  return added[0]!.sha256;
}

/** Where the page plays the marks of the file `key`, seconds on its clock. */
async function pageMarks(key: string, shift: number): Promise<number[]> {
  const whole = await page.evaluate((hash) => window.__ordTestMedia!.soundWhole(hash, 0), key);
  const bytes = Buffer.from(whole.channel, 'base64');
  const samples = new Float32Array(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
  );
  return findMarks(samples, whole.first / MARK_RATE, shift);
}

const ms = (seconds: number): string => (seconds * 1000).toFixed(3);

function report(line: string): void {
  console.log(line);
  const file = process.env.ORD_SOUND_TIMING_REPORT;
  if (file) appendFileSync(file, `${line}\n`);
}

describeWithFfmpeg('the sound of imported files plays where the original has it', () => {
  for (const entry of CASES) {
    it(`${entry.name} (${entry.converted ? 'converted' : 'read as it is'})`, async () => {
      try {
        const file = make(entry);
        // A copy of a container the application does not read starts at that file's first timestamp.
        const start = ['ts', 'flv', 'avi'].includes(entry.ext) ? ffmpegStart(file) : 0;
        const original = ffmpegMarks(file, start).map((time) => time - start);
        const played = await pageMarks(await imported(file, entry.converted), original[0]! - 1);
        report(
          `${entry.name}: original ${original.map(ms).join(' ')} played ${played.map(ms).join(' ')} ms`,
        );
        for (const [i, time] of played.entries()) {
          expect(Math.abs(time - original[i]!) * 1000).toBeLessThan(0.5);
        }
      } finally {
        await closeOpenDialogs(page);
      }
    });
  }
});
