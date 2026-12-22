// End-to-end check that the built-in sets of styles keep clear of the playfield: each set's layout
// preset is applied to the studio's project of a real replay (local data), with the beatmap's
// background and the playfield, the skip button and the countdown hidden, and the preview is read
// at four moments of the play (and, for a set with plates and one without, at three of a failed one). One launch per replay serves every
// set: each set is put on the project as the play made it. No pixel inside the playfield
// (x 384–1536, y 126–990) may be anything but the black the hidden background leaves, and each
// region round it (the top strip, the two side columns, the bottom strip) must hold lit pixels:
// the elements are there (the bottom strip's three modules are each checked on their own). Each
// picture is kept in `test-results/e2e/sets` (and in `ORD_E2E_SHOTS_DIR` when that is set) for
// the eye; nothing is asserted about how it looks.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../packages/core/src/index.ts';
import { SETS } from '../packages/core/src/style-packs/builtin/sets/index.ts';
import { LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { fakeOnlineAnswers } from './fake-online.ts';
import { screenshotDir } from './launch.ts';
import { playStart, previewPixels, waitForPreview } from './preview-rig.ts';
import { failedReplay, firstStableReplay, openReal, reopenStudio } from './real-studio.ts';
import type { Real, RealSource } from './real-studio.ts';
import { patchSavedProject } from './saved.ts';
import type { SavedProjectData } from './saved.ts';
import { SAVES_SHOTS, keepShot } from './shots.ts';

/** Frames of a real play on a software renderer take a while. */
const TIMEOUT = 1_800_000;

/** The sets (layout presets) that are checked: every set there is. */
const CHECKED = SETS.map((tokens) => {
  const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === `builtin:${tokens.id}`);
  if (preset === undefined) throw new Error(`The set "${tokens.id}" has no layout preset.`);
  return { id: tokens.id, preset: preset.id, plates: tokens.backing.kind === 'plate' };
});

/** The elements the game itself draws: the playfield and its prompts. */
const GAME_ELEMENTS = ['playfield', 'skip', 'countdown'];

/** The playfield in the 1920 by 1080 frame. */
const PLAYFIELD = { x: 384, y: 126, width: 1152, height: 864 };

/** How far through the play (0–1) each of the four pictures is taken. */
const MOMENTS = [0.08, 0.32, 0.68, 0.97] as const;

/** The sets checked on the failed play: one that draws plates and one that does not. */
const FAILED_CHECKED = [
  CHECKED.find((set) => set.plates),
  CHECKED.find((set) => !set.plates),
].filter((set) => set !== undefined);

/**
 * The regions round the playfield, in the 1920 by 1080 frame, and the fewest lit pixels each must
 * have; `leastThin` is the least for a set that draws no plates, whose elements are lines and
 * light type (the bottom modules light least).
 */
const REGIONS: readonly {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  least: number;
  leastThin?: number;
}[] = [
  { name: 'top', x: 0, y: 0, width: 1920, height: PLAYFIELD.y, least: 10_000 },
  {
    name: 'left',
    x: 0,
    y: PLAYFIELD.y,
    width: PLAYFIELD.x,
    height: PLAYFIELD.height,
    // The strain graph and the leaderboard are 316 wide, the leaderboard 424 high; a floor that the
    // narrower drawings (304 wide, and the old 7/8 one) met too, so that it only catches a column
    // that is gone.
    least: 22_000,
  },
  {
    name: 'right',
    x: PLAYFIELD.x + PLAYFIELD.width,
    y: PLAYFIELD.y,
    width: 1920 - PLAYFIELD.x - PLAYFIELD.width,
    height: PLAYFIELD.height,
    least: 800,
  },
  // The bottom strip holds three modules side by side, each with a floor of its own so that a
  // missing one fails (the room round each is its box and the half of the gap on either side).
  ...[
    { name: 'bottom combo', x: 552, width: 256, least: 6_000, leastThin: 300 },
    { name: 'bottom hit error', x: 808, width: 304, least: 8_000, leastThin: 1_200 },
    { name: 'bottom pp', x: 1112, width: 256, least: 6_000, leastThin: 500 },
  ].map((module) => ({
    ...module,
    y: PLAYFIELD.y + PLAYFIELD.height,
    height: 1080 - PLAYFIELD.y - PLAYFIELD.height,
  })),
];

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

/**
 * Checks a picture of a play: nothing is lit in the playfield, and every region round it has
 * what its elements light (`label` says which picture).
 */
function expectClear(frame: Buffer, label: string, plates: boolean): void {
  expect(lit(frame, PLAYFIELD), `${label}: the playfield`).toBe(0);
  for (const region of REGIONS) {
    expect(lit(frame, region), `${label}: the ${region.name} region`).toBeGreaterThan(
      plates ? region.least : (region.leastThin ?? region.least),
    );
  }
}

/** The frame the preview shows, as PNG bytes. */
async function framePng(page: Page): Promise<Buffer> {
  const url = await page.evaluate(() => window.__ordTestPreview!.png());
  return Buffer.from(url!.split(',')[1]!, 'base64');
}

/** Saves a picture for the eye, when the run saves pictures. */
async function keep(name: string, png: Buffer): Promise<void> {
  if (!SAVES_SHOTS) return;
  const dir = path.join(screenshotDir, 'sets');
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${name}.png`);
  await writeFile(file, png);
  await keepShot(file, name);
}

/** Where a play is on the time line of the project: the video times of its start, end and fail. */
interface PlayTimes {
  start: number;
  /** When the play, or the part of the video the elements are over, ends (the results come). */
  length: number;
  /** When the play ends on the time line: the fail of a failed play, else the last object. */
  playEnd: number;
}

/** The project a play made when it was opened, as saved, with nothing of a set applied. */
type AsOpenedProject = SavedProjectData;

/**
 * Launches the app on `source` with the studio open. One launch serves every set (the import and
 * the first open of a real play are what a launch costs); `applySet` puts each set on it.
 */
async function openPlay(source: RealSource): Promise<{ real: Real; asOpened: AsOpenedProject }> {
  const real = await openReal(
    source,
    () => undefined,
    (launched) => fakeOnlineAnswers(launched, { avatars: false, realPerformance: true }),
  );
  return { real, asOpened: structuredClone(real.saved.project) };
}

/**
 * Puts the layout preset `preset` on the play in the open studio, with everything that is not an
 * information element hidden; resolves to the times of the play on the time line. The project is
 * first put back as the play made it, so that nothing of the set before stays on it.
 */
async function applySet(real: Real, asOpened: AsOpenedProject, preset: string): Promise<PlayTimes> {
  const times: PlayTimes = { start: 0, length: 0, playEnd: 0 };
  const { page } = real;
  // The studio saves its project as it leaves it: leave first, then change the saved one.
  await page.click('[data-tip="Back to the library"]');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await patchSavedProject(page, (project) => Object.assign(project, structuredClone(asOpened)));
  await reopenStudio(real);
  await page.click('[data-tab="layouts"]');
  await page.click(`[data-layout-preset="${preset}"]`);
  await page.waitForSelector(`[data-layout-preset="${preset}"][aria-pressed="true"]`);
  await page.click('[data-tip="Back to the library"]');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await patchSavedProject(page, (project) => {
    times.start = playStart(project.timeline);
    // The play lasts until the card of its results comes (which fills the frame by design).
    const clips = project.timeline.video.flatMap((track) => track.clips);
    const results = clips.find((clip) => clip.kind === 'scene' && clip.scene === 'results');
    const play = clips.find((clip) => clip.kind === 'playfield')!;
    times.playEnd = times.start + (play.outPoint - play.inPoint) / project.timeline.clockRate;
    times.length =
      results === undefined ? times.playEnd - times.start : results.start - times.start;
    // The beatmap's picture, the playfield, the skip button and the countdown are tracks of the
    // time line: switched off, they draw nothing and the elements are the only thing left.
    for (const track of project.timeline.video) {
      const own = track.clips.some(
        (clip) => clip.kind === 'element' && GAME_ELEMENTS.includes(clip.type),
      );
      if (track.id === 'background' || track.id === 'playfield' || own) track.disabled = true;
    }
  });
  await reopenStudio(real);
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
  return times;
}

describeWithLocalData(
  'The sets of styles on real replays (local data)',
  [LOCAL_FILES.replaySetR1Manifest, LOCAL_FILES.ppPlaysManifest, LOCAL_FILES.stableInstall],
  () => {
    describeWithFfmpeg('on a play', () => {
      let open: Awaited<ReturnType<typeof openPlay>> | undefined;

      beforeAll(async () => {
        open = await openPlay(firstStableReplay());
      }, TIMEOUT);

      afterAll(async () => {
        await open?.real.launched.close();
      });

      for (const set of CHECKED) {
        it(
          `${set.id} leaves the playfield black at four moments of a play, with the elements around it`,
          async () => {
            const { real, asOpened } = open!;
            const times = await applySet(real, asOpened, set.preset);
            for (const [index, share] of MOMENTS.entries()) {
              const frame = await previewPixels(
                real.page,
                times.start + Math.round(share * times.length),
              );
              await keep(`${set.id}-${index + 1}`, await framePng(real.page));
              expectClear(frame, `${set.id}, moment ${index + 1}`, set.plates);
            }
          },
          TIMEOUT,
        );
      }
    });

    describeWithFfmpeg('on a failed play', () => {
      let open: Awaited<ReturnType<typeof openPlay>> | undefined;

      beforeAll(async () => {
        open = await openPlay(await failedReplay());
      }, TIMEOUT);

      afterAll(async () => {
        await open?.real.launched.close();
      });

      for (const set of FAILED_CHECKED) {
        it(
          `${set.id} leaves the playfield black as the play fails and after it`,
          async () => {
            const { real, asOpened } = open!;
            const times = await applySet(real, asOpened, set.preset);
            const { page } = real;
            // Inside the play, where the elements are drawn: half way, near the end and the last
            // frame before the fail. Every region must have its elements in each.
            const inside = [
              times.start + (times.playEnd - times.start) / 2,
              times.start + (times.playEnd - times.start) * 0.9,
              times.playEnd - 20,
            ];
            for (const [index, at] of inside.entries()) {
              const frame = await previewPixels(page, Math.round(at));
              await keep(`${set.id}-failed-${index + 1}`, await framePng(page));
              expectClear(frame, `${set.id}, failed play, moment ${index + 1}`, set.plates);
            }
            // Just after the fail the elements are gone with the play, and the failure effect is a
            // track that is hidden here: the playfield is black and nothing else is asked.
            expect(times.playEnd + 150).toBeLessThan(times.start + times.length);
            const after = await previewPixels(page, Math.round(times.playEnd + 150));
            await keep(`${set.id}-failed-after`, await framePng(page));
            expect(lit(after, PLAYFIELD), `${set.id}, just after the fail: the playfield`).toBe(0);
          },
          TIMEOUT,
        );
      }
    });
  },
);
