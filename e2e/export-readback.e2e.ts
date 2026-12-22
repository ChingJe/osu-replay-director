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
import {
  chromaBandErrors,
  ffmpegRgbaToYuv,
  frameError,
  rgbaToYuv,
} from '../test-support/yuv-reference.ts';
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
  it.each([
    { width: 1280, height: 720 },
    { width: 960, height: 544 },
  ])(
    'is the conversion ffmpeg makes at $width × $height, to within the thresholds',
    async (size) => {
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
      expect(ffmpeg.chroma.max).toBeLessThanOrEqual(2);
      // The flat areas (the grey ramp, the colour blocks) to within a level; every band above 45 dB.
      const theirs = ffmpegRgbaToYuv(card.rgba, size.width, size.height, layout);
      for (const { band, errors } of chromaBandErrors(gpu, theirs, card, layout)) {
        for (const error of errors) {
          expect(error.psnr, band).toBeGreaterThan(45);
          if (band === 'ramp' || band === 'blocks') expect(error.max, band).toBeLessThanOrEqual(1);
        }
      }
      expect(launched.consoleErrors).toEqual([]);
    },
  );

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

describe.each(['yuv420p', 'nv12'] as const)('the packing as %s when the GPU fails', (layout) => {
  const size = { width: 256, height: 128 };

  it.each(['compile', 'link', 'flipBuffer', 'packBuffer', 'glError'] as const)(
    'is refused after a failure of kind %s, leaving nothing behind',
    async (fault) => {
      const result = await page.evaluate(
        (options) => (window as unknown as ReadbackHooks).ordFaultTest(options),
        { ...size, layout, fault },
      );
      expect(result.packed).toBe(false);
      // The renderer is told after the attempt that the context's state was used.
      expect(result.forgot).toBeGreaterThan(0);
      expect(result.leaked).toEqual([]);
      // And the same context still reads frames, as rgba and packed.
      expect(result.readsAfterwards).toBe(true);
    },
  );

  it('is not refused for errors of other work that were pending before', async () => {
    const result = await page.evaluate(
      (options) => (window as unknown as ReadbackHooks).ordFaultTest(options),
      { ...size, layout, fault: 'staleError' as const },
    );
    expect(result.packed).toBe(true);
    expect(result.readsAfterwards).toBe(true);
  });
});

describe.each(['rgba', 'yuv420p', 'nv12'] as const)(
  'reading %s with state the renderer ignores',
  (layout) => {
    it('leaves the scissor test and the colour mask as it found them', async () => {
      const result = await page.evaluate(
        (options) => (window as unknown as ReadbackHooks).ordStateTest(options),
        { width: 256, height: 128, layout },
      );
      expect(result.colourRight).toBe(true);
      expect(result.scissor).toBe(true);
      expect(result.scissorBox).toEqual([1, 2, 5, 6]);
      expect(result.colourMask).toEqual([true, true, true, false]);
    });
  },
);

describe.each(['rgba', 'yuv420p', 'nv12'] as const)('the errors of a %s read', (layout) => {
  const size = { width: 256, height: 128 };

  it('are not blamed on the reader when other work raised them before', async () => {
    const result = await page.evaluate(
      (options) => (window as unknown as ReadbackHooks).ordScopeTest(options),
      { ...size, layout, when: 'before' as const },
    );
    expect(result.failed).toBeNull();
  });

  it('fail the export when the reader’s own calls raise them', async () => {
    const result = await page.evaluate(
      (options) => (window as unknown as ReadbackHooks).ordScopeTest(options),
      { ...size, layout, when: 'during' as const },
    );
    expect(result.failed).toContain('graphics card stopped responding');
  });
});

describe.each(['rgba', 'yuv420p', 'nv12'] as const)(
  'a %s reader when the context is lost',
  (layout) => {
    it('fails at once with a message for the user', async () => {
      const result = await page.evaluate(
        (options) => (window as unknown as ReadbackHooks).ordLostTest(options),
        { width: 256, height: 128, layout },
      );
      expect(result.start).toContain('graphics card stopped responding');
      expect(result.verify).toContain('graphics card stopped responding');
    });
  },
);
