// End-to-end check of real beatmaps the osu! website gives an online offset (local data): the app
// reads it from a copy of stable's database, and an export moves the song by exactly that, the
// pictures and the other sounds staying as they are. One of them is played faster (NC).
import { copyFile, cp, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { clockRate } from '@ord/core';
import type { AppliedMod, ExportJob } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { sampleExportJob } from '../test-support/export-job.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../test-support/local-data.ts';
import { readOffsetManifest } from '../test-support/offset-manifest.ts';
import type { OffsetManifest } from '../test-support/offset-manifest.ts';
import { stableSongsFolder } from '../test-support/plays-manifest.ts';
import { TEST_PLAN } from '../test-support/timeline-plan.ts';
import { editTimelineOf, longPlayFacts } from './edit-timeline.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { expectOnlySongMoved } from './song-offset-rig.ts';
import { untilValue } from './timing.ts';

/** Where in the beatmap the video starts, ms. */
const FROM = 30_000;
/** What the video holds of the play, and the part of it that is exported: clear of the fades at its ends, ms. */
const LENGTH = 6000;
const RANGE = { start: 1500, end: 4000 };

describeWithLocalData(
  'real beatmaps with an online offset',
  [LOCAL_FILES.onlineOffsetManifest, LOCAL_FILES.stableInstall],
  () => {
    describeWithFfmpeg('exported', () => {
      let launched: LaunchedApp;
      let page: Page;
      let known: OffsetManifest['stable'];

      beforeAll(async () => {
        ({ stable: known } = await readOffsetManifest());
        let root = '';
        launched = await launchApp(
          async ({ tempDir }) => {
            root = path.join(tempDir, 'osu!');
            await mkdir(root);
            await copyFile(
              path.join(localPath(LOCAL_FILES.stableInstall), 'osu!.db'),
              path.join(root, 'osu!.db'),
            );
            // Empty ones for the other sets: a Songs folder without most of them is not read.
            const songs = stableSongsFolder();
            for (const folder of await readdir(songs)) {
              await mkdir(path.join(root, 'Songs', folder), { recursive: true });
            }
            for (const { folder } of known) {
              const copy = path.join(root, 'Songs', folder);
              await cp(path.join(songs, folder), copy, { recursive: true });
            }
          },
          () => ({ ORD_STABLE_PATH: root }),
        );
        ({ page } = launched);
        const wanted = known.map(({ folder }) => `stable:${folder}`);
        const listed = async () =>
          (await invoke(page, 'library.listBeatmapSets', {})).map(({ id }) => id);
        await untilValue(listed, (ids) => wanted.every((id) => ids.includes(id)), {
          timeoutMs: 120_000,
        });
      }, 300_000);

      afterAll(async () => {
        await launched?.close();
      });

      function jobOf(md5: string, folder: string, offset: number, mods: AppliedMod[]): ExportJob {
        const job = sampleExportJob();
        if (job.source.kind !== 'auto') throw new Error('The sample job is not of Auto');
        job.source = { ...job.source, beatmap: { setId: `stable:${folder}`, md5 }, mods };
        job.video = { ...job.video, width: 1280, height: 720, fps: 60 };
        const plan = {
          ...TEST_PLAN,
          keep: [{ start: FROM, end: FROM + LENGTH * clockRate(mods) }],
          intro: {
            ...TEST_PLAN.intro,
            playerCard: { enabled: false, duration: 3000 },
            beatmapCard: { enabled: false, duration: 3000 },
          },
          outro: { ...TEST_PLAN.outro, results: { enabled: false, duration: 3000 } },
        };
        job.timeline = editTimelineOf(plan, job, longPlayFacts(clockRate(mods)));
        job.output = { ...job.output, range: RANGE };
        return { ...job, version: 3, songOffsetMs: offset };
      }

      it('have it read from the database, and only the song moves by it', async () => {
        expect(known.length).toBeGreaterThanOrEqual(3);
        expect(new Set(known.map(({ offsetMs }) => Math.sign(offsetMs)))).toEqual(new Set([1, -1]));
        for (const [index, { folder, md5, offsetMs }] of known.entries()) {
          const { songOffsetMs } = await invoke(page, 'library.beatmapSetManifest', {
            id: `stable:${folder}`,
          });
          expect(songOffsetMs, md5).toBe(offsetMs);
          const mods = index === 0 ? [{ acronym: 'NC' }] : [];
          await expectOnlySongMoved(page, jobOf(md5, folder, songOffsetMs!, mods));
        }
      }, 1_800_000);
    });
  },
);
