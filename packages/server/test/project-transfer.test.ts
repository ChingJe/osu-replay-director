/**
 * Taking projects to another computer: `.ordproject` files written by one set of services and
 * imported by another (two libraries, each with its own folders), and the files the importer
 * refuses.
 */
import { readFileSync } from 'node:fs';
import { chmod, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectExportPlan, ProjectMeta, ProjectPack, ProjectPlay } from '@ord/core';
import { PROJECT_ARCHIVE_LIMITS, newProjectId, projectArchiveProblem } from '@ord/core';
import { mediaWorkers } from '../../../test-support/media-workers.ts';
import { createAppServices } from '../src/app-services.ts';
import { OrdError } from '../src/errors.ts';
import { readProjectArchive } from '../src/projects/archive.ts';
import { ProjectStore } from '../src/projects/store.ts';
import type { AppServices } from '../src/app-services.ts';
import { osrFile } from '../../../test-support/osr.ts';
import { TINY_PNG, TINY_PNG_SHA256 } from '../../../test-support/layout-presets.ts';
import { sha256Hex } from '../../../test-support/hashes.ts';
import {
  projectArchiveBytes,
  sampleProjectArchive,
} from '../../../test-support/project-archives.ts';
import {
  importBytes,
  makeTempRoot,
  makeZip,
  noKeychain,
  removeTempRoot,
  sampleOsuFile,
} from './helpers.ts';

const injected = vi.hoisted(() => ({
  /** While true, closing a beatmap set archive writes its last bytes and fails with a full drive. */
  failClose: false,
  /** The files `rm` was asked to remove, to see what a failed write cleans up. */
  removed: [] as string[],
  /** While true, removing a beatmap set archive is refused, as a locked or read-only file is. */
  failRm: false,
}));

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  return {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>) => {
      const handle = await actual.open(...args);
      if (!String(args[0]).endsWith('.osz')) return handle;
      return new Proxy(handle, {
        get(target, key) {
          if (key === 'close' && injected.failClose) {
            return async () => {
              await target.close();
              throw Object.assign(new Error('ENOSPC: injected'), { code: 'ENOSPC' });
            };
          }
          const value = Reflect.get(target, key) as unknown;
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    },
    rm: async (...args: Parameters<typeof actual.rm>) => {
      injected.removed.push(String(args[0]));
      if (injected.failRm && String(args[0]).endsWith('.osz')) {
        throw Object.assign(new Error('EPERM: injected'), { code: 'EPERM' });
      }
      return actual.rm(...args);
    },
  };
});

let root: string;
const services: AppServices[] = [];
/** What the services warned of. */
const warnings: string[] = [];

/** Starts services on the folders `name` under the test's root. */
async function start(name: string): Promise<AppServices> {
  const base = path.join(root, name);
  const builtinSkins = path.join(base, 'builtin');
  await mkdir(path.join(builtinSkins, 'clean'), { recursive: true });
  await writeFile(path.join(builtinSkins, 'clean', 'skin.ini'), '[General]\nName: Clean\n');
  const started = await createAppServices({
    dataDir: path.join(base, 'library'),
    cacheDir: path.join(base, 'cache'),
    settingsDir: path.join(base, 'settings'),
    helperExecutable: null,
    builtinSkins,
    pathOverrides: false,
    appVersion: '0.0.0-test',
    ...mediaWorkers(),
    encryption: noKeychain,
    defaultVideoFolder: path.join(base, 'Videos'),
    fetch: async () => {
      throw new Error('No network in tests.');
    },
    emit: () => {},
    log: {
      info: () => {},
      note: () => {},
      warn: (message) => warnings.push(message),
      error: () => {},
    },
  });
  services.push(started);
  return started;
}

beforeEach(async () => {
  injected.failClose = false;
  injected.removed.length = 0;
  warnings.length = 0;
  root = await makeTempRoot();
});

afterEach(async () => {
  for (const started of services.splice(0)) await started.close();
  await removeTempRoot(root);
});

/** What a computer has: a beatmap set and a replay of its difficulty, imported. */
async function withPlay(computer: AppServices, folder: string) {
  const dir = path.join(root, folder);
  await mkdir(dir, { recursive: true });
  const set = await importBytes(
    computer.library,
    dir,
    'set.osz',
    makeZip([{ name: 'Easy.osu', data: sampleOsuFile() }]),
  );
  const [info] = await computer.library.listBeatmapSets();
  const md5 = info!.difficulties[0]!.md5;
  const bytes = osrFile({
    beatmapMd5: md5,
    playerName: 'somebody',
    counts: { n300: 3, n100: 1, n50: 0, miss: 0 },
  });
  const replay = await importBytes(computer.library, dir, 'play.osr', bytes);
  if (!set.ok || !replay.ok) throw new Error('import failed');
  return { md5, replayId: replay.id, setId: set.id, replayBytes: bytes };
}

/** What a test says of a project; the play (`plays`) is the key's (see `create`). */
type Described = Omit<ProjectMeta, 'plays'>;

const META = (md5: string | null, title = 'Artist - Song [Easy]', name = title): Described => ({
  name,
  title,
  subtitle: 'Replay by somebody',
  beatmapMd5: md5,
  durationMs: 60_000,
  mediaCount: 0,
  createdAt: 1_700_000_000_000,
});

/** The play a test key (`replay:<hash>`, `auto:<md5>`) names. */
const playOfKey = (key: string): ProjectPlay =>
  key.startsWith('auto:')
    ? { kind: 'auto', md5: key.slice('auto:'.length) }
    : { kind: 'replay', hash: key.slice('replay:'.length) };

/** Makes a project for the play `key` names, as a new version; its id. */
async function create(
  computer: AppServices,
  key: string,
  meta: Described,
  project: unknown,
): Promise<string> {
  const id = newProjectId();
  await computer.projects.save(id, { ...meta, plays: [playOfKey(key)] }, project, true);
  return id;
}

/** The ids of the versions of the play `key` names, the most recently saved first. */
async function versionsOf(computer: AppServices, key: string): Promise<string[]> {
  const wanted = playOfKey(key);
  return (await computer.projects.list())
    .filter((entry) =>
      entry.meta?.plays.some((play) => JSON.stringify(play) === JSON.stringify(wanted)),
    )
    .map((entry) => entry.id);
}

const hashOf = (replayId: string): string => replayId.slice(replayId.indexOf(':') + 1);

/** An asset file added to the computer's asset folder. */
async function addPicture(computer: AppServices, folder: string): Promise<void> {
  const file = path.join(root, folder, 'logo.png');
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, TINY_PNG);
  await computer.assets.addFile(file, ['png']);
}

async function exportProject(
  computer: AppServices,
  key: string,
  includeBeatmapSet: boolean,
  fileName = 'out.ordproject',
  choose?: (plan: ProjectExportPlan) => ProjectPack,
) {
  const [id] = await versionsOf(computer, key);
  const file = path.join(root, 'files', fileName);
  await mkdir(path.dirname(file), { recursive: true });
  const plan = await computer.projects.exportPlan(id!);
  // By default, as the dialog starts: the files that can be packed and the replay, the beatmap set as asked.
  const pack = choose?.(plan) ?? {
    assets: plan.assets
      .filter((asset) => asset.bytes <= PROJECT_ARCHIVE_LIMITS.assetBytes)
      .map((asset) => asset.sha256),
    replay: true,
    beatmapSet: includeBeatmapSet,
    website: true,
  };
  const result = await computer.projects.exportFile(id!, pack, file);
  return { file, result, plan };
}

const PROJECT = { layout: { elements: [{ picture: TINY_PNG_SHA256 }] }, edited: true };

it('refuses to put a project with two replays in a file', async () => {
  const computer = await start('a');
  const id = newProjectId();
  const plays = ['a', 'b'].map((letter) => playOfKey(`replay:${letter.repeat(32)}`));
  const others = [{ play: 2, replay: plays[1], playExtent: { start: 0, end: 1000 } }];
  await computer.projects.save(
    id,
    { ...META(null), plays, players: ['Fake First', 'Fake Second'] },
    { timeline: { clockRate: 1, others } },
    true,
  );
  await expect(computer.projects.exportPlan(id)).rejects.toMatchObject({
    code: 'BAD_REQUEST',
    message: 'A project with two replays cannot be exported as a project file.',
  });
});

describe('a project taken to another computer', () => {
  it('arrives with its asset files, its replay and, when included, its beatmap set', async () => {
    const a = await start('a');
    const play = await withPlay(a, 'play-a');
    await addPicture(a, 'play-a');
    const key = `replay:${hashOf(play.replayId)}`;
    await create(a, key, META(play.md5), PROJECT);
    const { file, result } = await exportProject(a, key, true);
    expect(result).toMatchObject({
      fileName: 'out.ordproject',
      assets: { packed: 1, named: 0 },
      replay: true,
      beatmapSet: true,
      notices: [],
    });

    const b = await start('b');
    const preview = await b.projects.previewImport(file);
    expect(preview).toMatchObject({
      versions: 0,
      assets: { total: 1, packed: 1, named: 0 },
      replay: 'included',
      beatmap: 'included',
      meta: { ...META(play.md5), plays: [playOfKey(key)] },
    });
    // Nothing is written by a preview.
    expect(await b.projects.list()).toEqual([]);
    expect(await b.library.listReplays()).toEqual([]);

    const imported = await b.projects.import(file, preview.sha256);
    expect(imported).toMatchObject({
      name: 'Artist - Song [Easy]',
      beatmap: 'in-library',
      assets: { added: 1, missing: 0 },
      notices: [],
    });
    expect([...imported.changed].sort()).toEqual(['replays', 'songs']);
    expect(await b.projects.get(imported.id)).toMatchObject({
      status: 'ok',
      project: PROJECT,
      meta: { plays: [playOfKey(key)] },
    });
    expect((await b.assets.list()).map((asset) => asset.sha256)).toEqual([TINY_PNG_SHA256]);
    const [replay] = await b.library.listReplays();
    expect(replay!.id.endsWith(hashOf(play.replayId))).toBe(true);
    const [set] = await b.library.listBeatmapSets();
    expect(set!.difficulties[0]!.md5).toBe(play.md5);
  });

  it('arrives with how each of its clips shows the country', async () => {
    const project = {
      clips: [{ options: { countryAs: 'code' } }, { options: { countryAs: 'flag' } }],
    };
    const a = await start('a');
    const play = await withPlay(a, 'play-a');
    const key = `replay:${hashOf(play.replayId)}`;
    await create(a, key, META(play.md5), project);
    const { file } = await exportProject(a, key, true);
    const b = await start('b');
    const preview = await b.projects.previewImport(file);
    const imported = await b.projects.import(file, preview.sha256);
    expect(await b.projects.get(imported.id)).toMatchObject({ status: 'ok', project });
  });

  it('leaves the website data it keeps behind when that is not ticked, silently', async () => {
    const a = await start('a');
    const play = await withPlay(a, 'play-a');
    const key = `replay:${hashOf(play.replayId)}`;
    const website = { boards: [], avatars: [], pictures: [] };
    await create(a, key, META(play.md5), { ...PROJECT, website });
    const { file, result } = await exportProject(a, key, false, 'out.ordproject', () => ({
      assets: [],
      replay: true,
      beatmapSet: false,
      website: false,
    }));
    expect(result.notices).toEqual([]);

    const b = await start('b');
    const imported = await b.projects.import(file, (await b.projects.previewImport(file)).sha256);
    expect(imported.notices).toEqual([]);
    const stored = await b.projects.get(imported.id);
    expect(stored.status === 'ok' && stored.project).toEqual(PROJECT);
    // The project exported from keeps its own.
    expect(await a.projects.get((await a.projects.list())[0]!.id)).toMatchObject({
      project: { website },
    });
  });

  it('arrives without the beatmap set unless it was included; the beatmap is looked for by MD5', async () => {
    const a = await start('a');
    const play = await withPlay(a, 'play-a');
    const key = `replay:${hashOf(play.replayId)}`;
    await create(a, key, META(play.md5), PROJECT);
    const { file, result } = await exportProject(a, key, false);
    expect(result.beatmapSet).toBe(false);

    const without = await start('without');
    const preview = await without.projects.previewImport(file);
    expect(preview).toMatchObject({ replay: 'included', beatmap: 'missing' });
    const imported = await without.projects.import(file, preview.sha256);
    expect(imported.beatmap).toBe('missing');
    expect(imported.changed).toEqual(['replays']);
    expect(await without.library.listBeatmapSets()).toEqual([]);
    expect(await without.projects.get(imported.id)).toMatchObject({ status: 'ok' });

    // A computer that has the beatmap already (in its library, or in an osu! folder) finds it.
    const has = await start('has');
    await withPlay(has, 'play-has');
    const again = await has.projects.previewImport(file);
    expect(again).toMatchObject({ beatmap: 'in-library', replay: 'included' });
  });

  it('is not given a beatmap set the computer has already: the one it has stays', async () => {
    const a = await start('a');
    const play = await withPlay(a, 'play-a');
    const key = `replay:${hashOf(play.replayId)}`;
    await create(a, key, META(play.md5), PROJECT);
    const { file } = await exportProject(a, key, true);
    const b = await start('b');
    await withPlay(b, 'play-b');
    const preview = await b.projects.previewImport(file);
    expect(preview.beatmap).toBe('in-library');
    const imported = await b.projects.import(file, preview.sha256);
    // The replay was there too: nothing of the library changed.
    expect(imported.changed).toEqual([]);
    expect(await b.library.listBeatmapSets()).toHaveLength(1);
  });

  async function projectWithSet(title: string, version: string) {
    const name = `${title} ${version}`;
    const from = await start(name);
    const file = `${name}.osz`;
    const osu = sampleOsuFile({ title, version });
    await importBytes(from.library, root, file, makeZip([{ name: 'a.osu', data: osu }]));
    const [set] = await from.library.listBeatmapSets();
    const { md5 } = set!.difficulties[0]!;
    await create(from, `auto:${md5}`, META(md5, name), PROJECT);
    return { md5, ...(await exportProject(from, `auto:${md5}`, true, `${name}.ordproject`)) };
  }

  async function importProject(computer: AppServices, file: string) {
    return computer.projects.import(file, (await computer.projects.previewImport(file)).sha256);
  }

  async function setsOf(computer: AppServices): Promise<Record<string, string>> {
    const sets = await computer.library.listBeatmapSets();
    return Object.fromEntries(sets.map(({ id, difficulties }) => [id, difficulties[0]!.md5]));
  }

  it('brings its beatmap set beside those that came with other projects', async () => {
    const one = await projectWithSet('First', 'Easy');
    const two = await projectWithSet('Second', 'Easy');
    const b = await start('b');
    const old = makeZip([{ name: 'a.osu', data: sampleOsuFile({ title: 'Old' }) }]);
    await importBytes(b.library, root, 'beatmapset.osz', old);
    const before = await setsOf(b);
    for (const { file } of [one, two, one]) {
      expect(await importProject(b, file)).toMatchObject({ beatmap: 'in-library', notices: [] });
    }
    expect(await setsOf(b)).toEqual({
      ...before,
      'imported:Test Artist - First': one.md5,
      'imported:Test Artist - Second': two.md5,
    });
    expect(await b.projects.list()).toHaveLength(3);
    for (const { file } of [one, two]) {
      expect(await b.projects.previewImport(file)).toMatchObject({ beatmap: 'in-library' });
    }
  });

  it('never replaces another version of its beatmap set, whatever case its name is in', async () => {
    const theirs = await projectWithSet('Song', 'Theirs');
    const more = await projectWithSet('Song', 'More');
    const b = await start('b');
    const mine = makeZip([
      { name: 'a.osu', data: sampleOsuFile({ title: 'Song', version: 'Mine' }) },
    ]);
    await importBytes(b.library, root, 'test artist - song.osz', mine);
    const before = await setsOf(b);
    const added = await importProject(b, theirs.file);
    expect(added).toMatchObject({ beatmap: 'in-library', changed: ['songs'], notices: [] });
    expect((await importProject(b, theirs.file)).changed).toEqual([]);
    await importProject(b, more.file);
    const sets = await setsOf(b);
    expect(sets).toMatchObject(before);
    expect(Object.values(sets).sort()).toEqual(
      [...Object.values(before), theirs.md5, more.md5].sort(),
    );
    for (const id of Object.keys(sets).filter((name) => !(name in before))) {
      expect(id).toMatch(/^imported:Test Artist - Song \([0-9a-f]{8}\)$/);
    }
  });

  it('is made for Auto without a replay, named by the difficulty’s MD5', async () => {
    const a = await start('a');
    const play = await withPlay(a, 'play-a');
    const key = `auto:${play.md5}`;
    await create(a, key, { ...META(play.md5, 'Auto'), subtitle: 'Auto' }, PROJECT);
    const { file, result } = await exportProject(a, key, false);
    expect(result.replay).toBe(false);
    const b = await start('b');
    const preview = await b.projects.previewImport(file);
    expect(preview).toMatchObject({
      meta: { plays: [{ kind: 'auto', md5: play.md5 }] },
      replay: 'none',
      beatmap: 'missing',
    });
    const imported = await b.projects.import(file, preview.sha256);
    expect(await b.projects.get(imported.id)).toMatchObject({ status: 'ok' });
  });

  it('adds every import as a new version of its play, under the next free name', async () => {
    const a = await start('a');
    const play = await withPlay(a, 'play-a');
    const key = `auto:${play.md5}`;
    await create(a, key, META(play.md5, 'Song'), { from: 'a' });
    const { file } = await exportProject(a, key, false);

    const b = await start('b');
    const mine = await create(b, key, META(play.md5, 'Song'), { from: 'b' });
    const preview = await b.projects.previewImport(file);
    expect(preview.versions).toBe(1);

    const first = await b.projects.import(file, preview.sha256);
    expect(first.name).toBe('Song 2');
    expect(first.id).not.toBe(mine);
    const second = await b.projects.import(file, preview.sha256);
    expect(second.name).toBe('Song 3');
    // Yours is not touched; the imported ones are versions of their own, made now.
    expect(await b.projects.get(mine)).toMatchObject({
      project: { from: 'b' },
      meta: { name: 'Song', createdAt: META(null).createdAt },
    });
    const stored = await b.projects.get(first.id);
    expect(stored).toMatchObject({
      project: { from: 'a' },
      meta: { name: 'Song 2', title: 'Song' },
    });
    if (stored.status !== 'ok') throw new Error('the import is not there');
    expect(stored.meta.createdAt).toBeGreaterThan(META(null).createdAt);
    expect(await b.projects.list()).toHaveLength(3);
    expect((await b.projects.previewImport(file)).versions).toBe(3);

    // A computer that has no version of that name keeps the file's name.
    const c = await start('c');
    expect((await c.projects.import(file, preview.sha256)).name).toBe('Song');
  });

  it('takes the next free name again when a version of that name is made while it is imported', async () => {
    const a = await start('a');
    const play = await withPlay(a, 'play-a');
    const key = `auto:${play.md5}`;
    await create(a, key, META(play.md5, 'Song'), {});
    const { file } = await exportProject(a, key, false);
    const b = await start('b');
    const preview = await b.projects.previewImport(file);
    // Another window makes a version called "Song" after the import chose the name, before it was
    // checked: the store refuses the first try.
    const save = ProjectStore.prototype.save;
    let first = true;
    const spy = vi.spyOn(ProjectStore.prototype, 'save').mockImplementation(async function (
      this: ProjectStore,
      ...args
    ) {
      if (first) {
        first = false;
        await save.call(this, newProjectId(), { ...args[1], name: args[1].name }, {}, true);
      }
      return save.apply(this, args);
    });
    try {
      const imported = await b.projects.import(file, preview.sha256);
      expect(imported.name).toBe('Song 2');
      expect(spy).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
    }
    expect((await b.projects.list()).map((entry) => entry.meta?.name).sort()).toEqual([
      'Song',
      'Song 2',
    ]);
  });

  it('keeps only the name of an asset file too large to pack, which then shows as missing', async () => {
    const a = await start('a');
    const big = {
      sha256: 'e'.repeat(64),
      type: 'mp4' as const,
      name: 'big.mp4',
      bytes: PROJECT_ARCHIVE_LIMITS.assetBytes + 1,
      durationMs: 1000,
      lastUsedMs: 0,
    };
    const listed = [
      { ...big },
      {
        sha256: TINY_PNG_SHA256,
        type: 'png' as const,
        name: 'logo.png',
        bytes: TINY_PNG.length,
        durationMs: null,
        lastUsedMs: 0,
      },
    ];
    a.assets.list = async () => listed;
    await addPicture(a, 'play-a');
    const key = `auto:${'1'.repeat(32)}`;
    await create(a, key, META(null), { files: [big.sha256, TINY_PNG_SHA256] });
    const { file, result } = await exportProject(a, key, false);
    expect(result.assets).toEqual({ packed: 1, named: 1 });
    const b = await start('b');
    const preview = await b.projects.previewImport(file);
    expect(preview.assets).toEqual({ total: 2, packed: 1, named: 1 });
    const imported = await b.projects.import(file, preview.sha256);
    expect(imported.assets).toEqual({ added: 1, missing: 1 });
    expect((await b.assets.list()).map((asset) => asset.sha256)).toEqual([TINY_PNG_SHA256]);
    expect(await b.projects.get(imported.id)).toMatchObject({
      project: { files: [big.sha256, TINY_PNG_SHA256] },
    });
  });

  it('tells what could not be included: a replay or beatmap set the library does not have', async () => {
    const a = await start('a');
    const key = `replay:${'c'.repeat(32)}`;
    await create(a, key, META('d'.repeat(32)), PROJECT);
    const { file, result } = await exportProject(a, key, true);
    expect(result).toMatchObject({ replay: false, beatmapSet: false });
    expect(result.notices).toHaveLength(2);
    const b = await start('b');
    const preview = await b.projects.previewImport(file);
    expect(preview).toMatchObject({ replay: 'missing', beatmap: 'missing' });
    expect((await b.projects.import(file, preview.sha256)).name).toBe('Artist - Song [Easy]');
  });

  it('is refused when the file changed after its preview, and nothing is written', async () => {
    const a = await start('a');
    const play = await withPlay(a, 'play-a');
    const key = `auto:${play.md5}`;
    const id = await create(a, key, META(play.md5), PROJECT);
    await addPicture(a, 'play-a');
    const { file } = await exportProject(a, key, false);
    const b = await start('b');
    const preview = await b.projects.previewImport(file);
    // Another valid project file takes the file's place before the import.
    await a.projects.save(
      id,
      { ...META(play.md5), plays: [playOfKey(key)] },
      { changed: 1 },
      false,
    );
    const other = await exportProject(a, key, false, 'other.ordproject');
    await writeFile(file, await readFile(other.file));
    await expect(b.projects.import(file, preview.sha256)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(await b.projects.list()).toEqual([]);
    expect(await b.assets.list()).toEqual([]);
    const left = await readdir(path.join(root, 'b', 'library', 'assets')).catch(() => []);
    expect(left.filter((name) => name !== 'names.json')).toEqual([]);
  });
});

describe('what an export packs', () => {
  const KEY = `auto:${'2'.repeat(32)}`;
  const OTHER = 'f'.repeat(64);

  it('tells what the project can take along: files with where they are used and their sizes, the replay, the beatmap set', async () => {
    const a = await start('a');
    const play = await withPlay(a, 'play-a');
    await addPicture(a, 'play-a');
    const key = `replay:${hashOf(play.replayId)}`;
    await create(a, key, META(play.md5), {
      layout: { elements: [{ id: 'logo-1', name: 'My logo', options: { file: TINY_PNG_SHA256 } }] },
    });
    const [id] = await versionsOf(a, key);
    const plan = await a.projects.exportPlan(id!);
    expect(plan.assets).toEqual([
      {
        sha256: TINY_PNG_SHA256,
        type: 'png',
        name: 'logo.png',
        bytes: TINY_PNG.length,
        usedBy: ['My logo'],
      },
    ]);
    expect(plan.replay!.bytes).toBe(play.replayBytes.length);
    expect(plan.beatmapSet!.bytes).toBeGreaterThan(0);
    // Auto's project has no replay; a play without a beatmap set in the library has none to take.
    const other = await create(a, `auto:${'9'.repeat(32)}`, META(null), {});
    expect(await a.projects.exportPlan(other)).toEqual({
      assets: [],
      replay: null,
      beatmapSet: null,
      website: null,
    });
  });

  it('packs the files the user ticked, and only names the others, which show as missing', async () => {
    const a = await start('a');
    await addPicture(a, 'play-a');
    await create(a, KEY, META(null), { files: [TINY_PNG_SHA256] });
    const { file, result } = await exportProject(a, KEY, false, 'none.ordproject', () => ({
      assets: [],
      replay: false,
      beatmapSet: false,
      website: false,
    }));
    expect(result.assets).toEqual({ packed: 0, named: 1 });
    const b = await start('b');
    const preview = await b.projects.previewImport(file);
    expect(preview.assets).toEqual({ total: 1, packed: 0, named: 1 });
    const imported = await b.projects.import(file, preview.sha256);
    expect(imported.assets).toEqual({ added: 0, missing: 1 });
    expect(await b.assets.list()).toEqual([]);
    expect(await b.projects.get(imported.id)).toMatchObject({
      project: { files: [TINY_PNG_SHA256] },
    });
  });

  it('refuses, whatever the page asks, a file that is not the project’s or cannot be packed', async () => {
    const a = await start('a');
    await addPicture(a, 'play-a');
    const id = await create(a, KEY, META(null), { files: [TINY_PNG_SHA256, OTHER] });
    const out = path.join(root, 'files', 'x.ordproject');
    await mkdir(path.dirname(out), { recursive: true });
    await expect(
      a.projects.exportFile(
        id,
        { assets: [OTHER], replay: false, beatmapSet: false, website: false },
        out,
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    // A file over the limit of one file, and files that together pass the total.
    const mb = 1024 * 1024;
    a.assets.list = async () => [
      {
        sha256: TINY_PNG_SHA256,
        type: 'png',
        name: 'a',
        bytes: 301 * mb,
        durationMs: null,
        lastUsedMs: 0,
      },
      { sha256: OTHER, type: 'png', name: 'b', bytes: 10, durationMs: null, lastUsedMs: 0 },
    ];
    await expect(
      a.projects.exportFile(
        id,
        { assets: [TINY_PNG_SHA256], replay: false, beatmapSet: false, website: false },
        out,
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: expect.stringMatching(/300 MB/) });
    a.assets.list = async () =>
      ['1', '2', '3', '4'].map((c) => ({
        sha256: c.repeat(64),
        type: 'png' as const,
        name: c,
        bytes: 300 * mb,
        durationMs: null,
        lastUsedMs: 0,
      }));
    await a.projects.save(
      id,
      { ...META(null), plays: [playOfKey(KEY)] },
      { files: ['1', '2', '3', '4'].map((c) => c.repeat(64)) },
      false,
    );
    await expect(
      a.projects.exportFile(
        id,
        {
          assets: ['1', '2', '3', '4'].map((c) => c.repeat(64)),
          replay: false,
          beatmapSet: false,
          website: false,
        },
        out,
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: expect.stringMatching(/1 GB/) });
  });

  it('leaves the replay out when unticked: the other computer looks for it by its hash, and says when it has none', async () => {
    const a = await start('a');
    const play = await withPlay(a, 'play-a');
    const key = `replay:${hashOf(play.replayId)}`;
    await create(a, key, META(play.md5), { a: 1 });
    const { file, result } = await exportProject(a, key, true, 'norep.ordproject', () => ({
      assets: [],
      replay: false,
      beatmapSet: true,
      website: false,
    }));
    expect(result).toMatchObject({ replay: false, beatmapSet: true });
    const without = await start('without');
    const preview = await without.projects.previewImport(file);
    expect(preview).toMatchObject({ replay: 'missing', beatmap: 'included' });
    // The project still arrives; opening it will say the replay is missing.
    const imported = await without.projects.import(file, preview.sha256);
    expect(imported.name).toBe('Artist - Song [Easy]');
    expect(await without.library.listReplays()).toEqual([]);
    // A computer that has the replay finds it by its hash.
    const has = await start('has');
    await withPlay(has, 'play-has');
    expect((await has.projects.previewImport(file)).replay).toBe('in-library');
  });
});

describe('several projects written into one folder', () => {
  const PACK: ProjectPack = { assets: [], replay: false, beatmapSet: false, website: false };

  async function folderOfTwo() {
    const a = await start('a');
    const ids = [newProjectId(), newProjectId()] as const;
    for (const [at, id] of ids.entries()) {
      const plays = [{ kind: 'auto' as const, md5: String(at).repeat(32) }];
      await a.projects.save(id, { ...META('0'.repeat(32)), plays }, PROJECT, true);
    }
    const folder = path.join(root, 'out');
    await mkdir(folder);
    return { a, ids, folder };
  }

  it('have a number after a name that is taken, and replace no file', async () => {
    const { a, ids, folder } = await folderOfTwo();
    await writeFile(path.join(folder, 'Cut.ordproject'), 'mine');
    const names: string[] = [];
    for (const id of ids)
      names.push((await a.projects.exportInto(id, PACK, folder, 'Cut')).fileName);
    expect(names).toEqual(['Cut (2).ordproject', 'Cut (3).ordproject']);
    expect(await readFile(path.join(folder, 'Cut.ordproject'), 'utf-8')).toBe('mine');
    expect((await readdir(folder)).sort()).toEqual(
      ['Cut (2).ordproject', 'Cut (3).ordproject', 'Cut.ordproject'].sort(),
    );
    for (const name of names) {
      expect((await a.projects.previewImport(path.join(folder, name))).versions).toBe(1);
    }
  });

  it('are written under the longest name a project can have in any script', async () => {
    const { a, ids, folder } = await folderOfTwo();
    // 240 bytes on Linux, where a file name has at most 255.
    const name = '譜'.repeat(80);
    const names: string[] = [];
    for (let copy = 1; copy <= 11; copy++)
      names.push((await a.projects.exportInto(ids[0], PACK, folder, name)).fileName);
    expect(names.slice(0, 2)).toEqual([`${name}.ordproject`, `${name} (2).ordproject`]);
    // With a number of two digits the name is cut, and the number stays.
    expect(names.slice(-2)).toEqual(
      ['(10)', '(11)'].map((number) => `${'譜'.repeat(79)} ${number}.ordproject`),
    );
    expect((await readdir(folder)).sort()).toEqual([...names].sort());
  });

  it('leave nothing behind for one that fails, and keep those written', async () => {
    const { a, ids, folder } = await folderOfTwo();
    await a.projects.exportInto(ids[0], PACK, folder, 'Cut');
    const wrong = { ...PACK, assets: ['e'.repeat(64)] };
    await expect(a.projects.exportInto(ids[1], wrong, folder, 'Cut')).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(a.projects.exportInto(newProjectId(), PACK, folder, 'Gone')).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );
    expect(await readdir(folder)).toEqual(['Cut.ordproject']);
    await expect(
      a.projects.exportInto(ids[1], PACK, path.join(folder, 'no'), 'Cut'),
    ).rejects.toMatchObject({ code: 'FOLDER_UNREACHABLE' });
  });
});

describe('a project that cannot be written to this computer', () => {
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'says why when the asset folder refuses the files, not that the file is damaged',
    async () => {
      const a = await start('a');
      await addPicture(a, 'play-a');
      const key = `auto:${'1'.repeat(32)}`;
      await create(a, key, META(null), { files: [TINY_PNG_SHA256] });
      const { file } = await exportProject(a, key, false);
      const b = await start('b');
      const folder = path.join(root, 'b', 'library', 'assets');
      await mkdir(folder, { recursive: true });
      await chmod(folder, 0o555);
      try {
        await expect(
          b.projects.import(file, (await b.projects.previewImport(file)).sha256),
        ).rejects.toMatchObject({
          code: 'WRITE_FAILED',
          message: expect.stringMatching(/permission denied.*nothing was imported/),
        });
      } finally {
        await chmod(folder, 0o755);
      }
      expect(await b.projects.list()).toEqual([]);
    },
  );
});

describe('a project that cannot be saved while it is imported', () => {
  it('leaves nothing of the import in the library', async () => {
    const a = await start('a');
    const play = await withPlay(a, 'play-a');
    await addPicture(a, 'play-a');
    const key = `replay:${hashOf(play.replayId)}`;
    await create(a, key, META(play.md5), PROJECT);
    const { file } = await exportProject(a, key, true);
    const b = await start('b');
    const preview = await b.projects.previewImport(file);
    const spy = vi
      .spyOn(ProjectStore.prototype, 'save')
      .mockRejectedValue(new OrdError('NO_SPACE', 'The drive is full.'));
    try {
      await expect(b.projects.import(file, preview.sha256)).rejects.toMatchObject({
        code: 'NO_SPACE',
      });
    } finally {
      spy.mockRestore();
    }
    expect(await b.projects.list()).toEqual([]);
    expect(await b.library.listReplays()).toEqual([]);
    expect(await b.library.listBeatmapSets()).toEqual([]);
    expect(await b.assets.list()).toEqual([]);
    const left = await readdir(path.join(root, 'b', 'library', 'assets')).catch(() => []);
    expect(left.filter((name) => name !== 'names.json')).toEqual([]);
  });

  it('keeps an asset file the computer had before', async () => {
    const a = await start('a');
    await addPicture(a, 'play-a');
    const key = `auto:${'3'.repeat(32)}`;
    await create(a, key, META(null), PROJECT);
    const { file } = await exportProject(a, key, false);
    const b = await start('b');
    await addPicture(b, 'play-b');
    const preview = await b.projects.previewImport(file);
    const spy = vi
      .spyOn(ProjectStore.prototype, 'save')
      .mockRejectedValue(new OrdError('NO_SPACE', 'The drive is full.'));
    try {
      await expect(b.projects.import(file, preview.sha256)).rejects.toThrow();
    } finally {
      spy.mockRestore();
    }
    expect((await b.assets.list()).map((asset) => asset.sha256)).toEqual([TINY_PNG_SHA256]);
  });
});

describe('a beatmap set that cannot be written into the export', () => {
  it('says the drive is full when closing the archive fails, and removes the partial file', async () => {
    const a = await start('a');
    const play = await withPlay(a, 'play-a');
    const key = `auto:${play.md5}`;
    await create(a, key, META(play.md5), {});
    injected.failClose = true;
    await expect(exportProject(a, key, true)).rejects.toMatchObject({
      code: 'NO_SPACE',
      message: expect.stringMatching(/ran out of space.*the file was not written/),
    });
    expect(injected.removed.some((file) => file.endsWith('beatmapset.osz'))).toBe(true);
    // A clean-up that is refused too must not replace the error the user is told.
    injected.failRm = true;
    try {
      await expect(exportProject(a, key, true)).rejects.toMatchObject({ code: 'NO_SPACE' });
      expect(warnings).toEqual([
        expect.stringMatching(/half-written file .*\.osz could not be removed/),
      ]);
    } finally {
      injected.failRm = false;
    }
  });
});

describe('a project file that is not usable', () => {
  const KEY = `auto:${'a'.repeat(32)}`;
  const preview = async (bytes: Uint8Array | string, name = 'in.ordproject') => {
    const b = await start('b');
    const file = path.join(root, 'files', name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes);
    return { b, file, run: () => b.projects.previewImport(file) };
  };
  const refused = (code = 'INVALID_ARCHIVE') => ({ code });

  it('is refused when it is not a zip archive, or not there', async () => {
    const { b, run } = await preview('hello');
    await expect(run()).rejects.toMatchObject(refused());
    await expect(
      b.projects.previewImport(path.join(root, 'nothing.ordproject')),
    ).rejects.toMatchObject(refused('NOT_FOUND'));
  });

  it('is refused for names that have no place in a project: paths, folders, other files', async () => {
    const archive = sampleProjectArchive(KEY);
    for (const name of ['../evil.txt', '/abs.txt', 'dir/', 'assets/x.png', 'notes.txt', 'a\\b']) {
      const bytes = projectArchiveBytes(archive, {}, [{ name, data: 'x' }]);
      const { run } = await preview(bytes);
      await expect(run(), name).rejects.toMatchObject(refused());
    }
    // Twice the same name; symbolic links.
    await expect(
      (
        await preview(projectArchiveBytes(archive, {}, [{ name: 'project.json', data: '{}' }]))
      ).run(),
    ).rejects.toMatchObject(refused());
    await expect(
      (
        await preview(
          projectArchiveBytes(archive, {}, [
            { name: 'replay.osr', data: 'x', externalAttributes: (0o120777 << 16) >>> 0 },
          ]),
        )
      ).run(),
    ).rejects.toMatchObject(refused());
  });

  it('is refused for a project.json that is missing, not JSON, or not a project', async () => {
    await expect(
      (await preview(makeZip([{ name: 'other.txt', data: 'x' }]))).run(),
    ).rejects.toMatchObject(refused());
    await expect(
      (await preview(makeZip([{ name: 'project.json', data: 'not json' }]))).run(),
    ).rejects.toMatchObject(refused());
    const bad: unknown[] = [
      { ...sampleProjectArchive('replay:imported:abc') },
      { ...sampleProjectArchive(KEY), meta: { ...sampleProjectArchive(KEY).meta, plays: [] } },
      {
        ...sampleProjectArchive(KEY),
        meta: {
          ...sampleProjectArchive(KEY).meta,
          plays: [playOfKey(KEY), playOfKey(`auto:${'b'.repeat(32)}`)],
        },
      },
      { ...sampleProjectArchive(KEY), meta: { ...sampleProjectArchive(KEY).meta, name: ' ' } },
      { ...sampleProjectArchive(KEY), key: KEY },
      { ...sampleProjectArchive(KEY), version: 3 },
      { ...sampleProjectArchive(KEY), format: 'other' },
      { ...sampleProjectArchive(KEY), extra: 1 },
      { ...sampleProjectArchive(KEY), meta: { title: 'x' } },
      {
        ...sampleProjectArchive(KEY),
        meta: { ...sampleProjectArchive(KEY).meta, beatmapMd5: 'zz' },
      },
      {
        ...sampleProjectArchive(KEY),
        assets: [{ sha256: 'x', type: 'png', name: 'a', bytes: 1, packed: true }],
      },
      { ...sampleProjectArchive(KEY), replay: { bytes: 5, sha256: 'a'.repeat(64) } },
    ];
    for (const archive of bad) {
      await expect(
        (await preview(projectArchiveBytes(archive))).run(),
        JSON.stringify(archive),
      ).rejects.toMatchObject(refused());
    }
  });

  it('is refused when its files are not the files it lists', async () => {
    const asset = {
      sha256: TINY_PNG_SHA256,
      type: 'png' as const,
      name: 'logo.png',
      bytes: TINY_PNG.length,
      packed: true,
    };
    const listed = sampleProjectArchive(KEY, { assets: [asset] });
    const files = new Map([[TINY_PNG_SHA256, TINY_PNG]]);
    // The good one passes.
    await expect(
      (await preview(projectArchiveBytes(listed, { assets: files }))).run(),
    ).resolves.toMatchObject({
      assets: { packed: 1 },
    });
    // Missing, extra, other size, other content, not a picture.
    await expect((await preview(projectArchiveBytes(listed))).run()).rejects.toMatchObject(
      refused(),
    );
    await expect(
      (
        await preview(
          projectArchiveBytes(sampleProjectArchive(KEY), { assets: files }, [
            { name: `assets/${TINY_PNG_SHA256}.png`, data: TINY_PNG },
          ]),
        )
      ).run(),
    ).rejects.toMatchObject(refused());
    const wrong = Buffer.from(TINY_PNG);
    wrong[40] = (wrong[40]! + 1) % 256;
    await expect(
      (
        await preview(projectArchiveBytes(listed, { assets: new Map([[TINY_PNG_SHA256, wrong]]) }))
      ).run(),
    ).rejects.toMatchObject(refused());
    const text = Buffer.from('this is not a picture at all!!');
    const fake = { ...asset, sha256: sha256Hex(text), bytes: text.length };
    await expect(
      (
        await preview(
          projectArchiveBytes(sampleProjectArchive(KEY, { assets: [fake] }), {
            assets: new Map([[fake.sha256, text]]),
          }),
        )
      ).run(),
    ).rejects.toMatchObject(refused());
    // A replay or beatmap set whose size or hash is not the one listed.
    const replay = Buffer.from('replay-bytes');
    await expect(
      (
        await preview(
          projectArchiveBytes(
            sampleProjectArchive(`replay:${'b'.repeat(32)}`, {
              replay: { bytes: replay.length, sha256: 'f'.repeat(64) },
            }),
            { replay },
          ),
        )
      ).run(),
    ).rejects.toMatchObject(refused());
    await expect(
      (
        await preview(
          projectArchiveBytes(
            sampleProjectArchive(KEY, { beatmapSet: { bytes: 99, sha256: sha256Hex(replay) } }),
            { beatmapSet: replay },
          ),
        )
      ).run(),
    ).rejects.toMatchObject(refused());
  });

  it('is refused for a symbolic link that the project lists as its replay, which nothing else stops', async () => {
    const link = Buffer.from('target-of-the-link');
    const archive = sampleProjectArchive(`replay:${'b'.repeat(32)}`, {
      replay: { bytes: link.length, sha256: sha256Hex(link) },
    });
    // Size and hash are as listed: only the check of the directory sees what kind of entry it is.
    const { run } = await preview(
      projectArchiveBytes(archive, {}, [
        { name: 'replay.osr', data: link, externalAttributes: (0o120777 << 16) >>> 0 },
      ]),
    );
    await expect(run()).rejects.toMatchObject({
      code: 'INVALID_ARCHIVE',
      message: expect.stringMatching(/not a plain file/),
    });
    // The same entry as a plain file passes.
    const plain = await preview(projectArchiveBytes(archive, { replay: link }));
    await expect(plain.run()).resolves.toMatchObject({ replay: 'included' });
  });

  it('is refused for entries larger than they may be, or that unpack to far more than they hold', async () => {
    const entries = (size: number, packedSize: number, name = 'replay.osr') => [
      { name: 'project.json', size: 10, packedSize: 10, kind: 'file' as const },
      { name, size, packedSize, kind: 'file' as const },
    ];
    expect(
      projectArchiveProblem(entries(PROJECT_ARCHIVE_LIMITS.replayBytes + 1, 50_000_000)),
    ).toMatch(/larger/);
    expect(projectArchiveProblem(entries(1_000_000, 100))).toMatch(/unpacks to more than/);
    expect(projectArchiveProblem(entries(10, 10, '../x'))).toMatch(/no place/);
    // A bomb of zeros, deflated: declared small, unpacks to a lot.
    const zeros = Buffer.alloc(4 * 1024 * 1024);
    const { run } = await preview(
      makeZip([
        {
          name: 'project.json',
          data: JSON.stringify(sampleProjectArchive(`replay:${'b'.repeat(32)}`)),
          deflate: true,
        },
        { name: 'replay.osr', data: zeros, deflate: true },
      ]),
    );
    await expect(run()).rejects.toMatchObject(refused());
    // A header that lies about the size.
    const lying = makeZip([
      {
        name: 'project.json',
        data: JSON.stringify(sampleProjectArchive(KEY)),
        deflate: true,
        declaredSize: 10,
      },
    ]);
    await expect((await preview(lying)).run()).rejects.toMatchObject(refused());
  });

  it('writes nothing of the computer’s when the import is refused', async () => {
    const b = await start('b');
    const file = path.join(root, 'files', 'bad.ordproject');
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, 'junk');
    await expect(b.projects.import(file, 'a'.repeat(64))).rejects.toMatchObject({
      code: 'INVALID_ARCHIVE',
    });
    expect(await b.projects.list()).toEqual([]);
    expect(await b.library.listReplays()).toEqual([]);
  });
});

describe('a project that an earlier version saved, taken to another computer', () => {
  const KEY = `auto:${'a'.repeat(32)}`;
  /** A format 1 project that has a style pack's leaderboard, as 0.2.2 wrote it. */
  const OLD_PROJECT: unknown = JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL('../../core/test/fixtures/v1-hand-made/project-style-pack.json', import.meta.url),
      ),
      'utf-8',
    ),
  );

  /** Imports a format 1 archive of that project on a new computer; the computer and the new id. */
  async function importOld(): Promise<{ b: AppServices; id: string; file: string }> {
    const b = await start('b');
    const file = path.join(root, 'files', 'old.ordproject');
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(
      file,
      projectArchiveBytes(sampleProjectArchive(KEY, { version: 1, project: OLD_PROJECT })),
    );
    const { sha256 } = await b.projects.previewImport(file);
    const { id } = await b.projects.import(file, sha256);
    return { b, id, file };
  }

  it('is left as it came: the page upgrades it by the packs and settings of the computer', async () => {
    const { b, id } = await importOld();
    // Version 1 on disk, the project untouched (the upgrade needs what only the page knows).
    expect(await b.projects.get(id)).toMatchObject({ status: 'ok', version: 1 });
    const stored = await b.projects.get(id);
    expect(stored.status === 'ok' && stored.project).toEqual(OLD_PROJECT);
    expect(await b.projects.list()).toEqual([
      expect.objectContaining({
        id,
        meta: expect.objectContaining({ name: 'Artist - Song [Hard]' }),
      }),
    ]);
  });

  it('is written as version 2 with its first file kept, when the page saves what it upgraded', async () => {
    const { b, id } = await importOld();
    const folder = path.join(root, 'b', 'library', 'projects');
    const before = await readFile(path.join(folder, `${id}.json`), 'utf-8');
    const stored = await b.projects.get(id);
    if (stored.status !== 'ok') throw new Error('the import is not there');
    // What the page does the first time it opens the project: no edit of the user's.
    await b.projects.save(id, stored.meta, { upgraded: true }, false, true);
    expect(await b.projects.get(id)).toMatchObject({
      status: 'ok',
      version: 2,
      project: { upgraded: true },
    });
    expect(await readFile(path.join(folder, `${id}.json.v1-backup`), 'utf-8')).toBe(before);
  });

  it('is renamed, copied and exported again as it is, a version 1 project', async () => {
    const { b, id } = await importOld();
    await b.projects.rename(id, 'Renamed');
    expect(await b.projects.get(id)).toMatchObject({ status: 'ok', version: 1 });
    const copy = await b.projects.duplicate(id, 'Copy');
    expect(await b.projects.get(copy.id)).toMatchObject({ status: 'ok', version: 1 });
    const out = path.join(root, 'files', 'again.ordproject');
    await b.projects.exportFile(
      id,
      { assets: [], replay: false, beatmapSet: false, website: false },
      out,
    );
    const again = await readProjectArchive(out);
    expect(again.version).toBe(1);
    expect(again.project).toEqual(OLD_PROJECT);
  });
});
