// End-to-end check of the four set thumbnails (Arc, Block, Hairline, Arcade) on a real replay
// (local data): each is chosen in the thumbnail workspace, the four results are made by typing
// the misses and slider breaks into the Data tab, and the thumbnail is exported as a PNG at
// 1280 x 720. With ORD_THUMB_EVIDENCE set to a folder the PNGs are kept there to be looked at;
// otherwise they are only checked.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { firstStableReplay, openReal } from './real-studio.ts';
import type { Real } from './real-studio.ts';
import {
  SET_ACCENTS,
  SET_STYLES,
  chooseSet,
  exportThumbnail,
  openThumbnailWorkspace,
  setAccent,
  typeToken,
} from './thumbnail-sets-rig.ts';

const TIMEOUT = 900_000;

/** The four results: what is typed into the misses and the slider breaks (null: the play's own). */
const RESULTS = [
  { name: 'fc', misses: '0', sliderbreaks: '0' },
  { name: 'miss', misses: '3', sliderbreaks: '0' },
  { name: 'both', misses: '3', sliderbreaks: '2' },
  { name: 'sb', misses: '0', sliderbreaks: '1' },
] as const;

/** The width and height a PNG's header gives. */
function pngSize(bytes: Buffer): { width: number; height: number } {
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describeWithLocalData(
  'The four set thumbnails on a real replay (local data)',
  [LOCAL_FILES.replaySetR1Manifest, LOCAL_FILES.stableInstall],
  () => {
    let real: Real;

    beforeAll(async () => {
      real = await openReal(firstStableReplay(), () => {});
      await openThumbnailWorkspace(real.page, '—');
    }, TIMEOUT);

    afterAll(async () => {
      await real?.launched.close();
    });

    it(
      'draws every set for every result and exports each as a 1280 x 720 PNG',
      async () => {
        const folder =
          process.env.ORD_THUMB_EVIDENCE ?? path.join(real.launched.tempDir, 'set-thumbs');
        await mkdir(folder, { recursive: true });
        const bytes = new Map<string, Buffer>();
        for (const style of SET_STYLES) {
          await chooseSet(real.page, style);
          await setAccent(real.page, SET_ACCENTS[style]);
          for (const result of RESULTS) {
            await typeToken(real.page, 'misses', result.misses);
            await typeToken(real.page, 'sliderbreaks', result.sliderbreaks);
            const file = path.join(folder, `${style}-${result.name}.png`);
            const png = await exportThumbnail(real.launched, file);
            expect(pngSize(png)).toEqual({ width: 1280, height: 720 });
            bytes.set(`${style}-${result.name}`, png);
          }
        }
        // Every picture is its own: no set draws like another, no result like another.
        expect(new Set([...bytes.values()].map((png) => png.toString('base64'))).size).toBe(16);
        expect(real.render.errors).toEqual([]);
      },
      TIMEOUT,
    );
  },
);
