// How the end-to-end tests of the studio get to it open on a real replay (local data): the replay
// and its beatmap set are imported, the play is opened, the project it made is changed, and the
// play is opened again in the studio.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import { LOCAL_FILES, localPath } from '../test-support/local-data.ts';
import {
  playReplayPath,
  readPlaysManifest,
  stableSongsFolder,
} from '../test-support/plays-manifest.ts';
import { importRealPlays, watchRenderWindow } from './export-run.ts';
import type { ImportedPlay } from './export-run.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { patchSavedProject, savedProject } from './saved.ts';

interface ManifestReplay {
  replayFile: string;
  client: string;
  osuPath: string;
}

/** What one launch of the app on a real replay has. */
export interface Real {
  launched: LaunchedApp;
  page: Page;
  render: { log: string[]; errors: string[] };
  /** The project the studio has open, as saved. */
  saved: Awaited<ReturnType<typeof savedProject>>;
  /** The play, as the library lists it. */
  play: ImportedPlay;
}

/** A replay and the beatmap file it was played on. */
export interface RealSource {
  replayFile: string;
  beatmapFile: string;
}

/** Opens the play of `play` from the library, paused at its start. */
async function openPlay(page: Page, play: ImportedPlay): Promise<void> {
  if (await page.isVisible('.playback')) await page.click('[data-tip="Back to the library"]');
  await page.waitForSelector('#beatmap-sets');
  await page.click(`#beatmap-sets [data-set-id="${play.beatmap.setId}"]`);
  await page.click(`#detail [data-md5="${play.beatmap.md5}"]`);
  await page.click(`#detail [data-replay="${play.replay.id}"] [data-action="play-replay"]`);
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 120_000 });
  await waitForPlayback(page, (now) => now.playing, 120_000);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
}

/** The first stable replay of the r1 set. */
export function firstStableReplay(): RealSource {
  const manifestFile = localPath(LOCAL_FILES.replaySetR1Manifest);
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as { replays: ManifestReplay[] };
  const chosen = manifest.replays.find((replay) => replay.client === 'stable');
  if (!chosen) throw new Error('The r1 set has no stable replay');
  return {
    replayFile: path.join(path.dirname(manifestFile), chosen.replayFile),
    beatmapFile: path.join(stableSongsFolder(), chosen.osuPath),
  };
}

/** A failed play of the pp manifest (the failed stable replay the export checks use). */
export async function failedReplay(): Promise<RealSource> {
  const manifest = await readPlaysManifest();
  const chosen = manifest.cases.find((entry) => entry.failed === true && entry.client === 'stable');
  if (!chosen) throw new Error('The pp manifest has no failed stable play');
  return {
    replayFile: playReplayPath(chosen.replayFile),
    beatmapFile: path.join(stableSongsFolder(), ...chosen.osuPath.split('/')),
  };
}

/**
 * Launches the app (`before` runs on it first, to set up what it answers), imports the replay
 * `source` names, opens its play, has `change` change the project the play made (it is saved
 * after), and opens the studio on it.
 */
export async function openReal(
  source: RealSource,
  change: (project: Awaited<ReturnType<typeof savedProject>>['project']) => void,
  before: (launched: LaunchedApp) => Promise<void> = async () => {},
): Promise<Real> {
  const launched = await launchApp();
  const { page } = launched;
  const render = watchRenderWindow(launched);
  await before(launched);
  await page.setViewportSize({ width: 1600, height: 900 });
  const [play] = await importRealPlays(launched, [source]);
  await openPlay(page, play!);
  // The project the play now has is changed, and the play opened again.
  await page.keyboard.press('Escape');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  const saved = await savedProject(page);
  change(saved.project);
  await patchSavedProject(page, (project) => Object.assign(project, saved.project));
  await openPlay(page, play!);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
  return { launched, page, render, saved: await savedProject(page), play: play! };
}

/** Opens the studio again on the play of `real`, as its project is saved now. */
export async function reopenStudio(real: Real): Promise<void> {
  await openPlay(real.page, real.play);
  await real.page.keyboard.press('KeyE');
  await real.page.waitForSelector('.playback[data-studio]');
}
