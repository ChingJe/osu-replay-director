// End-to-end check that the built-in sets of styles keep clear of the playfield: each set's layout
// preset is applied to the studio's project of a real replay (local data), with the beatmap's
// background and the playfield, the skip button and the countdown hidden, and the preview is read
// at eight moments of the play. No pixel inside the playfield (x 384–1536, y 126–990) may be
// anything but the black the hidden background leaves, and the picture must hold the elements
// (pixels lit round the playfield). Each picture is kept in `local/briefs/progress/ss-3-shots`
// (or where `ORD_E2E_SHOTS_DIR` says) for the eye; nothing is asserted about how it looks.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { fakeOnlineAnswers } from './fake-online.ts';
import { screenshotDir } from './launch.ts';
import { playStart, previewPixels, waitForPreview } from './preview-rig.ts';
import { failedReplay, firstStableReplay, openReal } from './real-studio.ts';
import type { Real, RealSource } from './real-studio.ts';
import { savedProject } from './saved.ts';
import { keepShot } from './shots.ts';

/** Frames of a real play on a software renderer take a while. */
const TIMEOUT = 1_800_000;

/** The sets (layout presets) that are checked. */
const SETS = [{ id: 'arc', preset: 'builtin:arc' }] as const;

/** The playfield in the 1920 by 1080 frame. */
const PLAYFIELD = { x: 384, y: 126, width: 1152, height: 864 };

/** How far through the play (0–1) each of the eight pictures is taken. */
const MOMENTS = [0.08, 0.2, 0.32, 0.44, 0.56, 0.68, 0.82, 0.97] as const;

/** Pixels that are not black, in a rectangle of an RGBA frame 1920 wide. */
function lit(frame: Buffer, box: { x: number; y: number; width: number; height: number }): number {
  let count = 0;
  for (let y = box.y; y < box.y + box.height; y++) {
    for (let x = box.x; x < box.x + box.width; x++) {
      const at = (y * 1920 + x) * 4;
      if (frame[at]! > 0 || frame[at + 1]! > 0 || frame[at + 2]! > 0) count++;
    }
  }
  return count;
}

/** The frame the preview shows, as PNG bytes. */
async function framePng(page: Page): Promise<Buffer> {
  const url = await page.evaluate(() => window.__ordTestPreview!.png());
  return Buffer.from(url!.split(',')[1]!, 'base64');
}

/** Where the pictures of a run are put, for the eye. */
async function keep(name: string, png: Buffer): Promise<void> {
  const dir = path.join(screenshotDir, 'sets');
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${name}.png`);
  await writeFile(file, png);
  await keepShot(file, name);
}

/**
 * Opens the studio on `source` with the layout preset `preset` applied and everything that is
 * not an information element hidden; resolves to the video time the play starts and how long it
 * lasts.
 */
async function openWithSet(
  source: RealSource,
  preset: string,
): Promise<{ real: Real; start: number; length: number }> {
  let start = 0;
  let length = 0;
  const real = await openReal(
    source,
    () => undefined,
    (launched) => fakeOnlineAnswers(launched, { avatars: false }),
  );
  const { page } = real;
  await page.click('[data-tab="layouts"]');
  await page.click(`[data-layout-preset="${preset}"]`);
  await page.waitForSelector(`[data-layout-preset="${preset}"][aria-pressed="true"]`);
  const saved = await savedProject(page);
  start = playStart(saved.project.timeline);
  const clip = saved.project.timeline.video
    .find((track) => track.id === 'playfield')!
    .clips.find((entry) => entry.kind === 'playfield')!;
  // The play's own length (a play at another clock rate would be longer or shorter on the line).
  length = clip.outPoint - clip.inPoint;
  for (const element of saved.project.layout.elements) {
    if (['playfield', 'skip', 'countdown'].includes(element.id)) element.visible = false;
  }
  saved.project.timeline.video.find((track) => track.id === 'background')!.hidden = true;
  await page.evaluate(() => window.__ordTestFlush?.());
  return { real, start, length };
}

describeWithLocalData(
  'The sets of styles on real replays (local data)',
  [LOCAL_FILES.replaySetR1Manifest, LOCAL_FILES.ppPlaysManifest, LOCAL_FILES.stableInstall],
  () => {
    for (const set of SETS) {
      describeWithFfmpeg(`${set.id}`, () => {
        let real: Real | undefined;
        let start = 0;
        let length = 0;

        beforeAll(async () => {
          ({ real, start, length } = await openWithSet(firstStableReplay(), set.preset));
          await waitForPreview(real.page, (now) => now.ready && now.exact, 120_000);
        }, TIMEOUT);

        afterAll(async () => {
          await real?.launched.close();
        });

        it(
          'leaves the playfield black at eight moments of a play, with the elements around it',
          async () => {
            const { page } = real!;
            for (const [index, share] of MOMENTS.entries()) {
              const frame = await previewPixels(page, start + Math.round(share * length));
              await keep(`${set.id}-${index + 1}`, await framePng(page));
              expect(lit(frame, PLAYFIELD), `moment ${index + 1}`).toBe(0);
              // The elements are there: pixels in the top strip, which only they can light.
              expect(
                lit(frame, { x: 0, y: 0, width: 1920, height: PLAYFIELD.y }),
                `moment ${index + 1}`,
              ).toBeGreaterThan(500);
            }
          },
          TIMEOUT,
        );
      });
    }

    describeWithFfmpeg('arc on a failed play', () => {
      let real: Real | undefined;
      let start = 0;
      let length = 0;

      beforeAll(async () => {
        ({ real, start, length } = await openWithSet(await failedReplay(), 'builtin:arc'));
        await waitForPreview(real.page, (now) => now.ready && now.exact, 120_000);
      }, TIMEOUT);

      afterAll(async () => {
        await real?.launched.close();
      });

      it(
        'leaves the playfield black as the play fails and after it',
        async () => {
          const { page } = real!;
          for (const [index, share] of [0.5, 0.9, 1].entries()) {
            const frame = await previewPixels(page, start + Math.round(share * length));
            await keep(`arc-failed-${index + 1}`, await framePng(page));
            expect(lit(frame, PLAYFIELD), `moment ${index + 1}`).toBe(0);
          }
        },
        TIMEOUT,
      );
    });
  },
);
