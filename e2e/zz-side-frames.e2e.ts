// Scratch (never committed): full frames of each set's layout preset on a real replay, with a
// leaderboard of long names, saved to ORD_SIDE_FRAMES_DIR/<set>-<n>.png.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { fakeOnlineAnswers } from './fake-online.ts';
import { playStart, previewPixels, waitForPreview } from './preview-rig.ts';
import { firstStableReplay, openReal, reopenStudio } from './real-studio.ts';
import type { Real } from './real-studio.ts';
import { patchSavedProject } from './saved.ts';

const OUT = process.env.ORD_SIDE_FRAMES_DIR!;
const TIMEOUT = 1_800_000;
const LONG: readonly (readonly [string, number])[] = [
  ['WWWWWWWWWWWWWWW', 1900],
  ['Mixed Case Name', 1800],
  ['Velvet_Horizon', 1700],
  ['q', 1600],
  ['lumen_drift', 1500],
  ['kettle-of-stars', 1400],
  ['Orrery', 1300],
  ['paper moon 7', 1200],
  ['Fake Rival A', 1100],
  ['Fake Rival B', 1000],
];
const GAME = ['playfield', 'skip', 'countdown'];
const NAMES = ['WWWWWWWWWWWWWWW', 'Mixed Case Name', 'Velvet_Horizon', 'q', 'lumen_drift', 'kettle-of-stars', 'Orrery'];
/** A hundred players above the play, so that its rank has three digits; the long names are just above it. */
const HUNDRED: readonly (readonly [string, number])[] = Array.from({ length: 100 }, (_, index) => [
  index >= 93 ? NAMES[index - 93]! : `Fake Rival ${String(index + 1).padStart(3, '0')}`,
  6000 - index * 20,
]);
const PLAYERS = process.env.ORD_SIDE_PLAYERS === '100' ? HUNDRED : LONG;
const TAG = process.env.ORD_SIDE_PLAYERS === '100' ? 'rank3' : 'long';

async function framePng(page: Page): Promise<Buffer> {
  const url = await page.evaluate(() => window.__ordTestPreview!.png());
  return Buffer.from(url!.split(',')[1]!, 'base64');
}

describeWithLocalData(
  'side frames',
  [LOCAL_FILES.replaySetR1Manifest, LOCAL_FILES.ppPlaysManifest, LOCAL_FILES.stableInstall],
  () => {
    for (const set of ['arc', 'block', 'hairline', 'arcade']) {
      describeWithFfmpeg(set, () => {
        let real: Real | undefined;
        const times = { start: 0, length: 0 };
        beforeAll(async () => {
          real = await openReal(
            firstStableReplay(),
            () => undefined,
            (launched) =>
              fakeOnlineAnswers(launched, {
                avatars: false,
                realPerformance: true,
                players: PLAYERS,
              }),
          );
          const { page } = real;
          await page.click('[data-tab="layouts"]');
          await page.click(`[data-layout-preset="builtin:${set}"]`);
          await page.waitForSelector(`[data-layout-preset="builtin:${set}"][aria-pressed="true"]`);
          await page.click('[data-tip="Back to the library"]');
          await page.waitForSelector('#beatmap-sets[data-state="ready"]');
          await patchSavedProject(page, (project) => {
            times.start = playStart(project.timeline);
            const clips = project.timeline.video.flatMap((track) => track.clips);
            const results = clips.find((c) => c.kind === 'scene' && c.scene === 'results');
            const play = clips.find((c) => c.kind === 'playfield')!;
            const end = times.start + (play.outPoint - play.inPoint) / project.timeline.clockRate;
            times.length = results === undefined ? end - times.start : results.start - times.start;
            for (const track of project.timeline.video) {
              if (track.id === 'background') track.disabled = true;
              void GAME;
            }
          });
          await reopenStudio(real);
          await waitForPreview(real.page, (now) => now.ready && now.exact, 120_000);
        }, TIMEOUT);
        afterAll(async () => {
          await real?.launched.close();
        });
        it(
          'saves frames',
          async () => {
            await mkdir(OUT, { recursive: true });
            for (const [index, share] of [0.2, 0.5, 0.9].entries()) {
              await previewPixels(real!.page, times.start + Math.round(share * times.length));
              await writeFile(path.join(OUT, `${set}-${TAG}-${index + 1}.png`), await framePng(real!.page));
            }
            expect(true).toBe(true);
          },
          TIMEOUT,
        );
      });
    }
  },
);
