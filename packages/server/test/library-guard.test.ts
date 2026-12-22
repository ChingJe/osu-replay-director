/**
 * The library and osu! while the application runs: osu! that is named or found then, settings that
 * cannot be read, drives and links that lead nowhere. Everything the application does with them is
 * wired as in the application (`createAppServices`).
 */
import { mkdir, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IpcEventName } from '@ord/core';
import { mediaWorkers } from '../../../test-support/media-workers.ts';
import { makeFakeStableInstall } from '../../../test-support/stable-install.ts';
import { until } from '../../../test-support/timing.ts';
import { createAppServices } from '../src/app-services.ts';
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
}));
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
        if (code === null) return new Promise(() => {});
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
    expect(() => libraryLocation.refuseWrites(['projects', 'root'])).not.toThrow();
    expect(() => libraryLocation.refuseWrites(['songs'])).toThrow(link);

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
    expect((await libraryLocation.problem())?.kind).toBe('writesOsu');
    await rm(link);
    await mkdir(link);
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
    const problem = { kind: 'unknownOsu', folder: link };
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
