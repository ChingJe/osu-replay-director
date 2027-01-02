import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportJob, IpcEventName } from '@ord/core';
import { playOf, playfieldClipsOf } from '@ord/core/edit';
import { mediaWorkers } from '../../../test-support/media-workers.ts';
import { createAppServices } from '../src/app-services.ts';
import type { AppServices, AppServicesOptions } from '../src/app-services.ts';
import { dataPaths } from '../src/data-dir.ts';
import { describeExportJob } from '../src/export/describe-job.ts';
import { OrdError } from '../src/errors.ts';
import { insideAny, overlapsAny } from '../src/installs/folder-overlap.ts';
import type { OsuFolders } from '../src/installs/osu-folders.ts';
import { createStorageService } from '../src/storage-usage.ts';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { EMPTY_ONLINE, SAMPLE_USER } from '../../../test-support/scene-data.ts';
import { withSecondPlay } from '../../../test-support/two-play-job.ts';
import { until } from '../../../test-support/timing.ts';
import { osrFile } from '../../../test-support/osr.ts';
import {
  discard,
  importBytes,
  makeTempRoot,
  makeZip,
  noKeychain,
  removeTempRoot,
  sampleOsuFile,
} from './helpers.ts';
import { comboManifest, writeStyleFiles } from './style-folder-helpers.ts';

let root: string;
let services: AppServices;
let events: Array<[IpcEventName, unknown]>;

/** Starts the services on fresh folders, with a built-in skin `builtin:clean`. */
async function start(more: Partial<AppServicesOptions> = {}): Promise<AppServices> {
  const builtinSkins = path.join(root, 'builtin');
  await mkdir(path.join(builtinSkins, 'clean'), { recursive: true });
  await writeFile(path.join(builtinSkins, 'clean', 'skin.ini'), '[General]\nName: Clean\n');
  return createAppServices({
    dataDir: path.join(root, 'library'),
    cacheDir: path.join(root, 'cache'),
    settingsDir: path.join(root, 'settings'),
    helperExecutable: null,
    builtinSkins,
    pathOverrides: false,
    appVersion: '0.0.0-test',
    ...mediaWorkers(),
    encryption: noKeychain,
    defaultVideoFolder: path.join(root, 'Videos', 'osu-replay-director'),
    fetch: async () => {
      throw new Error('No network in tests.');
    },
    emit: (event, payload) => events.push([event, payload]),
    log: { info: () => {}, note: () => {}, warn: () => {}, error: () => {} },
    ...more,
  });
}

/** Imports a beatmap set and a replay on it; resolves to a replay job of them. */
async function importPlay(): Promise<ExportJob> {
  const set = await importBytes(
    services.library,
    root,
    'set.osz',
    makeZip([{ name: 'Easy.osu', data: sampleOsuFile() }]),
  );
  const [info] = await services.library.listBeatmapSets();
  const md5 = info!.difficulties[0]!.md5;
  const replay = await importBytes(
    services.library,
    root,
    'play.osr',
    osrFile({
      beatmapMd5: md5,
      playerName: 'somebody',
      modsBits: 8 + 64,
      counts: { n300: 3, n100: 1, n50: 0, miss: 0 },
    }),
  );
  if (!set.ok || !replay.ok) throw new Error('import failed');
  const job = sampleExportJob();
  job.source = {
    kind: 'replay',
    replayId: replay.id,
    beatmap: { setId: set.id, md5 },
    utcOffset: null,
    skipIntro: true,
  };
  job.output.fileNameTemplate = '{player} {artist} {title} [{diff}] {mods} {acc}';
  return job;
}

beforeEach(async () => {
  root = await makeTempRoot();
  events = [];
  services = await start();
});

afterEach(async () => {
  await services.close();
  await removeTempRoot(root);
});

it('has the tutorials offered once, and only when that is asked for', async () => {
  const offered = async (on: AppServices) => (await on.settings.read()).machine;
  expect(await offered(services)).toBeNull();
  const dirs = {
    dataDir: path.join(root, 'new', 'library'),
    settingsDir: path.join(root, 'new', 'settings'),
    offerTutorials: true,
  };
  const first = await start(dirs);
  expect(await offered(first)).toEqual({ tutorials: { offer: true } });
  await first.settings.write('machine', {});
  await first.close();
  const second = await start(dirs);
  expect(await offered(second)).toEqual({});
  await second.close();
});

describe('describeExportJob', () => {
  it('names a replay job from its header and the beatmap', async () => {
    const job = await importPlay();
    const { title, fileNameValues } = await describeExportJob(services.library, job, 0);
    expect(title).toBe('somebody – Test Song [Easy]');
    expect(fileNameValues).toMatchObject({
      player: 'somebody',
      artist: 'Test Artist',
      title: 'Test Song',
      diff: 'Easy',
      mods: 'HDDT',
      acc: '83.33',
    });
    expect(fileNameValues.date).toMatch(/^\d{4}-\d\d-\d\d$/);
  });

  it('writes the date in the zone of the job, for a replay and for Auto', async () => {
    const job = await importPlay();
    const date = async (change: ExportJob, utcOffset: number | null, now = 0) => {
      const zoned = { ...change, source: { ...change.source, utcOffset } } as ExportJob;
      return (await describeExportJob(services.library, zoned, now)).fileNameValues.date;
    };
    // 26 hours apart: the two zones never write the same day, whatever the play's time.
    expect(await date(job, 840)).not.toBe(await date(job, -720));
    const auto = sampleExportJob();
    auto.source = { ...auto.source, beatmap: job.source.beatmap } as ExportJob['source'];
    const late = Date.UTC(2026, 9, 22, 23, 30);
    expect(await date(auto, 0, late)).toBe('2026-10-22');
    expect(await date(auto, 540, late)).toBe('2026-10-23');
  });

  it('wants the replays and the skins of both plays, and says whose is not there', async () => {
    const first = await importPlay();
    const md5 = first.source.beatmap.md5;
    const other = await importBytes(
      services.library,
      root,
      'other.osr',
      osrFile({ beatmapMd5: md5, playerName: 'somebody else', modsBits: 64, score: 5 }),
    );
    if (!other.ok) throw new Error('import failed');
    const extent = { start: 1000, end: 50_000 };
    const jobWith = (replayId: string, online = EMPTY_ONLINE) =>
      withSecondPlay(first, { replayId, playExtent: extent, online });
    const said = async (job: ExportJob): Promise<string> =>
      describeExportJob(services.library, job, 0).then(
        ({ title }) => title,
        (error: unknown) => (error as Error).message,
      );
    expect(await said(jobWith(other.id))).toBe('somebody – Test Song [Easy]');
    expect(await said(jobWith('stable:gone'))).toBe(
      'Second play: The replay is not in the library.',
    );
    const named = { ...EMPTY_ONLINE, player: SAMPLE_USER };
    expect(await said(jobWith('stable:gone', named))).toBe(
      `Second play (${SAMPLE_USER.username}): The replay is not in the library.`,
    );
    const lost = jobWith(other.id);
    lost.source = { ...lost.source, replayId: 'stable:gone' } as ExportJob['source'];
    expect(await said(lost)).toBe('First play: The replay is not in the library.');
    for (const [play, whose] of [
      [1, 'First'],
      [2, 'Second'],
    ] as const) {
      const job = jobWith(other.id);
      job.timeline = structuredClone(job.timeline);
      const clip = playfieldClipsOf(job.timeline).find((each) => playOf(each) === play)!;
      clip.look.skinId = 'stable:gone';
      expect(await said(job)).toBe(`${whose} play: The skin is not in the library.`);
    }
  });

  it('names Auto with its mods and the export’s date', async () => {
    const job = await importPlay();
    const auto = sampleExportJob();
    auto.source = { ...auto.source, beatmap: job.source.beatmap } as ExportJob['source'];
    const now = new Date(2026, 9, 22, 12).getTime();
    const { title, fileNameValues } = await describeExportJob(services.library, auto, now);
    expect(title).toBe('Auto – Test Song [Easy]');
    expect(fileNameValues).toMatchObject({
      mods: 'DT(1.2x)',
      acc: '100.00',
      pp: '',
      date: '2026-10-22',
    });
  });

  it('rejects a job whose beatmap, replay or skin is missing', async () => {
    const job = await importPlay();
    const missing = (change: (copy: ExportJob) => void) => {
      const copy = structuredClone(job);
      change(copy);
      return describeExportJob(services.library, copy, 0);
    };
    const notFound = (what: string) => ({
      code: 'NOT_FOUND',
      missing: what,
      message: `The ${what} is not in the library.`,
    });
    await expect(
      missing((copy) => (copy.source.beatmap.md5 = 'f'.repeat(32))),
    ).rejects.toMatchObject(notFound('beatmap'));
    await expect(
      missing((copy) => {
        if (copy.source.kind === 'replay') copy.source.replayId = 'imported:nothing';
      }),
    ).rejects.toMatchObject(notFound('replay'));
    await expect(
      missing((copy) =>
        playfieldClipsOf(copy.timeline).forEach((clip) => {
          clip.look.skinId = 'imported:none';
        }),
      ),
    ).rejects.toMatchObject(notFound('skin'));
  });

  it('rejects a job whose game sound or skin element has a skin that is missing, unless it is off', async () => {
    const job = await importPlay();
    const sound = (copy: ExportJob) =>
      copy.timeline.audio.flatMap((track) =>
        track.clips.filter((clip) => clip.kind === 'gameplayAudio'),
      )[0]!;
    const missing = { code: 'NOT_FOUND', missing: 'skin' };
    const gone = structuredClone(job);
    sound(gone).skinId = 'imported:none';
    await expect(describeExportJob(services.library, gone, 0)).rejects.toMatchObject(missing);
    // What is not mixed needs no samples.
    sound(gone).disabled = true;
    await expect(describeExportJob(services.library, gone, 0)).resolves.toBeDefined();

    const drawn = structuredClone(job);
    const element = drawn.timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'element' && clip.skinId !== undefined);
    (element as { skinId: string }).skinId = 'imported:none';
    await expect(describeExportJob(services.library, drawn, 0)).rejects.toMatchObject(missing);
  });
});

describe('createAppServices', () => {
  it('does not start with a library or cache folder of the environment inside an osu! folder', async () => {
    const osu = path.join(root, 'osu');
    await mkdir(path.join(osu, 'files'), { recursive: true });
    await writeFile(path.join(osu, 'client.realm'), 'x');
    const inside = path.join(osu, 'mine');
    await expect(start({ dataDir: inside, dataDirFixed: true })).rejects.toThrow(/ORD_DATA_DIR/);
    await expect(start({ cacheDir: inside, cacheDirFixed: true })).rejects.toThrow(/ORD_CACHE_DIR/);
    const linked = path.join(root, 'linked');
    await mkdir(linked);
    await symlink(path.join(osu, 'files'), path.join(linked, 'songs'), 'junction');
    await expect(start({ dataDir: linked, dataDirFixed: true })).rejects.toThrow(/ORD_DATA_DIR/);
    expect((await readdir(osu)).sort()).toEqual(['client.realm', 'files']);
    expect(await readdir(path.join(osu, 'files'))).toEqual([]);
  });

  describe('with the osu! folders of other services, which it does not find itself', () => {
    let theirs: string;

    beforeEach(async () => {
      await services.close();
      theirs = path.join(root, 'theirs');
      await mkdir(theirs);
      const osuFolders = {
        overlap: (folder: string) => overlapsAny([theirs], folder),
        knownSongsAt: async () => null,
        refuse: async (target: string) => {
          if (await insideAny([theirs], target)) throw new OrdError('WRITE_FAILED', 'Refused.');
        },
      } as unknown as OsuFolders;
      services = await start({ osuFolders });
    });

    afterEach(async () => expect(await services.local.osuFolders.contain(theirs)).toBe(false));

    it('queues no video into them', async () => {
      const job = await importPlay();
      job.output.folder = theirs;
      await expect(services.exports.enqueue(job)).rejects.toThrow(/inside an osu! folder/);
      job.output.folder = path.join(root, 'elsewhere');
      await expect(services.exports.enqueue(job)).resolves.toMatchObject({ state: 'queued' });
    });

    it('writes no version back into a style folder there', async () => {
      const folder = path.join(theirs, 'mine');
      await writeStyleFiles(folder, comboManifest(1));
      const outcome = await services.styleFolders.open(folder, 'combo');
      if (outcome.status !== 'linked') throw new Error(outcome.status);
      const own = '{ "edited": true }';
      await writeFile(path.join(folder, 'style.json'), own);
      await expect(
        services.styleFolders.useVersion(outcome.state.link, 1, true),
      ).rejects.toMatchObject({ code: 'WRITE_FAILED', message: 'Refused.' });
      expect(await readFile(path.join(folder, 'style.json'), 'utf8')).toBe(own);
    });

    it('takes no library folder there', async () => {
      const problem = async (folder: string) =>
        (await services.libraryLocation.checkMove(path.join(folder, 'library'))).problem;
      expect(await problem(theirs)).toBe('overlapsOsu');
      expect(await problem(path.join(root, 'elsewhere'))).toBeNull();
    });
  });

  it('runs a queued export to its file and tells the page and the render window', async () => {
    const job = await importPlay();
    const item = await services.exports.enqueue(job);
    expect(item.title).toBe('somebody – Test Song [Easy]');
    const exportEvents = events.filter(([event]) => event.startsWith('export'));
    expect(exportEvents.map(([event]) => event)).toEqual(['export.changed', 'exportWorker.wake']);

    const work = await services.exports.next();
    expect(work?.fileName).toBe('somebody Test Artist Test Song [Easy] HDDT 83.33.mp4');
    services.exports.progress(item.id, {
      phase: 'video',
      frame: 1,
      frames: 2,
      renderFps: null,
      etaSeconds: null,
    });
    expect(events.at(-1)![0]).toBe('export.progress');
    await services.exports.writeFile(item.id, 0, new Uint8Array(16));
    await services.exports.finish(item.id);
    expect(await readdir(path.join(root, 'Videos', 'osu-replay-director'))).toEqual([
      work!.fileName,
    ]);
  });

  it('keeps the library where it is until the exports are done, and takes no job while it moves', async () => {
    const job = await importPlay();
    const elsewhere = path.join(root, 'elsewhere');
    const refused = () =>
      expect(services.libraryLocation.move(elsewhere)).rejects.toMatchObject({
        code: 'EXPORT_RUNNING',
      });
    await services.exports.setPaused(true);
    const queueing = services.exports.enqueue(job);
    await refused();
    const { id } = await queueing;
    await refused();
    await services.exports.setPaused(false);
    await services.exports.next();
    expect(services.exports.state().items[0]!.state).toBe('running');
    await refused();
    await services.exports.cancel(id);
    await services.exports.fail(id, 'cancelled');

    const move = services.libraryLocation.move(elsewhere);
    await expect(services.exports.enqueue(job)).rejects.toMatchObject({ code: 'LIBRARY_MOVING' });
    expect(await move).toMatchObject({ path: elsewhere });
    await expect(services.exports.enqueue(job)).resolves.toMatchObject({ state: 'queued' });
  });

  it('opens the chosen library once it is there, with the jobs made for it still waiting', async () => {
    const drive = path.join(root, 'drive');
    const chosen = path.join(drive, 'My library');
    await services.close();
    await mkdir(chosen, { recursive: true });
    const settings = JSON.stringify({ version: 1, libraryDir: chosen });
    await writeFile(path.join(root, 'settings', 'app-settings.json'), settings);
    services = await start();
    const job = await importPlay();
    await services.exports.enqueue(job);
    await services.close();
    await rename(drive, `${drive} away`);
    services = await start();
    expect(services.libraryLocation.path).toBe(path.join(root, 'library'));
    await services.exports.setPaused(false);
    const other = await importPlay();
    const queueing = services.exports.enqueue(other);
    const refused = () =>
      expect(services.libraryLocation.openChosen()).rejects.toMatchObject({
        code: 'EXPORT_RUNNING',
      });
    await refused();
    const { id } = await queueing;
    await services.exports.move(id, 0);
    const running = await services.exports.next();
    expect(running?.id).toBe(id);
    await refused();
    await services.exports.setPaused(true);
    await services.exports.cancel(id);
    await services.exports.fail(id, 'cancelled');

    await rename(`${drive} away`, drive);
    await services.exports.setPaused(false);
    const opening = services.libraryLocation.openChosen();
    // Asked at once: with a wait for the disk in between, the library may be open already.
    expect(await services.exports.next()).toBeNull();
    events.length = 0;
    expect(await opening).toMatchObject({ path: chosen });
    expect(events.map(([event]) => event)).toContain('exportWorker.wake');
    expect((await services.exports.next())?.job).toEqual(job);
  });

  it('keeps the queue in the settings folder across starts', async () => {
    const job = await importPlay();
    await services.exports.enqueue(job);
    await services.close();
    services = await start();
    expect(services.exports.state()).toMatchObject({ paused: true, items: [{ state: 'queued' }] });
  });

  it('removes no file of the library that only an export kept for a newer version names', async () => {
    services = await start();
    const { assets } = dataPaths(path.join(root, 'library'));
    const names = ['kept', 'unused'].map((text) => createHash('sha256').update(text).digest('hex'));
    await mkdir(assets, { recursive: true });
    for (const name of names) {
      await writeFile(path.join(assets, `${name}.png`), 'x');
      await utimes(path.join(assets, `${name}.png`), 0, 0);
    }
    const kept = path.join(root, 'settings', 'export-queue.json.newer');
    await writeFile(kept, JSON.stringify({ look: { assets: [{ sha256: names[0] }] } }));
    expect((await services.assets.removeUnused([], discard)).removed).toBe(1);
    const left = (await readdir(assets)).filter((name) => name.endsWith('.png'));
    expect(left).toEqual([`${names[0]}.png`]);
  });

  it.each(['a project', 'the settings', 'an export'])(
    'keeps a file %s comes to name while unused files go',
    async (user) => {
      const job = await importPlay();
      const { assets } = dataPaths(path.join(root, 'library'));
      const names = ['1', '2', '3'].map((text) => createHash('sha256').update(text).digest('hex'));
      await mkdir(assets, { recursive: true });
      for (const name of names) {
        await writeFile(path.join(assets, `${name}.png`), 'x');
        await utimes(path.join(assets, `${name}.png`), 0, 0);
      }
      const use = async (sha256: string): Promise<void> => {
        if (user === 'a project') {
          const meta = {
            name: 'T',
            plays: [{ kind: 'replay' as const, hash: 'a'.repeat(32) }],
            title: 'T',
            subtitle: 'S',
            beatmapMd5: null,
            durationMs: 1000,
            mediaCount: 0,
            createdAt: 1,
          };
          await services.projects.save('a'.repeat(12), meta, { picture: sha256 }, true);
        } else if (user === 'the settings') {
          await services.settings.write('portable', { picture: sha256 });
        } else {
          job.look.assets = [{ sha256, type: 'png', name: 'a.png' }];
          await services.exports.enqueue(job);
        }
      };
      let named: string | null = null;
      const { removed } = await services.assets.removeUnused([], async (file) => {
        await rm(file);
        if (named !== null) return;
        const left = (await readdir(assets)).filter((name) => name.endsWith('.png'));
        named = left.at(-1)!.slice(0, 64);
        await use(named);
      });
      expect(removed).toBe(2);
      const left = (await readdir(assets)).filter((name) => name.endsWith('.png'));
      expect(left).toEqual([`${named}.png`]);
    },
  );

  it('measures what the library stores', async () => {
    await importPlay();
    const storage = createStorageService({
      paths: dataPaths(path.join(root, 'library')),
      apiCache: { size: async () => 7, clear: async () => {} },
      exports: services.exports,
    });
    const usage = await storage.usage();
    expect(usage.songs).toBeGreaterThan(0);
    expect(usage.replays).toBeGreaterThan(0);
    expect(usage).toMatchObject({ skins: 0, apiCache: 7, exportTemp: 0 });
    const temp = path.join(root, 'cache', 'export-temp');
    await mkdir(temp, { recursive: true });
    await writeFile(path.join(temp, 'left.f32'), new Uint8Array(5));
    expect((await storage.usage()).exportTemp).toBe(5);
    expect((await storage.clear('exportTemp')).exportTemp).toBe(0);
  });

  it('keeps leaderboards for the time the saved setting gives, and an hour without one', async () => {
    const hour = 3600_000;
    // Entries stored two hours ago, written as the cache writes them.
    const folder = path.join(root, 'cache', 'osu-api');
    await mkdir(folder, { recursive: true });
    for (const kind of ['leaderboard', 'beatmap']) {
      const key = `${kind}:k`;
      const entry = { version: 1, key, storedAt: Date.now() - 2 * hour, value: { scores: [] } };
      await writeFile(
        path.join(folder, createHash('sha256').update(key).digest('hex')),
        JSON.stringify(entry),
      );
    }
    // Settings saved before the choice existed: an hour.
    expect(await services.apiCache.get('leaderboard', 'k')).toBeNull();
    await services.settings.write('machine', { apiRefreshMs: 6 * hour });
    expect(await services.apiCache.get('leaderboard', 'k')).not.toBeNull();
    // Not one of the choices: an hour again.
    await services.settings.write('machine', { apiRefreshMs: 5 });
    expect(await services.apiCache.get('leaderboard', 'k')).toBeNull();
    await services.settings.write('machine', { apiRefreshMs: 15 * 60_000 });
    expect(await services.apiCache.get('leaderboard', 'k')).toBeNull();
    // A beatmap keeps its own time.
    expect(await services.apiCache.get('beatmap', 'k')).not.toBeNull();
  });

  it('measures and clears the one API cache', async () => {
    const size = vi.spyOn(services.apiCache, 'size').mockResolvedValue(7);
    const clear = vi.spyOn(services.apiCache, 'clear').mockResolvedValue();
    expect((await services.storage.usage()).apiCache).toBe(7);
    await services.storage.clear('apiCache');
    expect(clear).toHaveBeenCalledOnce();
    expect(size).toHaveBeenCalledTimes(2);
  });

  it("computes the library's pp in the background unless the start leaves them out", async () => {
    const update = vi.spyOn(services.performance, 'update').mockImplementation(() => {});
    // The rest of the background work is not this test's.
    vi.spyOn(services.local, 'start').mockResolvedValue();
    vi.spyOn(services.libraryLocation, 'removeLeftover').mockResolvedValue();
    services.start({ libraryPerformance: false });
    services.emit('library.changed', { kinds: ['songs', 'replays'] });
    expect(update).not.toHaveBeenCalled();
    // The page still hears of the change.
    expect(events.at(-1)).toEqual(['library.changed', { kinds: ['songs', 'replays'] }]);

    services.start();
    expect(update).toHaveBeenCalledOnce();
    services.emit('library.changed', { kinds: ['replays'] });
    expect(update).toHaveBeenCalledTimes(2);
  });

  it("tidies the settings folder's leftovers when it starts, and only the application's own", async () => {
    vi.spyOn(services.local, 'start').mockResolvedValue();
    vi.spyOn(services.libraryLocation, 'removeLeftover').mockResolvedValue();
    const folder = path.join(root, 'settings');
    await mkdir(folder, { recursive: true });
    const uuid = '0123abcd-0123-4abc-8def-0123456789ab';
    const leftover = path.join(folder, `export-queue.json.${uuid}.tmp`);
    const foreign = path.join(folder, `unrelated.json.${uuid}.tmp`);
    const old = new Date(Date.now() - 24 * 60 * 60 * 1000);
    for (const file of [leftover, foreign]) {
      await writeFile(file, '');
      await utimes(file, old, old);
    }
    for (let n = 1; n <= 5; n++) {
      const time = new Date(Date.now() - (6 - n) * 24 * 60 * 60 * 1000);
      // The queue's first: once the settings' are tidied, the queue's have had their turn.
      for (const file of ['export-queue.json', 'machine-settings.json']) {
        const copy = path.join(folder, `${file}.damaged${n === 1 ? '' : `-${n}`}`);
        await writeFile(copy, '');
        await utimes(copy, time, time);
      }
    }

    services.start({ libraryPerformance: false });

    await until(async () => !(await readdir(folder)).includes(path.basename(leftover)), {
      what: 'the leftover temporary file to be removed',
    });
    await until(
      async () =>
        (await readdir(folder)).filter((name) => name.startsWith('machine-settings.json.damaged'))
          .length === 3,
      { what: 'the older set-aside copies to be removed' },
    );
    expect((await readdir(folder)).sort()).toEqual(
      [
        'export-queue.json.damaged',
        ...[2, 3, 4, 5].map((n) => `export-queue.json.damaged-${n}`),
        'machine-settings.json.damaged-3',
        'machine-settings.json.damaged-4',
        'machine-settings.json.damaged-5',
        path.basename(foreign),
      ].sort(),
    );
  });
});
