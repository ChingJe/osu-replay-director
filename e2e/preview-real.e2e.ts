// End-to-end check of the studio's preview on a real replay (local data): the first stable replay
// of the r1 set and its beatmap set are imported, the project of the play is given the scenarios
// of `preview-rig.ts` (a crossfade, a fade through black, a time skip, a play in a group), and
// every scenario's frame in the preview is compared with the same frame of an export of it.
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../test-support/local-data.ts';
import {
  playReplayPath,
  readPlaysManifest,
  stableSongsFolder,
} from '../test-support/plays-manifest.ts';
import { importRealPlays, watchRenderWindow } from './export-run.ts';
import type { ImportedPlay } from './export-run.ts';
import { launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import type { Comparison } from './preview-rig.ts';
import {
  SCENARIOS,
  onFrameGrid,
  SPAN,
  comparePreviewWithExport,
  exactAfterMs,
  playStart,
  scenarioTimeline,
  waitForPreview,
} from './preview-rig.ts';
import { patchSavedProject, savedProject } from './saved.ts';

/** Frames of a real play on a software renderer take a while. */
const TIMEOUT = 900_000;

interface ManifestReplay {
  replayFile: string;
  client: string;
  osuPath: string;
}

/** What one launch of the app on a real replay has. */
interface Real {
  launched: LaunchedApp;
  page: Page;
  render: { log: string[]; errors: string[] };
  /** The project the studio has open, as saved. */
  saved: Awaited<ReturnType<typeof savedProject>>;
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
function firstStableReplay(): { replayFile: string; beatmapFile: string } {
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
async function failedReplay(): Promise<{ replayFile: string; beatmapFile: string }> {
  const manifest = await readPlaysManifest();
  const chosen = manifest.cases.find((entry) => entry.failed === true && entry.client === 'stable');
  if (!chosen) throw new Error('The pp manifest has no failed stable play');
  return {
    replayFile: playReplayPath(chosen.replayFile),
    beatmapFile: path.join(stableSongsFolder(), ...chosen.osuPath.split('/')),
  };
}

/**
 * Launches the app, imports the replay `source` names, opens its play, has `change` change the
 * project the play made (it is saved after), and opens the studio on it.
 */
async function openReal(
  source: { replayFile: string; beatmapFile: string },
  change: (project: Awaited<ReturnType<typeof savedProject>>['project']) => void,
): Promise<Real> {
  const launched = await launchApp();
  const { page } = launched;
  const render = watchRenderWindow(launched);
  await page.setViewportSize({ width: 1600, height: 900 });
  await mkdir(screenshotDir, { recursive: true });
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
  return { launched, page, render, saved: await savedProject(page) };
}

describeWithLocalData(
  'The studio’s preview of a real replay (local data)',
  [LOCAL_FILES.replaySetR1Manifest, LOCAL_FILES.stableInstall],
  () => {
    let real: Real;
    let start = 0;

    beforeAll(async () => {
      real = await openReal(firstStableReplay(), (project) => {
        const timeline = scenarioTimeline(project.timeline, project.layout);
        start = playStart(timeline);
        project.timeline = timeline;
        project.inOut = { in: start, out: start + SPAN };
      });
    }, TIMEOUT);

    afterAll(async () => {
      await real?.launched.close();
    });

    describeWithFfmpeg('the real replay', () => {
      it(
        'is drawn in the preview as the export draws it, frame for frame',
        async () => {
          const { page, render } = real;
          await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
          const { unequal, identical } = await comparePreviewWithExport(page, start);
          expect(unequal).toEqual([]);
          console.info(`${identical} of ${SCENARIOS.length} frames are bit for bit the export's`);
          console.info(`Exactly shown after (ms): ${exactAfterMs.join(' ')}`);
          expect(render.errors).toEqual([]);
        },
        TIMEOUT,
      );
    });
  },
);

describeWithLocalData(
  'The studio’s preview of a failed real replay (local data)',
  [LOCAL_FILES.ppPlaysManifest, LOCAL_FILES.stableInstall],
  () => {
    let real: Real;
    let start = 0;
    // The failure effect (the play's picture grayed, the stamp landing) differs by one level in
    // about a hundred pixels: what causes it is not known. A different picture is far beyond it.
    const effect: Comparison = {
      span: 6000,
      tolerance: { pixels: 200, worst: 1 },
      scenarios: [
        { name: 'failure effect', at: 1000 },
        { name: 'failure effect later', at: 2200 },
      ],
    };
    const card: Comparison = {
      span: 6000,
      scenarios: [{ name: 'failure card', at: 3500 }],
    };

    beforeAll(async () => {
      real = await openReal(await failedReplay(), (project) => {
        const main = project.timeline.video.find((track) => track.id === 'main')!;
        const fail = main.clips.find((clip) => clip.kind === 'fail');
        if (fail === undefined) throw new Error('The failed play has no failure effect');
        // The span begins a second before the effect.
        start = onFrameGrid(fail.start - 1000);
        project.inOut = { in: start, out: start + effect.span };
      });
    }, TIMEOUT);

    afterAll(async () => {
      await real?.launched.close();
    });

    describeWithFfmpeg('the failed replay', () => {
      it(
        'draws its failure effect in the preview as the export does',
        async () => {
          const { page, render } = real;
          await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
          const { unequal } = await comparePreviewWithExport(page, start, effect);
          expect(unequal).toEqual([]);
          expect(render.errors).toEqual([]);
        },
        TIMEOUT,
      );

      // KNOWN DEFECT: the preview draws the failure card of a real play (a beatmap background, so
      // a blurred one) as a black frame, though its scene view exists and is not destroyed.
      // `it.fails` passes while that holds and fails when it is fixed: then make this `it`.
      it.fails(
        'draws its failure card in the preview as the export does',
        async () => {
          const { page } = real;
          const { unequal } = await comparePreviewWithExport(page, start, card);
          expect(unequal).toEqual([]);
        },
        TIMEOUT,
      );
    });
  },
);
