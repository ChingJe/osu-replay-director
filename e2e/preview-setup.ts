// How the end-to-end tests of the studio's preview get to a studio open on a play: a synthetic
// map of about 40 s with a break is imported and played by Auto, the project of the play is
// changed, and the play opened again in the studio.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { makeZip } from '../test-support/archives.ts';
import { makePng } from '../test-support/images.ts';
import { wavFile } from './wav.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { patchSavedProject, savedProject } from './saved.ts';
import type { SavedProject, SavedProjectData } from './saved.ts';
import { clickTrackWav } from './synthetic-map.ts';
import { watchRenderWindow } from './export-run.ts';

/** The map's background: bands of colour, so that blurring it changes it. */
function backgroundPng(): Uint8Array {
  const width = 320;
  const height = 180;
  return makePng(width, height, (x, y) => [
    (x * 255) / width,
    (y * 255) / height,
    ((x + y) % 64) * 4,
    255,
  ]);
}

/** The settings under which the pictures of a new project keep enough light to tell colours apart. */
export const LIT_PICTURES = { playback: { backgroundDim: 70 } };

/** Stores `LIT_PICTURES` as the settings, before the projects are made; the page reads them again. */
export async function lightNewProjects({ page }: { readonly page: Page }): Promise<void> {
  await invoke(page, 'settings.writePortable', { settings: LIT_PICTURES });
  await page.reload();
  await page.waitForSelector('#beatmap-sets, #library', { timeout: 60_000 });
}

/** The length of the map the tests share, ms: its last circle is at this time. */
export const DEFAULT_MAP_MS = 40_000;

/** The timing of the map the tests share: 120 BPM in 4/4. */
const DEFAULT_TIMING: readonly string[] = ['0,500,4,1,0,70,1,0'];

/** Circles every 400 ms from 1 s to `lastMs`, with a break from 18 s to 24 s. */
function longOsuFile(
  lastMs: number,
  timingPoints: readonly string[],
  extraEvents: readonly string[] = [],
  general: Readonly<Record<string, string | number>> = {},
): string {
  const hitObjects: string[] = [];
  for (let time = 1000; time <= lastMs; time += 400) {
    if (time > 17_000 && time < 24_000) continue;
    const k = hitObjects.length;
    hitObjects.push(`${80 + ((k * 97) % 350)},${80 + ((k * 61) % 220)},${time},1,0`);
  }
  return osuFile({
    general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0, ...general },
    metadata: {
      Title: 'Preview Song',
      Artist: 'Synthetic Artist',
      Creator: 'Test Mapper',
      Version: 'Long',
    },
    difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
    events: ['0,0,"bg.png",0,0', '2,18000,24000', ...extraEvents],
    timingPoints,
    hitObjects,
  });
}

export interface PreviewApp {
  readonly launched: LaunchedApp;
  readonly page: Page;
  readonly render: { log: string[]; errors: string[] };
}

/**
 * Launches the app with the long synthetic map in its library. `before` runs on the fresh page
 * first (to set the user's settings). `lastMs` is the time of the map's last circle (a map of
 * 20 minutes or more is a long project; its sound is then a quiet, low-rate file to stay small).
 * `timingPoints` are the lines of the map's `[TimingPoints]`; `song` is the map's sound file (a WAV).
 */
export async function launchWithLongMap(
  before: (launched: LaunchedApp) => Promise<void> = async () => {},
  lastMs: number = DEFAULT_MAP_MS,
  timingPoints: readonly string[] = DEFAULT_TIMING,
  song?: Buffer,
  storyboard?: {
    /** Lines added to the difficulty's `[Events]`. */
    readonly events?: readonly string[];
    /** `[General]` fields of the difficulty. */
    readonly general?: Readonly<Record<string, string | number>>;
    /** Files added to the set (the `.osb` and the pictures it names). */
    readonly files: readonly { readonly name: string; readonly data: Uint8Array | string }[];
  },
): Promise<PreviewApp> {
  const launched = await launchApp();
  const { page } = launched;
  const render = watchRenderWindow(launched);
  await before(launched);
  await page.setViewportSize({ width: 1600, height: 900 });
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Preview Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      {
        name: 'Synthetic Artist - Preview Song (Test Mapper) [Long].osu',
        data: longOsuFile(lastMs, timingPoints, storyboard?.events, storyboard?.general),
      },
      {
        name: 'click.wav',
        data:
          song ??
          (lastMs === DEFAULT_MAP_MS
            ? clickTrackWav(46_000)
            : wavFile(lastMs + 6000, { sampleRate: 8000, clicks: { everyMs: 500 } })),
        deflate: true,
      },
      { name: 'bg.png', data: backgroundPng() },
      ...(storyboard?.files ?? []),
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  return { launched, page, render };
}

/** Opens the play of the only beatmap in the library, paused at its start. */
export async function openPlay(page: Page): Promise<void> {
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
}

/**
 * Gets the project the play has changed and the play opened in the studio. The first time
 * (`first`) the play is opened once to make its project; later the open play is left for the
 * library. `change` reads the project saved now and gives what `patch` needs to change it.
 * Resolves to the project the studio has open.
 */
export async function openStudioWith<T>(
  page: Page,
  first: boolean,
  change: (saved: SavedProject) => T,
  patch: (project: SavedProjectData, made: T) => void,
): Promise<SavedProject> {
  if (first) {
    await openPlay(page);
    await page.keyboard.press('Escape');
  } else if (await page.isVisible('.playback')) {
    await page.click('[data-tip="Back to the library"]');
  }
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  const made = change(await savedProject(page));
  await patchSavedProject(page, (project) => patch(project, made));
  await openPlay(page);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
  return savedProject(page);
}
