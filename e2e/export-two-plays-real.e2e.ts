// The checks of `export-two-plays.e2e.ts` on real replays (local data: the replay set r1 and the
// beatmaps of the stable Songs folder): a stable play beside a lazer one, and one with HR beside
// one without, each half of the video as that play alone has it, to the pixel and the sample; and
// a background that follows the cursor of one of them.
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_PACKS, BUILTIN_THEMES, clockRate, parseOsr } from '@ord/core';
import type { ExportJob } from '@ord/core';
import { arrangeTwoPlays, playOf } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { arrangedJob } from '../test-support/arranged-plays.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../test-support/local-data.ts';
import { stableSongsFolder } from '../test-support/plays-manifest.ts';
import { playReplay } from '../test-support/replay-verification.ts';
import { stylePackZip } from '../test-support/style-packs.ts';
import type { Manifest } from '../test-support/style-packs.ts';
import { longPlayFacts } from './edit-timeline.ts';
import { exportFramesDir, importRealPlays, watchRenderWindow } from './export-run.ts';
import type { RealPlay } from './export-run.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  compareSide,
  expectEachAsAlone,
  expectSameSide,
  exportKept,
  pairJobs,
  pixelDifferences,
  writePicture,
} from './two-plays-rig.ts';
import type { Area, PairedPlay } from './two-plays-rig.ts';

const TIMEOUT = 900_000;
/** How much of the plays is shown, beatmap ms. */
const SPAN_MS = 4000;
const framesDir = exportFramesDir('export-two-plays-real');

/** The comparison of Arc drawn from the pp of the one play there is, on both of its sides. */
const BOTH_SIDES_ALONE: Manifest = {
  ...(JSON.parse(
    JSON.stringify(
      BUILTIN_PACKS.find(({ manifest }) => manifest.id === 'builtin:comparison.arc')!.manifest,
    ).replaceAll(/\b(?:left|right)\.(pp|score|failed\.time)\b/gu, '$1'),
  ) as Manifest),
  id: 'example:pp.both-sides',
  type: 'pp',
};

const plate = (x: number): Area => ({
  x: x / 1920,
  y: 934 / 1080,
  width: 320 / 1920,
  height: 110 / 1080,
});
const PLATES = { left: plate(520), right: plate(1080) } as const;

interface Entry {
  readonly beatmapMd5: string;
  readonly osuPath: string;
  readonly client: 'stable' | 'lazer';
  readonly mods: readonly string[];
  readonly replayFile: string;
}

const SPEEDS: Readonly<Record<string, number>> = { DT: 1.5, NC: 1.5, HT: 0.75, DC: 0.75 };
const speedOf = ({ mods }: Entry): number =>
  mods.reduce((speed, mod) => speed * (SPEEDS[mod] ?? 1), 1);

/** The first two plays of one difficulty, at one speed, of which one is `first` and one `second`. */
function pairOf(
  entries: readonly Entry[],
  first: (entry: Entry) => boolean,
  second: (entry: Entry) => boolean,
): [Entry, Entry] {
  for (const one of entries.filter(first)) {
    const two = entries.find(
      (entry) =>
        second(entry) && entry.beatmapMd5 === one.beatmapMd5 && speedOf(entry) === speedOf(one),
    );
    if (two !== undefined) return [one, two];
  }
  throw new Error('The replay set has no such pair');
}

describeWithLocalData(
  'a video of two real plays',
  [LOCAL_FILES.replaySetR1Manifest, LOCAL_FILES.stableInstall],
  () => {
    let launched: LaunchedApp;
    let page: Page;
    let render: { errors: string[] };
    let pairs: Record<'clients' | 'hardRock', [PairedPlay, PairedPlay]>;

    beforeAll(async () => {
      const manifest = localPath(LOCAL_FILES.replaySetR1Manifest);
      const songs = stableSongsFolder();
      const { replays } = JSON.parse(readFileSync(manifest, 'utf8')) as { replays: Entry[] };
      const fileOf = ({ osuPath }: Entry) => path.join(songs, ...osuPath.split('/'));
      const usable = replays.filter((entry) => existsSync(fileOf(entry)));
      const hasHardRock = ({ mods }: Entry): boolean => mods.includes('HR');
      const found = {
        clients: pairOf(
          usable,
          ({ client }) => client === 'stable',
          ({ client }) => client === 'lazer',
        ),
        hardRock: pairOf(usable, hasHardRock, (entry) => !hasHardRock(entry)),
      };
      launched = await launchApp();
      page = launched.page;
      render = watchRenderWindow(launched);
      await mkdir(framesDir, { recursive: true });
      const entries = [...found.clients, ...found.hardRock];
      const files = entries.map((entry): RealPlay => ({
        replayFile: path.join(path.dirname(manifest), ...entry.replayFile.split('/')),
        beatmapFile: fileOf(entry),
      }));
      const imported = await importRealPlays(launched, files);
      const paired = imported.map(({ replay, beatmap }, index): PairedPlay => {
        const { replayFile, beatmapFile } = files[index]!;
        const played = playReplay(
          parseOsr(readFileSync(replayFile)),
          readFileSync(beatmapFile, 'utf8'),
        );
        const start = Math.round(played.beatmap.hitObjects[20]!.time);
        return {
          replayId: replay.id,
          beatmap,
          facts: longPlayFacts(clockRate(replay.mods)),
          keep: [{ start, end: start + SPAN_MS }],
          skinId: index % 2 === 0 ? 'builtin:clean' : 'builtin:flat',
          rivals: [`Fake Rival ${index}`],
        };
      });
      pairs = {
        clients: [paired[0]!, paired[1]!],
        hardRock: [paired[2]!, paired[3]!],
      };
    }, TIMEOUT);

    afterAll(async () => {
      await launched?.close();
    });

    it.each(['clients', 'hardRock'] as const)(
      'shows and sounds each as its own video does: %s',
      async (name) => {
        const videos = path.join(launched.tempDir, 'out');
        await expectEachAsAlone(page, pairJobs(videos, name, ...pairs[name]), {
          folder: framesDir,
          frame: 45,
        });
        expect(render.errors).toEqual([]);
      },
      TIMEOUT,
    );

    it(
      'writes in the comparison the pp each play’s own video has at that moment',
      async () => {
        const file = path.join(launched.tempDir, 'both-sides.ordstyle');
        await writeFile(file, stylePackZip(BOTH_SIDES_ALONE));
        await answerImportDialog(launched.app, [file]);
        const token = (await invoke(page, 'stylePacks.pickFile', {}))!;
        const preview = await invoke(page, 'stylePacks.previewInstall', { token });
        if (!preview.ok) throw new Error(preview.errors.join('; '));
        const { sha256 } = preview;
        const pack = await invoke(page, 'stylePacks.install', { token, sha256, replace: false });

        const jobs = pairJobs(path.join(launched.tempDir, 'out'), 'versus', ...pairs.clients);
        const { playfields, elements } = arrangeTwoPlays('horizontal');
        const versus = elements.find(({ type }) => type === 'comparison')!;
        const alone = (job: ExportJob, half: 0 | 1): ExportJob =>
          arrangedJob(
            { ...job, look: { ...job.look, stylePacks: [pack] } },
            {
              playfields: [{ ...playfields[half]!, play: 1 }],
              elements: [
                {
                  ...versus,
                  type: 'pp',
                  styleId: BOTH_SIDES_ALONE.id,
                  options: { compare: 'pp' },
                  play: 1,
                },
              ],
            },
            BUILTIN_THEMES.arc,
          );
        const moments = [10, 35, 60, 85, 110];
        const together = arrangedJob(jobs.both, { playfields, elements }, BUILTIN_THEMES.arc);
        const both = await exportKept(page, together, moments);
        const one = await exportKept(page, alone(jobs.left, 0), moments);
        const two = await exportKept(page, alone(jobs.right, 1), moments);
        await writePicture(page, both, { folder: framesDir, frame: 60 });
        const same = moments.map((frame) => ({ frame, where: null, most: 0 }));
        expect(await pixelDifferences(page, both, one, PLATES.left, moments)).toEqual(same);
        expect(await pixelDifferences(page, both, two, PLATES.right, moments)).toEqual(same);
        // The plays have not the same pp, or the two would tell nothing.
        const crossed = await pixelDifferences(page, one, two, PLATES.left, moments);
        expect(crossed.filter(({ where }) => where !== null).length).toBeGreaterThan(3);
        expect(render.errors).toEqual([]);
      },
      TIMEOUT,
    );

    it(
      'moves the background with the cursor of the play on the lowest track',
      async () => {
        const jobs = pairJobs(path.join(launched.tempDir, 'out'), 'follow', ...pairs.hardRock);
        for (const { timeline } of [jobs.both, jobs.left, jobs.right]) {
          for (const clip of timeline.video.flatMap((track) => track.clips)) {
            if (clip.kind === 'background') clip.follow = 0.1;
          }
        }
        const swapped = structuredClone(jobs.both);
        swapped.output.fileNameTemplate = 'follow-swapped';
        const { video } = swapped.timeline;
        const lowest = video.findIndex(({ clips }) =>
          clips.some(({ kind }) => kind === 'playfield'),
        );
        const second = video.findIndex(({ clips }) =>
          clips.some((clip) => clip.kind === 'playfield' && playOf(clip) === 2),
        );
        video.splice(lowest, 0, ...video.splice(second, 1));
        const both = await exportKept(page, jobs.both);
        const left = await exportKept(page, jobs.left);
        const below = await exportKept(page, swapped);
        const right = await exportKept(page, jobs.right);
        await expectSameSide(page, both, left, 'left');
        await expectSameSide(page, below, right, 'right');
        expect((await compareSide(page, both, below, 'left')).different.length).toBeGreaterThan(60);
        expect(render.errors).toEqual([]);
      },
      TIMEOUT,
    );
  },
);
