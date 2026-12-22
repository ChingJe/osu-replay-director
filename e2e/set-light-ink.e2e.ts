// End-to-end check that a set of styles with an ink follows the theme's text colour onto a light
// background: the set's layout preset is applied to the studio's project of a synthetic map played
// by Auto (which has no picture), the theme's text colour is set dark and the background track
// fills the frame with a light colour, and the preview is read at four moments of the play. No
// pixel of the frame may be lighter than that background (the light ink would be), the playfield
// (the game's elements hidden) must show the background alone, and the regions round it must hold
// dark pixels: the elements are there, in the dark ink. Each picture is kept in
// `test-results/e2e/sets` (and in `ORD_E2E_SHOTS_DIR` when that is set) for the eye.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { describeWithHelper } from '../test-support/helper.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../packages/core/src/index.ts';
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

/** The sets with an ink: every set whose tokens have one. */
const INKED = SETS.filter((tokens) => tokens.ink !== null);

/** The dark text colour the theme is given, and the light background of the frame. */
const DARK_TEXT = '#161616';
const LIGHT_BACKGROUND = [0xe6, 0xe1, 0xd6] as const;

/** The elements the game itself draws: the playfield and its prompts. */
const GAME_ELEMENTS = ['playfield', 'skip', 'countdown'];

/** The playfield in the 1920 by 1080 frame. */
const PLAYFIELD = { x: 384, y: 126, width: 1152, height: 864 };

/** The whole frame, and the box of the player's picture in it. */
const WHOLE = { x: 0, y: 0, width: 1920, height: 1080 };
const PICTURE = { x: 928, y: 6, width: 64, height: 64 };

/** The regions round the playfield, and the fewest dark pixels each must have. */
const REGIONS = [
  { name: 'top', x: 0, y: 0, width: 1920, height: PLAYFIELD.y, least: 1_000 },
  {
    name: 'left',
    x: 0,
    y: PLAYFIELD.y,
    width: PLAYFIELD.x,
    height: PLAYFIELD.height,
    least: 1_000,
  },
  { name: 'bottom', x: 0, y: 990, width: 1920, height: 90, least: 1_000 },
] as const;

/** A map of 14 s with no picture: circles every 400 ms from one second. */
function mapFile(): string {
  const hitObjects: string[] = [];
  for (let time = 1000; time <= 13_000; time += 400) {
    const k = hitObjects.length;
    hitObjects.push(`${80 + ((k * 97) % 350)},${80 + ((k * 61) % 220)},${time},1,0`);
  }
  return osuFile({
    general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0 },
    metadata: {
      Title: 'Light Song',
      Artist: 'Synthetic Artist',
      Creator: 'Test Mapper',
      Version: 'Short',
    },
    difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
    timingPoints: ['0,500,4,1,0,70,1,0'],
    hitObjects,
  });
}

/** The lightness of an RGBA pixel of a frame 1920 wide. */
const lightness = (frame: Buffer, at: number): number =>
  0.2126 * frame[at]! + 0.7152 * frame[at + 1]! + 0.0722 * frame[at + 2]!;

const BACKGROUND_LIGHTNESS =
  0.2126 * LIGHT_BACKGROUND[0] + 0.7152 * LIGHT_BACKGROUND[1] + 0.0722 * LIGHT_BACKGROUND[2];

/** What a picture holds: the pixels lighter than the background, and the dark ones in a box. */
function counted(
  frame: Buffer,
  box: { x: number; y: number; width: number; height: number },
  test: (lightness: number) => boolean,
): number {
  let count = 0;
  for (let y = box.y; y < box.y + box.height; y++) {
    for (let x = box.x; x < box.x + box.width; x++) {
      if (test(lightness(frame, (y * 1920 + x) * 4))) count++;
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

describeWithHelper('A set with an ink on a light background', () => {
  describeWithFfmpeg('the studio', () => {
    for (const tokens of INKED) {
      const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === `builtin:${tokens.id}`)!;

      describeLight(tokens.id, preset.id);
    }
  });
});

function describeLight(id: string, preset: string): void {
  describeWithFfmpeg(id, () => {
    let launched: LaunchedApp | undefined;
    let page: Page;
    let start = 0;
    let length = 0;

    beforeAll(async () => {
      launched = await launchApp();
      page = launched.page;
      await fakeOnlineAnswers(launched, { avatars: false, realPerformance: true });
      await page.setViewportSize({ width: 1600, height: 900 });
      const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Light Song.osz');
      await mkdir(path.dirname(archive), { recursive: true });
      await writeFile(
        archive,
        makeZip([
          { name: 'Synthetic Artist - Light Song (Test Mapper) [Short].osu', data: mapFile() },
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
        const play = project.timeline.video
          .flatMap((track) => track.clips)
          .find((clip) => clip.kind === 'playfield')!;
        length = (play.outPoint - play.inPoint) / project.timeline.clockRate;
        // The theme's text colour is the set's ink: set dark in every clip's own theme, the set follows.
        type Themed = { theme: { colours: { text: string } } };
        const inks: Themed[] = [
          ...project.timeline.video.flatMap((track) => track.clips as unknown as Themed[]),
          ...Object.values(project.scenes as Record<string, Themed[]>).flat(),
          project.thumbnail as unknown as Themed,
        ].filter((holder) => holder.theme !== undefined);
        for (const holder of inks) holder.theme.colours.text = DARK_TEXT;
        for (const track of project.timeline.video) {
          const own = track.clips.some(
            (clip) => clip.kind === 'element' && GAME_ELEMENTS.includes(clip.type),
          );
          if (track.id === 'playfield' || own) track.disabled = true;
          // The map has no picture: the background track fills the frame with its colour.
          for (const clip of track.clips) {
            if (clip.kind === 'background') {
              clip.colour = `#${LIGHT_BACKGROUND.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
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
      'draws the dark ink, nothing lighter than the background, and keeps the playfield clear',
      async () => {
        for (const [index, share] of [0.15, 0.4, 0.65, 0.9].entries()) {
          const frame = await previewPixels(page, start + Math.round(share * length));
          await keep(page, `${id}-light-${index + 1}`);
          const label = `moment ${index + 1}`;
          // The player's picture (here a tone with its initial) is not written in the ink.
          const lighter =
            counted(frame, WHOLE, (value) => value > BACKGROUND_LIGHTNESS + 3) -
            counted(frame, PICTURE, (value) => value > BACKGROUND_LIGHTNESS + 3);
          expect(lighter, `${label}: pixels lighter than the background`).toBe(0);
          const changed = counted(
            frame,
            PLAYFIELD,
            (value) => Math.abs(value - BACKGROUND_LIGHTNESS) > 1,
          );
          expect(changed, `${label}: the playfield`).toBe(0);
          for (const region of REGIONS) {
            const dark = counted(frame, region, (value) => value < BACKGROUND_LIGHTNESS - 80);
            expect(dark, `${label}: the ${region.name} region`).toBeGreaterThan(region.least);
          }
        }
      },
      TIMEOUT,
    );
  });
}
