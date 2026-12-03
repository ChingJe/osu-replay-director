// End-to-end check of the built-in encoder in the app's own Chromium: 30 synthetic WebGL frames
// and a tone go through WebCodecs and mp4-muxer, and the file is read back box by box (codec,
// track sizes, timestamps, frame count, keyframes, audio); and the ffmpeg encoder's read-back of
// a WebGL canvas. The encoders' sources are bundled for the page here (with `encode-page.ts`),
// as the render window does not exist yet in these tests.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';
import { build } from 'vite';
import type { Rollup } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { frameTimestampUs } from '@ord/core';
import { readBoxes, readMp4Tracks } from '../test-support/mp4.ts';
import type { EncodeTestHooks, EncodeTestOptions } from './encode-page.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDir = path.join(root, 'test-results', 'e2e');

let launched: LaunchedApp;
let page: Page;

/** The page script (`encode-page.ts` with the encoders), bundled as one classic script. */
async function bundleEncodeTest(): Promise<string> {
  const output = await build({
    configFile: false,
    logLevel: 'silent',
    root,
    // The encoders read this flag for the app's test hooks; this page has none.
    define: { __ORD_TEST_HOOKS__: 'false' },
    build: {
      write: false,
      minify: false,
      lib: {
        entry: path.join(root, 'e2e/encode-page.ts'),
        formats: ['iife'],
        // Not one of the hooks' names: the script assigns its exports to this global.
        name: 'ordEncodeTestBundle',
      },
    },
  });
  const [result] = (Array.isArray(output) ? output : [output]) as Rollup.RollupOutput[];
  const chunk = result?.output.find((item) => item.type === 'chunk');
  if (chunk?.type !== 'chunk') throw new Error('The encoders were not bundled.');
  return chunk.code;
}

beforeAll(async () => {
  const [app, script] = await Promise.all([launchApp(), bundleEncodeTest()]);
  launched = app;
  page = launched.page;
  await page.evaluate(script);
});

afterAll(async () => {
  await launched?.close();
});

async function encode(options: EncodeTestOptions): Promise<Uint8Array> {
  const result = await page.evaluate(
    (encodeOptions) => (window as unknown as EncodeTestHooks).ordEncodeTest(encodeOptions),
    options,
  );
  expect(result.writes).toBeGreaterThan(0);
  const file = new Uint8Array(Buffer.from(result.file, 'base64'));
  // Kept for a look with other tools (e.g. ffprobe).
  await mkdir(outputDir, { recursive: true });
  await writeFile(path.join(outputDir, `webcodecs-${options.codec}.mp4`), file);
  return file;
}

describe.each([
  { codec: 'h264', entry: 'avc1', config: 'avcC' },
  { codec: 'av1', entry: 'av01', config: 'av1C' },
] as const)('the built-in encoder with $codec', ({ codec, entry, config }) => {
  it('writes 30 frames and the audio as MP4', async () => {
    const options: EncodeTestOptions = {
      codec,
      width: 1280,
      height: 720,
      fps: 30,
      frames: 30,
      audioSeconds: 1,
    };
    const file = await encode(options);
    expect(readBoxes(file).map((box) => box.type)).toEqual(['ftyp', 'mdat', 'moov']);

    const tracks = readMp4Tracks(file);
    const video = tracks.find((track) => track.handler === 'vide');
    const audio = tracks.find((track) => track.handler === 'soun');
    if (!video || !audio) throw new Error('A track is missing.');

    expect(video).toMatchObject({ codec: entry, width: 1280, height: 720 });
    expect(video.codecBoxes).toContain(config);
    expect(video.sampleTimes.length).toBe(30);
    expect(video.keyframes?.[0] ?? 0).toBe(0);
    video.sampleTimes.forEach((time, k) => {
      expect(Math.abs(time / video.timescale - frameTimestampUs(k, 30) / 1e6)).toBeLessThan(
        1.5 / video.timescale,
      );
    });
    expect(video.sampleSizes.every((size) => size > 0)).toBe(true);

    expect(audio).toMatchObject({ codec: 'Opus', channels: 2, sampleRate: 48_000 });
    expect(audio.codecBoxes).toContain('dOps');
    const audioSeconds = ((audio.sampleTimes.at(-1) ?? 0) + audio.lastDuration) / audio.timescale;
    expect(Math.abs(audioSeconds - 1)).toBeLessThan(0.05);
    // 20 ms frames.
    expect(Math.abs(audio.sampleTimes.length - 50)).toBeLessThanOrEqual(2);
    expect(launched.consoleErrors).toEqual([]);
  });
});

describe('the ffmpeg encoder in the page', () => {
  it('reads the WebGL canvas back as rgba, top row first, after the mix', async () => {
    const result = await page.evaluate(() =>
      (window as unknown as EncodeTestHooks).ordRawFrameTest(),
    );
    expect(result.calls).toEqual([
      'audio 0 3840',
      `start ${JSON.stringify({ width: 1280, height: 720, fps: 60, pixelFormat: 'rgba' })}`,
      `frames ${1280 * 720 * 4}`,
    ]);
    expect(result.samples).toEqual([0.5, -0.25, 0.5, -0.25, 0.5, -0.25, 0.5, -0.25]);
    expect(result.bottomLeft).toEqual([255, 255, 255, 255]);
    // 0.2, 0.4, 0.6 of 255, give or take the rounding of the GPU.
    result.topLeft.slice(0, 3).forEach((value, k) => {
      expect(Math.abs(value - [51, 102, 153][k]!)).toBeLessThanOrEqual(1);
    });
    expect(result.topLeft[3]).toBe(255);
    expect(launched.consoleErrors).toEqual([]);
  });
});
