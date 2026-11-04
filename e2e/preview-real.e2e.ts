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
import { importRealPlays, watchRenderWindow } from './export-run.ts';
import type { ImportedPlay } from './export-run.ts';
import { launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import {
  SCENARIOS,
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

describeWithLocalData(
  'The studio’s preview of a real replay (local data)',
  [LOCAL_FILES.replaySetR1Manifest, LOCAL_FILES.stableInstall],
  () => {
    let launched: LaunchedApp;
    let page: Page;
    let render: { log: string[]; errors: string[] };
    let start = 0;

    /** Opens the play of `play` from the library, paused at its start. */
    async function openPlay(play: ImportedPlay): Promise<void> {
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

    beforeAll(async () => {
      const manifestFile = localPath(LOCAL_FILES.replaySetR1Manifest);
      const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as {
        replays: ManifestReplay[];
      };
      const chosen = manifest.replays.find((replay) => replay.client === 'stable');
      if (!chosen) throw new Error('The r1 set has no stable replay');
      const songs = path.join(localPath(LOCAL_FILES.stableInstall), 'Songs');
      launched = await launchApp();
      page = launched.page;
      render = watchRenderWindow(launched);
      await page.setViewportSize({ width: 1600, height: 900 });
      await mkdir(screenshotDir, { recursive: true });
      const [play] = await importRealPlays(launched, [
        {
          replayFile: path.join(path.dirname(manifestFile), chosen.replayFile),
          beatmapFile: path.join(songs, chosen.osuPath),
        },
      ]);
      await openPlay(play!);
      // The project the play now has is given the scenarios, and the play opened again.
      await page.keyboard.press('Escape');
      await page.waitForSelector('#beatmap-sets[data-state="ready"]');
      const saved = await savedProject(page);
      const timeline = scenarioTimeline(saved.project.timeline, saved.project.layout);
      start = playStart(timeline);
      await patchSavedProject(page, (project) => {
        project.timeline = timeline;
        project.inOut = { in: start, out: start + SPAN };
      });
      await openPlay(play!);
      await page.keyboard.press('KeyE');
      await page.waitForSelector('.playback[data-studio]');
    }, TIMEOUT);

    afterAll(async () => {
      await launched?.close();
    });

    describeWithFfmpeg('the real replay', () => {
      it(
        'is drawn in the preview as the export draws it, frame for frame',
        async () => {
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
