import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { describeWithHelper, helperExecutable } from '../../../test-support/helper.ts';
import { osrFile } from '../../../test-support/osr.ts';
import { DirectoryListings } from '../src/directory-listings.ts';
import { HelperClient } from '../src/helper/client.ts';
import { dataPaths, openLibrary, resolveOrdUrl } from '../src/index.ts';
import type { LibraryService } from '../src/index.ts';
import { withPerformance } from '../src/performance/library-hook.ts';
import { PerformanceService } from '../src/performance/service.ts';
import type { PerformanceHelper } from '../src/performance/service.ts';
import { importBytes, makeTempRoot, makeZip, removeTempRoot, sampleOsuFile } from './helpers.ts';

let root: string;
let closers: (() => Promise<void>)[];

beforeEach(async () => {
  root = await makeTempRoot();
  closers = [];
});

afterEach(async () => {
  for (const close of closers) await close();
  await removeTempRoot(root);
});

/** A library holding one imported set (one difficulty) and a stable replay of it. */
async function openWith(
  helper: PerformanceHelper,
): Promise<{ library: LibraryService; performance: PerformanceService; md5: string }> {
  const paths = dataPaths(path.join(root, 'data'));
  const listings = new DirectoryListings();
  const performance = new PerformanceService({
    helper,
    cacheFile: path.join(root, 'cache', 'performance.json'),
    resolveFile: async (url) => {
      const roots = {
        ...paths,
        assets: path.join(root, 'assets'),
        pictures: path.join(root, 'pictures'),
        builtinSkins: path.join(root, 'none'),
        app: null,
        local: null,
      };
      const resolution = await resolveOrdUrl(url, roots, listings);
      return resolution.ok ? resolution.filePath : null;
    },
  });
  closers.push(() => performance.close());
  const library = withPerformance(
    await openLibrary({
      paths,
      builtinSkins: path.join(root, 'none'),
      logger: { warn: () => {}, error: () => {} },
    }),
    performance,
  );
  await mkdir(path.join(root, 'sources'));
  const osu = sampleOsuFile();
  const md5 = createHash('md5').update(osu).digest('hex');
  const zip = makeZip([{ name: 'easy.osu', data: osu }]);
  expect((await importBytes(library, path.join(root, 'sources'), 'set.osz', zip)).ok).toBe(true);
  const replay = osrFile({
    beatmapMd5: md5,
    counts: { n300: 4 },
    score: 2_000,
    maxCombo: 5,
  });
  expect((await importBytes(library, path.join(root, 'sources'), 'play.osr', replay)).ok).toBe(
    true,
  );
  return { library, performance, md5 };
}

it('adds the computed values to the lists of the library', async () => {
  const calls: unknown[] = [];
  const helper: PerformanceHelper = {
    ppInfo: async () => ({ calculatorVersion: '1' }),
    ppStars: async (params) => {
      calls.push(params);
      return { calculatorVersion: '1', results: [{ ok: true, starRating: 2.5, maxCombo: 5 }] };
    },
    ppScores: async (params) => {
      calls.push(params);
      return { calculatorVersion: '1', results: [{ ok: true, starRating: 2.75, pp: 12 }] };
    },
    ppDifficulty: async () => {
      throw new Error('not used');
    },
    ppPlay: async () => {
      throw new Error('not used');
    },
  };
  const { library, performance } = await openWith(helper);
  expect((await library.listBeatmapSets())[0]!.difficulties[0]!.starRating).toBeNull();
  expect(await library.listReplays()).toMatchObject([{ starRating: null, pp: null }]);
  performance.update();
  await performance.idle();
  // The helper reads the imported files where the library keeps them.
  const folder = (await library.listBeatmapSets())[0]!.id.replace(/^imported:/, '');
  expect(calls[0]).toEqual({
    beatmaps: [{ path: path.join(root, 'data', 'songs', folder, 'easy.osu'), mods: [] }],
  });
  expect((await library.listBeatmapSets())[0]!.difficulties[0]!.starRating).toBe(2.5);
  expect(await library.listReplays()).toMatchObject([{ starRating: 2.75, pp: 12 }]);
});

describeWithHelper('the library with the real helper', () => {
  it('computes the star ratings and pp of imported items', async () => {
    const helper = new HelperClient({
      executable: helperExecutable(),
      cacheDir: path.join(root, 'cache'),
    });
    closers.push(() => helper.close());
    const { library, performance, md5 } = await openWith(helper);
    performance.update();
    await performance.idle();
    const [set] = await library.listBeatmapSets();
    const starRating = set!.difficulties[0]!.starRating!;
    expect(starRating).toBeGreaterThan(0);
    const [replay] = await library.listReplays();
    expect(replay!.pp).toBeGreaterThan(0);
    // The replay has Classic (a stable replay) and no other mods: the same star rating.
    expect(replay!.starRating).toBe(starRating);
    const difficulty = await performance.difficulty({ beatmap: { setId: set!.id, md5 }, mods: [] });
    expect(difficulty.starRating).toBe(starRating);
  });
});
