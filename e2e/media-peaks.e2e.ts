// End-to-end check of the waveform of a media file's sound: made by decoding the windows the
// clip shows, kept in the cache folder window by window (`media.savePeaks`), and read back from
// there without reading the file again.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PEAKS_PER_WINDOW, parsePeaksFile } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { mkdir } from 'node:fs/promises';
import { ffmpeg } from './test-videos.ts';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp(undefined, () => ({ ORD_TEST_COUNT_SERVED: '1' }));
  page = launched.page;
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

/** The bytes of files of the asset folder the main process served so far. */
async function servedAssets(): Promise<number> {
  return launched.app.evaluate(
    () =>
      (globalThis as unknown as { __ordServed?: Record<string, number> }).__ordServed?.asset ?? 0,
  );
}

/** The peaks of a response as numbers. */
const floats = (base64: string): Float32Array => {
  const bytes = Buffer.from(base64, 'base64');
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
};

describeWithFfmpeg('the waveform of a media file', () => {
  it('is made from the windows a clip shows, kept in the cache, and read from there', async () => {
    const folder = path.join(launched.tempDir, 'sounds');
    await mkdir(folder, { recursive: true });
    const file = path.join(folder, 'noise.mp4');
    // 25 seconds of noise whose level steps up every 5 seconds: three windows of sound.
    ffmpeg([
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=64x36:rate=10:duration=2',
      '-f',
      'lavfi',
      '-i',
      "aevalsrc='0.1*floor(t/5+1)*(random(0)*2-1)':d=25:s=48000",
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      file,
    ]);
    await answerImportDialog(launched.app, [file]);
    const info = await invoke(page, 'dialog.pickAsset', { types: ['mp4', 'webm'] });
    if (info === null) throw new Error('The dialog was cancelled');

    // A clip that shows the last seconds of the file: only the last window is made.
    const part = await page.evaluate(
      (hash) =>
        window.__ordTestPeaks!.containerPeaks(hash, {
          stream: 0,
          inPoint: 22_000,
          duration: 2000,
          loop: false,
        }),
      info.sha256,
    );
    expect(part).not.toBeNull();
    expect(part!.binMs).toBeCloseTo((512 * 1000) / 48000, 3);
    const lastWindow = floats(part!.peaks).subarray(2 * PEAKS_PER_WINDOW, 3 * PEAKS_PER_WINDOW);
    expect(Math.max(...lastWindow)).toBeGreaterThan(0.3);
    expect(Math.max(...floats(part!.peaks).subarray(0, 2 * PEAKS_PER_WINDOW))).toBe(0);

    // Kept: the cache folder holds the file with that window written.
    const kept = path.join(launched.tempDir, 'cache', 'media-peaks', `${info.sha256}-0.peaks`);
    const readStored = async (): Promise<ReturnType<typeof parsePeaksFile>> => {
      try {
        return parsePeaksFile(new Uint8Array(await readFile(kept)));
      } catch {
        return null;
      }
    };
    // The store creates the file before it writes the window and its flag, so wait for the flag
    // rather than for the file; a read or parse failure means the write is not finished yet.
    const stored = await untilValue(readStored, (file) => file !== null && file.written[2] === 1);
    if (stored === null) throw new Error('The peaks file was not read');
    expect(stored.windows).toBe(3);
    expect([...stored.written]).toEqual([0, 0, 1]);

    // The whole file: windows 0 and 1 are made, window 2 is read from the cache, and the next
    // time nothing is read from the file at all.
    const whole = await page.evaluate(
      (hash) =>
        window.__ordTestPeaks!.containerPeaks(hash, {
          stream: 0,
          inPoint: 0,
          duration: 25_000,
          loop: false,
        }),
      info.sha256,
    );
    await untilValue(
      async () => (await readStored())?.written.join('') ?? '',
      (written) => written === '111',
    );
    const before = await servedAssets();
    const again = await page.evaluate(
      (hash) =>
        window.__ordTestPeaks!.containerPeaks(hash, {
          stream: 0,
          inPoint: 0,
          duration: 25_000,
          loop: false,
        }),
      info.sha256,
    );
    expect(await servedAssets()).toBe(before);
    expect(again!.peaks).toBe(whole!.peaks);
    // The levels step up in the file, and the peaks follow them.
    const peaks = floats(whole!.peaks);
    const level = (second: number): number => {
      const bin = Math.floor((second * 1000) / whole!.binMs);
      return Math.max(...peaks.subarray(bin, bin + 20));
    };
    expect(level(2)).toBeLessThan(level(12));
    expect(level(12)).toBeLessThan(level(22));
    expect(launched.consoleErrors).toEqual([]);
  }, 240_000);
});
