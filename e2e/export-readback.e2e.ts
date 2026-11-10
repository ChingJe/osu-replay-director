// End-to-end checks of how a frame is read back from the render canvas for ffmpeg, in the app's
// own Chromium: the page script (`readback-page.ts`) is bundled here, as the render window does
// not exist yet in these tests.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';
import { build } from 'vite';
import type { Rollup } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testCard } from '../test-support/frame-card.ts';
import { ffmpegRgbaToYuv, frameError, rgbaToYuv } from '../test-support/yuv-reference.ts';
import type { ReadbackHooks } from './readback-page.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let launched: LaunchedApp;
let page: Page;

/** The page script (`readback-page.ts`), bundled as one classic script. */
async function bundlePage(): Promise<string> {
  const output = await build({
    configFile: false,
    logLevel: 'silent',
    root,
    build: {
      write: false,
      minify: false,
      lib: {
        entry: path.join(root, 'e2e/readback-page.ts'),
        formats: ['iife'],
        name: 'ordReadbackTestBundle',
      },
    },
  });
  const [result] = (Array.isArray(output) ? output : [output]) as Rollup.RollupOutput[];
  const chunk = result?.output.find((item) => item.type === 'chunk');
  if (chunk?.type !== 'chunk') throw new Error('The page script was not bundled.');
  return chunk.code;
}

beforeAll(async () => {
  const [app, script] = await Promise.all([launchApp(), bundlePage()]);
  launched = app;
  page = launched.page;
  await page.evaluate(script);
});

afterAll(async () => {
  await launched?.close();
});

describe('the frame read-back', () => {
  it('turns the frame over on the GPU and gives the same bytes as the row-by-row copy', async () => {
    const result = await page.evaluate(() =>
      (window as unknown as ReadbackHooks).ordReadbackTest({ width: 640, height: 352 }),
    );
    expect(result).toEqual({ differing: 0, differingFromCard: 0 });
    expect(launched.consoleErrors).toEqual([]);
  });
});

describe.each(['yuv420p', 'nv12'] as const)('the frame packed as %s on the GPU', (layout) => {
  const size = { width: 1280, height: 720 };

  it('is the conversion ffmpeg makes, to within the thresholds', async () => {
    const result = await page.evaluate(
      (options) => (window as unknown as ReadbackHooks).ordYuvTest(options),
      { ...size, layout },
    );
    expect(result.packed).toBe(true);
    expect(result.differing).toBe(0);
    const gpu = new Uint8Array(Buffer.from(result.bytes, 'base64'));
    const card = testCard(size.width, size.height);
    expect(gpu.length).toBe((size.width * size.height * 3) / 2);
    // The plain TypeScript twin of the shader.
    const twin = frameError(
      gpu,
      rgbaToYuv(card.rgba, size.width, size.height, layout),
      size.width,
      size.height,
    );
    // And the conversion of ffmpeg's `scale` filter, which the route used before.
    const ffmpeg = frameError(
      gpu,
      ffmpegRgbaToYuv(card.rgba, size.width, size.height, layout),
      size.width,
      size.height,
    );
    console.info(
      `${layout} on the GPU vs ffmpeg: Y max ${ffmpeg.y.max} PSNR ${ffmpeg.y.psnr.toFixed(1)} dB; ` +
        `chroma max ${ffmpeg.chroma.max} PSNR ${ffmpeg.chroma.psnr.toFixed(1)} dB (vs twin: Y max ${twin.y.max}, chroma max ${twin.chroma.max})`,
    );
    expect(twin.y.max).toBeLessThanOrEqual(1);
    expect(twin.chroma.max).toBeLessThanOrEqual(1);
    expect(ffmpeg.y.max).toBeLessThanOrEqual(1);
    expect(ffmpeg.y.psnr).toBeGreaterThan(50);
    expect(ffmpeg.chroma.psnr).toBeGreaterThan(45);
    expect(launched.consoleErrors).toEqual([]);
  });

  it('is refused for a size whose rows do not fit', async () => {
    const result = await page.evaluate(
      (options) => (window as unknown as ReadbackHooks).ordYuvTest(options),
      { width: 480, height: 270, layout },
    );
    expect(result.packed).toBe(false);
  });
});

describe.each(['rgba', 'yuv420p', 'nv12'] as const)(
  'the frames read back %s a few at a time',
  (layout) => {
    it('come back in the colours they were drawn in, in order', async () => {
      const result = await page.evaluate(
        (options) => (window as unknown as ReadbackHooks).ordRingTest(options),
        { width: 256, height: 128, layout, frames: 24 },
      );
      expect(result.wrong).toEqual([]);
      // The reads were really on their way together.
      expect(result.readAhead).toBeGreaterThanOrEqual(2);
      expect(result.maxPending).toBe(result.readAhead + 1);
      expect(launched.consoleErrors).toEqual([]);
    });
  },
);
