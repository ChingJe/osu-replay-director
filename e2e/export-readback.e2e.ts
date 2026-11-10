// End-to-end checks of how a frame is read back from the render canvas for ffmpeg, in the app's
// own Chromium: the page script (`readback-page.ts`) is bundled here, as the render window does
// not exist yet in these tests.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';
import { build } from 'vite';
import type { Rollup } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
