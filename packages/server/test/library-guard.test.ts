/**
 * The library and osu! while the application runs: osu! that is named or found then, settings that
 * cannot be read, drives and links that lead nowhere. Everything the application does with them is
 * wired as in the application (`createAppServices`).
 */
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IpcEventName } from '@ord/core';
import { mediaWorkers } from '../../../test-support/media-workers.ts';
import { makePng } from '../../../test-support/images.ts';
import { makeFakeStableInstall } from '../../../test-support/stable-install.ts';
import { until } from '../../../test-support/timing.ts';
import { createAppServices } from '../src/app-services.ts';
import { dataPaths } from '../src/data-dir.ts';
import type { AppServices } from '../src/app-services.ts';
import {
  autoStableFolder,
  importBytes,
  makeTempRoot,
  makeZip,
  noKeychain,
  openTestLibrary,
  removeTempRoot,
  sampleOsuFile,
} from './helpers.ts';

/** A drive or share under `dead` whose every question fails, or is never answered. */
const drive = vi.hoisted(() => ({
  dead: null as string | null,
  code: 'UNKNOWN' as string | null,
  asked: 0,
  /** Fails what was never answered: the next question waits for it. */
  release: [] as ((error: Error) => void)[],
}));
/** The limits on waiting for an answer are cut short while a drive never answers. */
vi.mock('../src/installs/inquiry.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/installs/inquiry.ts')>();
  class Inquiry extends actual.Inquiry {
    constructor(limitMs: number) {
      super(drive.dead !== null && drive.code === null ? limitMs / 10 : limitMs);
    }
  }
  return { ...actual, Inquiry };
});
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  type Call = (target: unknown, ...rest: unknown[]) => Promise<unknown>;
  const names = ['stat', 'lstat', 'realpath', 'readlink', 'readdir', 'readFile', 'mkdir'] as const;
  const guarded = Object.fromEntries(
    names.map((name) => {
      const call: Call = (target, ...rest) => {
        if (drive.dead === null || !String(target).startsWith(drive.dead)) {
          return (actual[name] as unknown as Call)(target, ...rest);
        }
        drive.asked++;
        const { code } = drive;
        if (code === null) return new Promise((_, reject) => drive.release.push(reject));
        return Promise.reject(Object.assign(new Error(code), { code }));
      };
      return [name, call];
    }),
  );
  return { ...actual, ...guarded, default: { ...actual, ...guarded } };
});

let root: string;
let home: string;
/** The library chosen in the settings; the default one is `root/library`. */
let chosen: string;
let services: AppServices | undefined;
let events: [IpcEventName, unknown][];

beforeEach(async () => {
  root = await makeTempRoot();
  home = path.join(root, 'home');
  chosen = path.join(root, 'mine');
  events = [];
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
  vi.stubEnv('LOCALAPPDATA', undefined);
  vi.stubEnv('APPDATA', undefined);
  vi.stubEnv('XDG_DATA_HOME', undefined);
  await mkdir(path.join(root, 'settings'));
});
afterEach(async () => {
  Object.assign(drive, { dead: null, code: 'UNKNOWN', asked: 0 });
  for (const reject of drive.release.splice(0)) reject(new Error('The test is over.'));
  await services?.close();
  services = undefined;
  vi.unstubAllEnvs();
  await removeTempRoot(root);
});

const settingsFile = (name: string) => path.join(root, 'settings', name);
const choose = () =>
  writeFile(settingsFile('app-settings.json'), JSON.stringify({ version: 1, libraryDir: chosen }));

async function start(): Promise<AppServices> {
  services = await createAppServices({
    dataDir: path.join(root, 'library'),
    cacheDir: path.join(root, 'cache'),
    settingsDir: path.join(root, 'settings'),
    helperExecutable: null,
    builtinSkins: path.join(root, 'builtin'),
    pathOverrides: false,
    appVersion: '0.0.0-test',
    ...mediaWorkers(),
    encryption: noKeychain,
    defaultVideoFolder: path.join(root, 'Videos'),
    fetch: async () => {
      throw new Error('No network in tests.');
    },
    emit: (event, payload) => events.push([event, payload]),
    log: { info: () => {}, note: () => {}, warn: () => {}, error: () => {} },
  });
  return services;
}

const oneSet = makeZip([{ name: 'a.osu', data: sampleOsuFile() }]);
const makeLibrary = async (folder: string) =>
  importBytes((await openTestLibrary(folder)).library, root, 'mine.osz', oneSet);
const namesIn = async (folder: string) => (await readdir(folder, { recursive: true })).sort();

/** The chosen library, whose folder `name` is a link to `target`; the path of that folder. */
async function linkedLibrary(name: string, target: string): Promise<string> {
  await makeLibrary(chosen);
  await choose();
  const place = path.join(chosen, name);
  await rm(place, { recursive: true, force: true });
  await symlink(target, place, 'junction');
  return place;
}

/** An osu! stable at `folder` that keeps its Songs on another disk; the path of those. */
async function osuWithSongsElsewhere(folder: string): Promise<string> {
  const { root: stable } = await makeFakeStableInstall(folder);
  const songs = path.join(root, 'disk', 'Songs');
  await mkdir(path.dirname(songs));
  await rename(path.join(stable, 'Songs'), songs);
  return songs;
}

describe('osu! that is named or found while the library is open', () => {
  it('is not taken when the library already writes into its Songs', async () => {
    const osu = path.join(root, 'games', 'osu!');
    const songs = await osuWithSongsElsewhere(osu);
    const link = await linkedLibrary('songs', songs);
    const { local, library, libraryLocation } = await start();
    const named = { source: 'stable', mode: 'manual', path: osu, songsPath: songs } as const;
    await expect(local.configure(named)).rejects.toMatchObject({
      code: 'WRITE_FAILED',
      message: expect.stringContaining(link),
    });
    expect((await local.currentStatuses())[0]).toMatchObject({ mode: 'auto', path: null });
    await expect(readFile(settingsFile('local-sources.json'))).rejects.toThrow('ENOENT');
    // A library with folders of its own is no reason to refuse.
    await rm(link);
    await mkdir(link);
    expect(await local.configure(named)).toMatchObject({ mode: 'manual', path: osu });
    await local.idle();
    expect(await libraryLocation.problem()).toBeNull();
    expect(await importBytes(library, root, 'later.osz', oneSet)).toMatchObject({ ok: true });
  });

  it('is not written into from the moment it is found', async () => {
    const osu = autoStableFolder(home);
    const songs = await osuWithSongsElsewhere(path.join(root, 'not here yet'));
    const link = await linkedLibrary('songs', songs);
    const { local, library, libraryLocation } = await start();
    await local.start();
    await local.idle();
    expect(await libraryLocation.problem()).toBeNull();

    await mkdir(path.dirname(osu), { recursive: true });
    await rename(path.join(root, 'not here yet'), osu);
    await symlink(songs, path.join(osu, 'Songs'), 'junction');
    const before = await namesIn(songs);
    await local.check();
    await local.idle();
    const problem = { kind: 'writesOsu', folder: link };
    expect(await libraryLocation.problem()).toEqual(problem);
    expect(events).toContainEqual(['library.problemChanged', { problem }]);
    const refused = { code: 'WRITE_FAILED', message: expect.stringContaining(link) };
    expect(await importBytes(library, root, 'later.osz', oneSet)).toMatchObject({
      ok: false,
      error: refused,
    });
    const [set] = await library.listBeatmapSets();
    const trash = vi.fn(async () => {});
    await expect(
      library.deleteItems([{ kind: 'songs', id: set!.id }], trash),
    ).rejects.toMatchObject(refused);
    expect(trash).not.toHaveBeenCalled();
    expect(await namesIn(songs)).toEqual(before);
    // The folders of the library that are its own go on being used.
    await expect(libraryLocation.refuseWrites(['projects', 'root'])).resolves.toBeUndefined();
    await expect(libraryLocation.refuseWrites(['songs'])).rejects.toThrow(link);

    // Trying again does what the next start would do.
    expect(await libraryLocation.openChosen()).toMatchObject({
      isDefault: true,
      problem: { kind: 'osuData', folder: link },
    });
    expect(await importBytes(library, root, 'later.osz', oneSet)).toMatchObject({ ok: true });
    expect(await namesIn(songs)).toEqual(before);
    await rm(link);
    await mkdir(link);
    expect(await libraryLocation.openChosen()).toMatchObject({ path: chosen, problem: null });
    expect(await importBytes(library, root, 'later.osz', oneSet)).toMatchObject({ ok: true });
  });

  it('is written past again once the link into it is a folder', async () => {
    const osu = autoStableFolder(home);
    const songs = await osuWithSongsElsewhere(path.join(root, 'not here yet'));
    const link = await linkedLibrary('songs', songs);
    const { local, library, libraryLocation } = await start();
    await mkdir(path.dirname(osu), { recursive: true });
    await rename(path.join(root, 'not here yet'), osu);
    await symlink(songs, path.join(osu, 'Songs'), 'junction');
    await local.start();
    await local.idle();
    expect((await libraryLocation.problem(true))?.kind).toBe('writesOsu');
    await expect(libraryLocation.refuseWrites(['songs'])).rejects.toThrow(link);
    await rm(link);
    await mkdir(link);
    expect((await libraryLocation.problem())?.kind).toBe('writesOsu');
    // What waits to be saved can be, before the library is opened anew.
    expect(await libraryLocation.problem(true)).toBeNull();
    await expect(libraryLocation.refuseWrites(['songs'])).resolves.toBeUndefined();
    expect(await libraryLocation.openChosen()).toMatchObject({ path: chosen, problem: null });
    expect(await importBytes(library, root, 'later.osz', oneSet)).toMatchObject({ ok: true });
  });
});

describe('the settings of the osu! folders that cannot be read at the start', () => {
  /** A folder in the place of the file: there, and not to be read. */
  const blockSettings = () => mkdir(settingsFile('local-sources.json'));

  it('keep a library with a link out of it closed until they can', async () => {
    const osu = path.join(root, 'games', 'osu!');
    const songs = await osuWithSongsElsewhere(osu);
    const link = await linkedLibrary('songs', songs);
    await blockSettings();
    const before = await namesIn(songs);
    const { libraryLocation } = await start();
    const problem = { kind: 'unknownOsu', folder: link, why: 'unreadable', open: false };
    expect(await libraryLocation.location()).toMatchObject({ isDefault: true, problem });
    await expect(libraryLocation.openChosen()).rejects.toMatchObject({
      code: 'WRITE_FAILED',
      message: expect.stringContaining(link),
    });
    await rm(settingsFile('local-sources.json'), { recursive: true });
    const stable = { mode: 'manual', path: osu, songsPath: songs };
    await writeFile(
      settingsFile('local-sources.json'),
      JSON.stringify({ version: 1, stable, lazer: { mode: 'auto' } }),
    );
    await expect(libraryLocation.openChosen()).rejects.toMatchObject({
      code: 'WRITE_FAILED',
      message: expect.stringContaining('osu!’s own files'),
    });
    // The page is told what is wrong now.
    const known = { problem: { kind: 'osuData', folder: link } };
    await until(() =>
      events.some((event) => isDeepStrictEqual(event, ['library.problemChanged', known])),
    );
    expect(await libraryLocation.problem()).toEqual(known.problem);
    expect(await namesIn(songs)).toEqual(before);
  });

  it('do not matter to a library without one', async () => {
    await makeLibrary(chosen);
    await choose();
    await blockSettings();
    const { libraryLocation } = await start();
    expect(await libraryLocation.location()).toMatchObject({ path: chosen, problem: null });
  });
});

/**
 * What is known of osu! when a library is looked at: that its files are elsewhere (`no`), that they
 * are where a link of the library leads (`yes`), or nothing. Only a `no` opens a library with a link.
 */
describe('a library and what is known of osu!', () => {
  type Answer = 'no' | 'yes' | 'tooLate' | 'threw' | 'unreadable' | 'damaged';
  const disk = () => path.join(root, 'disk', 'Songs');
  const nas = () => path.join(root, 'nas');

  /** The library's Songs, a folder of its own or a link to `disk/Songs`. */
  async function makeSongs(link: boolean): Promise<string> {
    await mkdir(disk(), { recursive: true });
    if (link) return linkedLibrary('songs', disk());
    await makeLibrary(chosen);
    await choose();
    return path.join(chosen, 'songs');
  }

  /** osu! at `nas/osu!`, named by hand, with its Songs at `disk/Songs` unless they are elsewhere. */
  async function makeOsu(answer: Answer): Promise<void> {
    const osu = path.join(nas(), 'osu!');
    await makeFakeStableInstall(osu);
    if (answer !== 'no') {
      await rm(path.join(osu, 'Songs'), { recursive: true });
      await symlink(disk(), path.join(osu, 'Songs'), 'junction');
    }
    const stable = { mode: 'manual', path: osu };
    const file = settingsFile('local-sources.json');
    const text = JSON.stringify({ version: 1, stable, lazer: { mode: 'auto' } });
    if (answer === 'unreadable') await mkdir(file);
    else await writeFile(file, answer === 'damaged' ? text.slice(0, -9) : text);
  }

  /** From now on the drive osu! is on is as `answer` says. */
  function goOn(answer: Answer): void {
    if (answer !== 'tooLate' && answer !== 'threw') return;
    Object.assign(drive, { dead: nas(), code: answer === 'threw' ? 'EIO' : null });
  }

  /** Whether an import is written, and that nothing else changed at `songs`. */
  async function imports({ library }: AppServices, songs: string): Promise<boolean> {
    const before = await namesIn(songs);
    const data = sampleOsuFile().replace(/^Title:.*$/m, 'Title:Another');
    const added = await importBytes(library, root, 'later.osz', makeZip([{ name: 'b.osu', data }]));
    const after = await namesIn(songs);
    if (!added.ok) expect(after).toEqual(before);
    return after.length > before.length;
  }

  const unknown = (why: string) => ({ kind: 'unknownOsu', why });
  it.each<[link: boolean, answer: Answer, problem: object | null]>([
    [false, 'no', null],
    [false, 'yes', null],
    [false, 'tooLate', null],
    [false, 'threw', null],
    [false, 'unreadable', null],
    [false, 'damaged', null],
    [true, 'no', null],
    [true, 'yes', { kind: 'osuData' }],
    [true, 'tooLate', unknown('noAnswer')],
    [true, 'threw', unknown('noAnswer')],
    [true, 'unreadable', unknown('unreadable')],
    [true, 'damaged', unknown('damaged')],
  ])('at the start: with a link %s, answer %s', async (link, answer, problem) => {
    const songs = await makeSongs(link);
    await makeOsu(answer);
    goOn(answer);
    const app = await start();
    expect(app.libraryLocation.path).toBe(problem === null ? chosen : path.join(root, 'library'));
    const found = await app.libraryLocation.problem();
    if (problem === null) expect(found).toBeNull();
    else expect(found).toMatchObject({ ...problem, folder: songs });
    if (found?.kind === 'unknownOsu') expect(found.open).toBe(false);
    expect(await imports(app, songs)).toBe(problem === null);
  });

  // The settings were read at the start, so that they cannot be what is not known.
  it.each<[link: boolean, answer: Answer, problem: object | null]>([
    [false, 'no', null],
    [false, 'yes', null],
    [false, 'tooLate', null],
    [false, 'threw', null],
    [true, 'no', null],
    [true, 'yes', { kind: 'writesOsu' }],
    [true, 'tooLate', { ...unknown('noAnswer'), open: true }],
    [true, 'threw', { ...unknown('noAnswer'), open: true }],
  ])('while it is open: with a link %s, answer %s', async (link, answer, problem) => {
    const songs = await makeSongs(link);
    await makeOsu('no');
    const app = await start();
    await app.local.start();
    await app.local.idle();
    expect(await app.libraryLocation.problem()).toBeNull();
    if (answer === 'yes') {
      await rm(path.join(nas(), 'osu!', 'Songs'), { recursive: true });
      await symlink(disk(), path.join(nas(), 'osu!', 'Songs'), 'junction');
    }
    goOn(answer);
    const looked = app.libraryLocation.osuFoldersChanged();
    // Not even in the time before the answer is there.
    expect(await imports(app, songs)).toBe(problem === null);
    await looked;
    const found = await app.libraryLocation.problem();
    if (problem === null) expect(found).toBeNull();
    else expect(found).toMatchObject({ ...problem, folder: songs });
    if (found?.kind !== 'unknownOsu') return;
    // It stays open, closed for writing, until osu! says something again.
    const refused = { code: 'WRITE_FAILED', message: expect.stringContaining(songs) };
    await expect(app.libraryLocation.openChosen()).rejects.toMatchObject(refused);
    Object.assign(drive, { dead: null });
    for (const reject of drive.release.splice(0)) reject(new Error('Gone.'));
    expect(await app.libraryLocation.openChosen()).toMatchObject({ path: chosen, problem: null });
    expect(await imports(app, songs)).toBe(true);
  });

  it('is only read while osu! says nothing, by what tidies as it reads too', async () => {
    await makeOsu('no');
    const real = path.join(root, 'disk', 'library');
    await makeLibrary(real);
    await symlink(real, chosen, 'junction');
    await choose();
    const app = await start();
    await app.local.start();
    await app.local.idle();
    const { layoutPresets, projects, settings, assets, libraryLocation } = app;
    const sound = path.join(root, 'song.mp3');
    await writeFile(sound, 'sound');
    const dated = async (year: number) => utimes(sound, new Date(year, 0), new Date(year, 0));
    await dated(2020);
    const sounds = { tracks: [0], mix: false };
    const record = { type: 'mp3', durationMs: 1000, sounds, video: false } as const;
    const { key } = await assets.links.add(sound, record);
    await dated(2021);
    const picture = path.join(root, 'picture.png');
    await writeFile(
      picture,
      makePng(2, 2, () => [0, 0, 0, 255]),
    );
    const preset = new URL('../../core/test/fixtures/v0.2.2/layout-preset.json', import.meta.url);
    const folders = dataPaths(real);
    await mkdir(folders.layoutPresets, { recursive: true });
    await copyFile(preset, path.join(folders.layoutPresets, 'mine.json'));
    await mkdir(folders.projects, { recursive: true });
    await writeFile(path.join(folders.projects, '111111111111.json'), '{');
    await writeFile(path.join(real, 'settings.json'), '{');
    goOn('threw');
    await libraryLocation.osuFoldersChanged();
    const held = { kind: 'unknownOsu', folder: chosen, open: true };
    expect(await libraryLocation.problem()).toMatchObject(held);

    const readAll = async () => {
      expect(await layoutPresets.list()).toHaveLength(1);
      expect(await layoutPresets.get('mine')).toMatchObject({ id: 'mine' });
      expect(await projects.get('111111111111')).toEqual({ status: 'damaged' });
      expect((await assets.links.look(key)).state).toBe('ok');
    };
    const contents = async () => {
      const files = (await readdir(real, { recursive: true, withFileTypes: true })).filter(
        (entry) => entry.isFile(),
      );
      const texts = files.map(async (file) => {
        const name = path.join(file.parentPath, file.name);
        return [name, await readFile(name, 'latin1')] as const;
      });
      return new Map(await Promise.all(texts));
    };
    const before = await contents();
    await readAll();
    expect((await settings.read()).portable).toBeNull();
    await expect(assets.addFile(picture, ['png'])).rejects.toMatchObject({ code: 'WRITE_FAILED' });
    await expect(assets.begin()).rejects.toMatchObject({ code: 'WRITE_FAILED' });
    await expect(assets.links.remove(key)).rejects.toMatchObject({ code: 'WRITE_FAILED' });
    expect(await contents()).toEqual(before);

    Object.assign(drive, { dead: null });
    expect(await libraryLocation.problem(true)).toBeNull();
    await readAll();
    await settings.write('portable', {});
    const added = [...(await contents()).keys()].filter((name) => !before.has(name));
    expect(added.map((name) => path.basename(name)).sort()).toEqual([
      expect.stringMatching(/^111111111111/),
      'mine.json.v1-backup',
      expect.stringMatching(/^settings/),
    ]);
  });

  it('is not chosen while osu! says nothing, unless it has no link', async () => {
    await makeSongs(true);
    await rm(settingsFile('app-settings.json'));
    await makeOsu('threw');
    const { libraryLocation } = await start();
    goOn('threw');
    expect((await libraryLocation.checkUse(chosen)).problem).toBe('unknownOsu');
    await expect(libraryLocation.use(chosen)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await rm(path.join(chosen, 'songs'));
    await mkdir(path.join(chosen, 'songs'));
    expect((await libraryLocation.checkUse(chosen)).problem).toBeNull();
  });

  it('asks for the Songs folder of osu! stable when it is not where osu! is', async () => {
    const songs = await makeSongs(true);
    await makeOsu('yes');
    await rm(path.join(nas(), 'osu!', 'Songs'));
    const app = await start();
    const found = await app.libraryLocation.problem();
    expect(found).toEqual({ kind: 'unknownOsu', folder: songs, why: 'songs', open: false });
    expect(await imports(app, songs)).toBe(false);
  });
});

describe('a drive that does not answer', () => {
  it.each(['UNKNOWN', 'ENOENT'])(
    'holds up nothing when the library is on it (%s)',
    async (code) => {
      chosen = path.join(root, 'nas', 'share', 'deep', 'folder', 'library');
      await choose();
      Object.assign(drive, { dead: path.join(root, 'nas'), code });
      const { libraryLocation } = await start();
      drive.asked = 0;
      expect(await libraryLocation.problem()).toEqual({ kind: 'missing', folder: chosen });
      // Whether the folder is there, and nothing about osu!.
      expect(drive.asked).toBeLessThanOrEqual(2);
    },
  );

  it(
    'delays the start by no more than a limit when osu! is on it',
    { timeout: 30_000 },
    async () => {
      await makeLibrary(chosen);
      await choose();
      const nas = path.join(root, 'nas');
      const stable = {
        mode: 'manual',
        path: path.join(nas, 'osu!'),
        songsPath: path.join(nas, 'S'),
      };
      await writeFile(
        settingsFile('local-sources.json'),
        JSON.stringify({ version: 1, stable, lazer: { mode: 'auto' } }),
      );
      Object.assign(drive, { dead: nas, code: null });
      const { libraryLocation } = await start();
      expect(libraryLocation.path).toBe(chosen);
      expect(await libraryLocation.problem()).toBeNull();
      // A few questions, not one after another for each folder of the library.
      expect(drive.asked).toBeLessThanOrEqual(12);
    },
  );
});

describe('a folder of the library that is a link to a drive that is not there', () => {
  it('opens the default library with the notice, until the drive is back', async () => {
    const usb = path.join(root, 'usb');
    await mkdir(usb);
    await makeLibrary(chosen);
    await rename(path.join(chosen, 'songs'), path.join(usb, 'songs'));
    await symlink(path.join(usb, 'songs'), path.join(chosen, 'songs'), 'junction');
    await choose();
    await rename(usb, path.join(root, 'unplugged'));
    const { library, libraryLocation } = await start();
    expect(await libraryLocation.location()).toMatchObject({
      isDefault: true,
      problem: { kind: 'missing', folder: path.join(chosen, 'songs') },
    });
    await expect(libraryLocation.openChosen()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await rename(path.join(root, 'unplugged'), usb);
    expect(await libraryLocation.openChosen()).toMatchObject({ path: chosen, problem: null });
    expect(await library.listBeatmapSets()).toHaveLength(1);
  });

  it('says so when it is the default library, which nothing can stand in for', async () => {
    const library = path.join(root, 'library');
    await makeLibrary(library);
    await rm(path.join(library, 'songs'), { recursive: true });
    await symlink(path.join(root, 'usb', 'songs'), path.join(library, 'songs'), 'junction');
    await expect(start()).rejects.toMatchObject({
      message: expect.stringMatching(/songs is a link to a place that is not there/),
    });
  });
});

it('a library inside osu! can be chosen again when the file that named it is damaged', async () => {
  const { root: osu } = await makeFakeStableInstall(autoStableFolder(home));
  chosen = path.join(osu, 'Mine');
  await makeLibrary(chosen);
  await choose();
  await writeFile(settingsFile('app-settings.json'), '');
  const { libraryLocation } = await start();
  expect((await libraryLocation.problem())?.kind).toBe('damaged');
  expect((await libraryLocation.checkUse(chosen)).problem).toBeNull();
  // Not one that writes among osu!'s own files.
  expect((await libraryLocation.checkUse(path.join(osu, 'Songs'))).problem).not.toBeNull();
  const problem = { kind: 'insideOsu', folder: chosen };
  expect(await libraryLocation.use(chosen)).toMatchObject({ path: chosen, problem });
  // With the file whole again, such a folder is refused as ever.
  const other = path.join(osu, 'Other');
  await makeLibrary(other);
  expect((await libraryLocation.checkUse(other)).problem).toBe('overlapsOsu');
});

it('names a link into an osu! folder, which no move can help', async () => {
  const { root: osu } = await makeFakeStableInstall(autoStableFolder(home));
  await mkdir(path.join(osu, 'My media'));
  const link = await linkedLibrary('assets', path.join(osu, 'My media'));
  const { libraryLocation } = await start();
  expect(await libraryLocation.problem()).toEqual({ kind: 'linkedOsu', folder: link });
  await expect(libraryLocation.openChosen()).rejects.toMatchObject({
    code: 'WRITE_FAILED',
    message: expect.stringContaining(link),
  });
  await rm(link);
  await mkdir(link);
  expect(await libraryLocation.openChosen()).toMatchObject({ path: chosen, problem: null });
});
