// End-to-end check that a set whose picture follows the beat does so in the real preview: the
// set's layout preset is applied to the studio's project of a synthetic map played by Auto, a
// kiai section is switched on half way through (the timing point's effect flag), and the preview
// is read at ten moments across one beat before and during kiai. The ring that surrounds the
// picture in kiai must be drawn at some moment of the beat and at none outside kiai, and no pixel
// may come into the playfield (x 384–1536, y 126–990) at any of them. The picture's own ring must
// be 76 px across around the 64 px picture at every one of them. Each picture is kept in
// `test-results/e2e/sets` (and in `ORD_E2E_SHOTS_DIR` when that is set) for the eye.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { describeWithHelper } from '../test-support/helper.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { SETS } from '../packages/core/src/style-packs/builtin/sets/index.ts';
import { fakeOnlineAnswers } from './fake-online.ts';
import { answerImportDialog, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { playStart, previewPixels, waitForPreview } from './preview-rig.ts';
import { openPlay } from './preview-setup.ts';
import { patchSavedProject } from './saved.ts';
import { SAVES_SHOTS, keepShot } from './shots.ts';
import { clickTrackWav } from './synthetic-map.ts';

const TIMEOUT = 600_000;

/** The sets whose picture pulses with the beat: those whose player is drawn with a ring. */
const BEAT_SETS = SETS.filter((tokens) => tokens.playerInfo.shape.kind === 'ring');

/** The elements the game itself draws: the playfield and its prompts. */
const GAME_ELEMENTS = ['playfield', 'skip', 'countdown'];

/** The playfield in the 1920 by 1080 frame. */
const PLAYFIELD = { x: 384, y: 126, width: 1152, height: 864 };

/** The length of a beat of the map, in ms, and when kiai starts, in ms of the map. */
const BEAT = 500;
const KIAI_FROM = 7000;

/** A map of 14 s at 120 BPM with kiai from `KIAI_FROM`. */
function mapFile(): string {
  const hitObjects: string[] = [];
  for (let time = 1000; time <= 13_000; time += 400) {
    const k = hitObjects.length;
    hitObjects.push(`${80 + ((k * 97) % 350)},${80 + ((k * 61) % 220)},${time},1,0`);
  }
  return osuFile({
    general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0 },
    metadata: {
      Title: 'Beat Song',
      Artist: 'Synthetic Artist',
      Creator: 'Test Mapper',
      Version: 'Short',
    },
    difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
    timingPoints: [`0,${BEAT},4,1,0,70,1,0`, `${KIAI_FROM},${BEAT},4,1,0,70,1,1`],
    hitObjects,
  });
}

/** The middle of the picture in the 1920 by 1080 frame. */
const PICTURE = { x: 960, y: 52 };

/** Whether the pixel at (`x`, `y`) of an RGBA frame 1920 wide is lime, in any strength. */
function isLime(frame: Buffer, x: number, y: number): boolean {
  const at = (y * 1920 + x) * 4;
  return frame[at + 1]! > 40 && frame[at + 2]! < frame[at + 1]! * 0.5;
}

/** The lime pixels whose distance from the picture's middle is between `from` and `to` px. */
function limeBetween(frame: Buffer, from: number, to: number): number {
  let count = 0;
  for (let y = 0; y <= 110; y++) {
    for (let x = 900; x <= 1020; x++) {
      const distance = Math.hypot(x - PICTURE.x, y - PICTURE.y);
      if (distance >= from && distance <= to && isLime(frame, x, y)) count++;
    }
  }
  return count;
}

/**
 * The pixels of the picture's outer ring: those between 41.5 and 51 px from the picture's middle
 * that are lime in any strength (the ring fades out over a beat), where the picture's own ring,
 * at most 40.3 px out while it pulses, does not reach.
 */
const ringPixels = (frame: Buffer): number => limeBetween(frame, 41.5, 51);

/**
 * The picture's own ring is 6 px wide and its outer edge is 38 px from the picture's middle (a
 * little more while it pulses), around the 32 px radius of the picture: lime all along the
 * annulus just inside that edge, and not a pixel of it over the picture.
 */
function checkPictureRing(frame: Buffer, name: string): void {
  expect(limeBetween(frame, 37.4, 38), `${name}: the ring's outer edge`).toBeGreaterThan(80);
  expect(limeBetween(frame, 24, 31), `${name}: the ring over the picture`).toBe(0);
}

/** Pixels that are not black in a rectangle of an RGBA frame 1920 wide. */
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

/** Saves a picture for the eye, when the run saves pictures. */
async function keep(page: Page, name: string): Promise<void> {
  if (!SAVES_SHOTS) return;
  const url = await page.evaluate(() => window.__ordTestPreview!.png());
  const dir = path.join(screenshotDir, 'sets');
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${name}.png`);
  await writeFile(file, Buffer.from(url!.split(',')[1]!, 'base64'));
  await keepShot(file, name);
}

describeWithHelper('A set that follows the beat', () => {
  describeWithFfmpeg('the studio', () => {
    for (const tokens of BEAT_SETS) {
      describeBeat(tokens.id, `builtin:${tokens.id}`);
    }
  });
});

function describeBeat(id: string, preset: string): void {
  describeWithFfmpeg(id, () => {
    let launched: LaunchedApp | undefined;
    let page: Page;
    let start = 0;

    beforeAll(async () => {
      launched = await launchApp();
      page = launched.page;
      await fakeOnlineAnswers(launched, { avatars: false, realPerformance: true });
      await page.setViewportSize({ width: 1600, height: 900 });
      const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Beat Song.osz');
      await mkdir(path.dirname(archive), { recursive: true });
      await writeFile(
        archive,
        makeZip([
          { name: 'Synthetic Artist - Beat Song (Test Mapper) [Short].osu', data: mapFile() },
          { name: 'click.wav', data: clickTrackWav(16_000), deflate: true },
        ]),
      );
      await answerImportDialog(launched.app, [archive]);
      await page.waitForSelector('#beatmap-sets[data-state="ready"]');
      await page.click('#import-button');
      await page.click('[data-item="import-files"]');
      await page.waitForSelector('#beatmap-sets[data-count="1"]');
      await openPlay(page);
      await page.keyboard.press('KeyE');
      await page.waitForSelector('.playback[data-studio]');
      await page.click('[data-tab="layouts"]');
      await page.click(`[data-layout-preset="${preset}"]`);
      await page.waitForSelector(`[data-layout-preset="${preset}"][aria-pressed="true"]`);
      // The studio saves its project as it leaves it: leave first, then change the saved one.
      await page.click('[data-tip="Back to the library"]');
      await page.waitForSelector('#beatmap-sets[data-state="ready"]');
      await patchSavedProject(page, (project) => {
        start = playStart(project.timeline);
        for (const track of project.timeline.video) {
          const own = track.clips.some(
            (clip) => clip.kind === 'element' && GAME_ELEMENTS.includes(clip.type),
          );
          if (track.id === 'playfield' || own) track.disabled = true;
          // The map has no picture: the background track is a black frame.
          for (const clip of track.clips) {
            if (clip.kind === 'background') {
              clip.colour = '#000000';
              clip.dim = 0;
            }
          }
        }
      });
      await openPlay(page);
      await page.keyboard.press('KeyE');
      await page.waitForSelector('.playback[data-studio]');
      await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    }, TIMEOUT);

    afterAll(async () => {
      await launched?.close();
    });

    it(
      'draws the outer ring on some beat of kiai and never outside it, with the playfield clear',
      async () => {
        // Ten moments, a tenth of a beat apart, across one beat in each section.
        const across = async (from: number, name: string): Promise<number[]> => {
          const found: number[] = [];
          for (let step = 0; step < 10; step++) {
            const frame = await previewPixels(page, start + from + (step * BEAT) / 10);
            await keep(page, `${id}-${name}-${step + 1}`);
            expect(lit(frame, PLAYFIELD), `${name} ${step + 1}: the playfield`).toBe(0);
            checkPictureRing(frame, `${name} ${step + 1}`);
            found.push(ringPixels(frame));
          }
          return found;
        };
        const before = await across(3000, 'plain');
        const during = await across(KIAI_FROM + 2000, 'kiai');
        expect(Math.max(...before), `outside kiai: ${before.join(' ')}`).toBeLessThan(20);
        // Some moment of the beat shows the ring (it fades out over the beat, so not every one).
        expect(Math.max(...during), `in kiai: ${during.join(' ')}`).toBeGreaterThan(100);
      },
      TIMEOUT,
    );
  });
}
