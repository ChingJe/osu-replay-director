import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { moveFolder } from '../../../test-support/move-folder.ts';
import { makePng } from '../../../test-support/images.ts';
import { makeFakeStableInstall } from '../../../test-support/stable-install.ts';
import { dataPaths } from '../src/data-dir.ts';
import type { AppServices } from '../src/app-services.ts';
import { autoStableFolder, importBytes, makeTempRoot, removeTempRoot } from './helpers.ts';
import { LibraryRig, namesIn, oneSet } from './library-rig.ts';

const drive = vi.hoisted(() => ({
  dead: null as string | null,
  code: 'UNKNOWN',
  hangs: false,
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
        if (drive.hangs) return new Promise(() => {});
        return Promise.reject(Object.assign(new Error(drive.code), { code: drive.code }));
      };
      return [name, call];
    }),
  );
  return { ...actual, ...guarded, default: { ...actual, ...guarded } };
});

let rig: LibraryRig;
let root: string;
let home: string;
let services: AppServices | undefined;

beforeEach(async () => {
  root = await makeTempRoot();
  rig = new LibraryRig(root);
  home = rig.home;
});
afterEach(async () => {
  Object.assign(drive, { dead: null, code: 'UNKNOWN', hangs: false, asked: 0 });
  await services?.close();
  services = undefined;
  vi.unstubAllEnvs();
  await removeTempRoot(root);
});

/** Every link is confirmed. */
async function start(): Promise<AppServices> {
  services = await rig.start({ askLinks: async () => true });
  return services;
}

async function linkedLibrary(name: string, target: string): Promise<string> {
  await rig.makeLibrary();
  await rig.choose();
  return rig.link(name, target);
}

async function osuWithSongsElsewhere(folder: string): Promise<string> {
  const { root: stable } = await makeFakeStableInstall(folder);
  const songs = path.join(root, 'disk', 'Songs');
  await mkdir(path.dirname(songs));
  await moveFolder(path.join(stable, 'Songs'), songs);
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
    await expect(readFile(rig.settingsFile('local-sources.json'))).rejects.toThrow('ENOENT');
    await rm(link);
    await mkdir(link);
    expect(await local.configure(named)).toMatchObject({ mode: 'manual', path: osu });
    await local.idle();
    expect(await libraryLocation.problem()).toBeNull();
    expect(await importBytes(library, root, 'later.osz', oneSet)).toMatchObject({ ok: true });
  });

  it('gives a folder of the library back once its Songs no longer leads there', async () => {
    const osu = autoStableFolder(home);
    const songs = await osuWithSongsElsewhere(osu);
    await symlink(songs, path.join(osu, 'Songs'), 'junction');
    await linkedLibrary('songs', path.join(root, 'own'));
    await mkdir(path.join(root, 'own'));
    const { local, libraryLocation } = await start();
    await local.start();
    await local.idle();
    expect(await libraryLocation.problem()).toBeNull();
    const own = dataPaths(rig.chosen).songs;
    await importBytes(services!.library, root, 'later.osz', oneSet);
    await rm(path.join(osu, 'Songs'));
    await symlink(own, path.join(osu, 'Songs'), 'junction');
    await local.rescan();
    await local.idle();
    expect((await libraryLocation.problem(true))?.kind).toBe('writesOsu');
    await rm(path.join(osu, 'Songs'));
    await mkdir(path.join(osu, 'Songs'));
    expect(await libraryLocation.problem(true)).toBeNull();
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
    await moveFolder(path.join(root, 'not here yet'), osu);
    await symlink(songs, path.join(osu, 'Songs'), 'junction');
    const before = await namesIn(songs);
    await local.check();
    await local.idle();
    const problem = { kind: 'writesOsu', folder: link };
    expect(await libraryLocation.problem()).toEqual(problem);
    expect(rig.events).toContainEqual(['library.problemChanged', { problem }]);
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
    await expect(libraryLocation.refuseWrites(['projects', 'root'])).resolves.toBeUndefined();
    await expect(libraryLocation.refuseWrites(['songs'])).rejects.toThrow(link);

    expect(await libraryLocation.openChosen()).toMatchObject({
      isDefault: true,
      problem: { kind: 'osuData', folder: link },
    });
    expect(await importBytes(library, root, 'later.osz', oneSet)).toMatchObject({ ok: true });
    expect(await namesIn(songs)).toEqual(before);
    await rm(link);
    await mkdir(link);
    expect(await libraryLocation.openChosen()).toMatchObject({ path: rig.chosen, problem: null });
    expect(await importBytes(library, root, 'later.osz', oneSet)).toMatchObject({ ok: true });
  });

  it('is written past again once the link into it is a folder', async () => {
    const osu = autoStableFolder(home);
    const songs = await osuWithSongsElsewhere(path.join(root, 'not here yet'));
    const link = await linkedLibrary('songs', songs);
    const { local, library, libraryLocation } = await start();
    await mkdir(path.dirname(osu), { recursive: true });
    await moveFolder(path.join(root, 'not here yet'), osu);
    await symlink(songs, path.join(osu, 'Songs'), 'junction');
    await local.start();
    await local.idle();
    expect((await libraryLocation.problem(true))?.kind).toBe('writesOsu');
    await expect(libraryLocation.refuseWrites(['songs'])).rejects.toThrow(link);
    await rm(link);
    await mkdir(link);
    expect((await libraryLocation.problem())?.kind).toBe('writesOsu');
    expect(await libraryLocation.problem(true)).toBeNull();
    await expect(libraryLocation.refuseWrites(['songs'])).resolves.toBeUndefined();
    expect(await libraryLocation.openChosen()).toMatchObject({ path: rig.chosen, problem: null });
    expect(await importBytes(library, root, 'later.osz', oneSet)).toMatchObject({ ok: true });
  });
});

describe('the settings of the osu! folders that cannot be read at the start', () => {
  /** A folder in the place of the file: there, and not to be read. */
  const blockSettings = () => mkdir(rig.settingsFile('local-sources.json'), { recursive: true });

  it('leave the links of a library to the person, until they can', async () => {
    const osu = path.join(root, 'games', 'osu!');
    const songs = await osuWithSongsElsewhere(osu);
    const link = await linkedLibrary('songs', songs);
    await blockSettings();
    const askLinks = vi.fn(async () => false);
    services = await rig.start({ askLinks });
    const { libraryLocation } = services;
    expect(askLinks).toHaveBeenCalledOnce();
    expect(await libraryLocation.problem()).toEqual({ kind: 'unconfirmed', folder: link });
    await rm(rig.settingsFile('local-sources.json'), { recursive: true });
    const stable = { mode: 'manual', path: osu, songsPath: songs };
    await rig.writeSettings('local-sources.json', { stable, lazer: { mode: 'auto' } });
    await expect(libraryLocation.openChosen()).rejects.toMatchObject({
      code: 'WRITE_FAILED',
      message: expect.stringContaining('osu!’s own files'),
    });
    expect(await libraryLocation.problem()).toEqual({ kind: 'osuData', folder: link });
    expect(askLinks).toHaveBeenCalledOnce();
  });

  it('do not matter to a library without one', async () => {
    await rig.makeLibrary();
    await rig.choose();
    await blockSettings();
    const { libraryLocation } = await start();
    expect(await libraryLocation.location()).toMatchObject({ path: rig.chosen, problem: null });
  });
});

describe('an open library', () => {
  it('is written while osu! says nothing', async () => {
    const songs = path.join(root, 'disk', 'Songs');
    await mkdir(songs, { recursive: true });
    await linkedLibrary('songs', songs);
    const nas = path.join(root, 'nas');
    await makeFakeStableInstall(path.join(nas, 'osu!'));
    const stable = { mode: 'manual', path: path.join(nas, 'osu!') };
    await rig.writeSettings('local-sources.json', { stable, lazer: { mode: 'auto' } });
    const { library, libraryLocation } = await start();
    drive.dead = nas;
    await libraryLocation.osuFoldersChanged();
    expect(await libraryLocation.problem()).toBeNull();
    expect(await importBytes(library, root, 'later.osz', oneSet)).toMatchObject({ ok: true });
  });

  it('stays unwritten when the drive of osu! goes away again', async () => {
    const nas = path.join(root, 'nas');
    const songs = path.join(root, 'disk', 'Songs');
    await mkdir(songs, { recursive: true });
    const link = await linkedLibrary('songs', songs);
    const { local, libraryLocation } = await start();
    const { root: osu } = await makeFakeStableInstall(path.join(nas, 'osu!'));
    await rm(path.join(osu, 'Songs'), { recursive: true });
    await symlink(songs, path.join(osu, 'Songs'), 'junction');
    vi.spyOn(local.osuFolders, 'look').mockResolvedValueOnce({
      own: { folder: link, places: ['songs'] },
      inside: false,
      outward: [],
    });
    await libraryLocation.osuFoldersChanged();
    expect(await libraryLocation.problem()).toEqual({ kind: 'writesOsu', folder: link });
    await libraryLocation.osuFoldersChanged();
    expect(await libraryLocation.problem()).toEqual({ kind: 'writesOsu', folder: link });
    expect(await libraryLocation.problem(true)).toBeNull();
  });

  it('is only read while it is osu!’s, by what tidies as it reads too', async () => {
    const { root: osu } = await makeFakeStableInstall(autoStableFolder(home));
    const real = path.join(root, 'disk', 'library');
    await rig.makeLibrary(real);
    await symlink(real, rig.chosen, 'junction');
    await rig.choose();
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
    const songs = path.join(osu, 'Songs');
    await moveFolder(songs, `${songs} before`);
    await symlink(real, songs, 'junction');
    await libraryLocation.osuFoldersChanged();
    const held = { kind: 'writesOsu', folder: rig.chosen };
    expect(await libraryLocation.problem()).toEqual(held);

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

    await rm(songs);
    expect(await libraryLocation.problem(true)).toBeNull();
    await readAll();
    await settings.write('portable', {});
    const added = [...(await contents()).keys()].filter((name) => !before.has(name));
    expect(added.map((name) => path.basename(name)).sort()).toEqual([
      'mine.json.v1-backup',
      expect.stringMatching(/^settings/),
    ]);
    expect(await readFile(path.join(folders.projects, '111111111111.json'), 'utf-8')).toBe('{');
  });
});

describe('a drive that does not answer', () => {
  it.each(['UNKNOWN', 'ENOENT'])(
    'holds up nothing when the library is on it (%s)',
    async (code) => {
      rig.chosen = path.join(root, 'nas', 'share', 'deep', 'folder', 'library');
      await rig.choose();
      Object.assign(drive, { dead: path.join(root, 'nas'), code });
      const { libraryLocation } = await start();
      drive.asked = 0;
      expect(await libraryLocation.problem()).toEqual({ kind: 'missing', folder: rig.chosen });
      expect(drive.asked).toBeLessThanOrEqual(2);
    },
  );
});

describe('a folder of the library that is a link to a drive that is not there', () => {
  it('opens the default library with the notice, until the drive is back', async () => {
    const usb = path.join(root, 'usb');
    await mkdir(usb);
    await rig.makeLibrary();
    await moveFolder(path.join(rig.chosen, 'songs'), path.join(usb, 'songs'));
    await symlink(path.join(usb, 'songs'), path.join(rig.chosen, 'songs'), 'junction');
    await rig.choose();
    await moveFolder(usb, path.join(root, 'unplugged'));
    const { library, libraryLocation } = await start();
    expect(await libraryLocation.location()).toMatchObject({
      isDefault: true,
      problem: { kind: 'missing', folder: path.join(rig.chosen, 'songs') },
    });
    await expect(libraryLocation.openChosen()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await moveFolder(path.join(root, 'unplugged'), usb);
    expect(await libraryLocation.openChosen()).toMatchObject({ path: rig.chosen, problem: null });
    expect(await library.listBeatmapSets()).toHaveLength(1);
  });

  it('says so when it is the default library, which nothing can stand in for', async () => {
    const library = path.join(root, 'library');
    await rig.makeLibrary(library);
    await rm(path.join(library, 'songs'), { recursive: true });
    await symlink(path.join(root, 'usb', 'songs'), path.join(library, 'songs'), 'junction');
    await expect(start()).rejects.toMatchObject({
      message: expect.stringMatching(/songs is a link to a place that is not there/),
    });
  });
});

it('a library inside osu! can be rig.chosen again when the file that named it is damaged', async () => {
  const { root: osu } = await makeFakeStableInstall(autoStableFolder(home));
  rig.chosen = path.join(osu, 'Mine');
  await rig.makeLibrary();
  await rig.choose();
  await writeFile(rig.settingsFile('app-settings.json'), '');
  const { libraryLocation } = await start();
  expect((await libraryLocation.problem())?.kind).toBe('damaged');
  expect((await libraryLocation.checkUse(rig.chosen)).problem).toBeNull();
  expect((await libraryLocation.checkUse(path.join(osu, 'Songs'))).problem).not.toBeNull();
  const problem = { kind: 'insideOsu', folder: rig.chosen };
  expect(await libraryLocation.use(rig.chosen)).toMatchObject({ path: rig.chosen, problem });
  const other = path.join(osu, 'Other');
  await rig.makeLibrary(other);
  expect((await libraryLocation.checkUse(other)).problem).toBe('overlapsOsu');
});

it('opens with a link to a folder in osu! that is not osu!’s, once that is confirmed', async () => {
  const { root: osu } = await makeFakeStableInstall(autoStableFolder(home));
  await mkdir(path.join(osu, 'My media'));
  await linkedLibrary('assets', path.join(osu, 'My media'));
  const askLinks = vi.fn(async () => true);
  services = await rig.start({ askLinks });
  expect(askLinks).toHaveBeenCalledOnce();
  expect(await services.libraryLocation.location()).toMatchObject({
    path: rig.chosen,
    problem: null,
  });
});

describe('a damaged file of the osu! folders', () => {
  const again = { code: 'WRITE_FAILED', message: expect.stringContaining('again in the settings') };
  const file = () => rig.settingsFile('local-sources.json');
  beforeEach(async () => {
    await mkdir(path.dirname(file()), { recursive: true });
    await writeFile(file(), '{"half');
  });

  it('keeps the library where it is until each osu! was chosen again, after a restart too', async () => {
    await rig.makeLibrary();
    let { local, libraryLocation } = await start();
    const refused = async () => {
      const target = path.join(root, 'moved');
      expect(await libraryLocation.checkMove(target)).toMatchObject({ problem: 'chooseOsu' });
      await expect(libraryLocation.move(target)).rejects.toMatchObject(again);
      const use = await libraryLocation.checkUse(rig.chosen);
      expect(use).toMatchObject({ problem: 'chooseOsu' });
      await expect(libraryLocation.use(rig.chosen)).rejects.toThrow('again in the settings');
      await expect(local.osuFolders.refuseNewFolder()).rejects.toMatchObject(again);
    };
    const marked = async () =>
      (await local.currentStatuses()).filter((each) => each.chooseAgain).map((each) => each.source);
    await refused();
    expect(await marked()).toEqual(['stable', 'lazer']);
    await local.configure({ source: 'lazer', mode: 'off' });
    expect(await marked()).toEqual(['stable']);
    await refused();
    await services!.close();
    ({ local, libraryLocation } = await start());
    expect(await marked()).toEqual(['stable']);
    await refused();
    await local.configure({ source: 'stable', mode: 'auto' });
    expect(await marked()).toEqual([]);
    expect(await readFile(file(), 'utf8')).not.toContain('chooseAgain');
    await libraryLocation.use(rig.chosen);
    expect(libraryLocation.path).toBe(rig.chosen);
  });

  it('keeps a cache folder from being taken that was not used before', async () => {
    const cacheDir = path.join(root, 'new cache');
    const fixed = { cacheDir, cacheDirFixed: true };
    await expect(rig.start(fixed)).rejects.toThrow(/ORD_CACHE_DIR.*again in the settings/);
    await expect(readdir(cacheDir)).rejects.toThrow('ENOENT');
    await mkdir(path.join(cacheDir, 'local'), { recursive: true });
    services = await rig.start(fixed);
  });
});

describe('a Songs folder that was found before', () => {
  const beatmap = async (folder: string): Promise<void> => {
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'a.osu'), 'x');
  };
  const known = (folder: string) =>
    rig.writeSettings('local-sources.json', {
      stable: { mode: 'off' },
      lazer: { mode: 'off' },
      knownSongs: [folder],
    });

  it('leaves the library alone that is in it, or moves in it, when it was named by mistake', async () => {
    const stuff = path.join(root, 'stuff');
    rig.chosen = path.join(stuff, 'mine');
    await rig.makeLibrary();
    await rig.choose();
    await beatmap(path.join(stuff, '1 a - b'));
    await mkdir(path.join(stuff, 'holiday'));
    await known(stuff);
    const { library, libraryLocation } = await start();
    expect(await libraryLocation.problem(true)).toBeNull();
    expect(await importBytes(library, root, 'later.osz', oneSet)).toMatchObject({ ok: true });
    const next = path.join(stuff, 'next');
    expect((await libraryLocation.checkMove(next)).problem).toBeNull();
    await libraryLocation.move(next);
    expect(await libraryLocation.problem(true)).toBeNull();
  });

  it('leaves the library alone that is that very folder', async () => {
    await rig.makeLibrary();
    await rig.choose();
    await known(rig.chosen);
    const { library, libraryLocation } = await start();
    expect(await libraryLocation.problem(true)).toBeNull();
    expect(await importBytes(library, root, 'later.osz', oneSet)).toMatchObject({ ok: true });
  });

  it('is named where the library cannot go', async () => {
    const songs = path.join(root, 'disk', 'Songs');
    await beatmap(path.join(songs, '1 a - b'));
    await rig.makeLibrary(path.join(songs, 'old'));
    await beatmap(path.join(songs, '2 a - b'));
    await known(songs);
    const { libraryLocation } = await start();
    const target = path.join(songs, 'new');
    const found = { problem: 'knownSongs', place: songs };
    expect(await libraryLocation.checkMove(target)).toMatchObject(found);
    await expect(libraryLocation.move(target)).rejects.toThrow(songs);
    expect(await libraryLocation.checkUse(path.join(songs, 'old'))).toMatchObject(found);
    await expect(libraryLocation.use(path.join(songs, 'old'))).rejects.toThrow(songs);
  });

  it('keeps nothing waiting that is written elsewhere, and counts when it does not answer', async () => {
    const songs = path.join(root, 'disk', 'Songs');
    await beatmap(path.join(songs, '1 a - b'));
    await known(songs);
    const { local } = await start();
    await local.start();
    await local.idle();
    Object.assign(drive, { dead: songs, hangs: true, asked: 0 });
    const folders = local.osuFolders;
    expect(await folders.contain(path.join(root, 'elsewhere', 'a.mp4'))).toBe(false);
    expect(await folders.overlap(path.join(root, 'elsewhere'))).toBe(false);
    expect(drive.asked).toBe(0);
    drive.hangs = false;
    expect(await folders.contain(path.join(songs, 'a.mp4'))).toBe(true);
    drive.code = 'ENOENT';
    expect(await folders.contain(path.join(songs, 'a.mp4'))).toBe(false);
  });

  it('counts as one when a folder in it does not answer in time', async () => {
    const songs = path.join(root, 'disk', 'Songs');
    await mkdir(path.join(songs, '1 a - b'), { recursive: true });
    await known(songs);
    const { local } = await start();
    const target = path.join(songs, 'a.mp4');
    expect(await local.osuFolders.contain(target)).toBe(false);
    Object.assign(drive, { dead: path.join(songs, '1 a - b'), hangs: true });
    expect(await local.osuFolders.contain(target)).toBe(true);
  });

  it('is no reason against another osu!, though the library writes there', async () => {
    const songs = path.join(root, 'disk', 'Songs');
    await mkdir(songs, { recursive: true });
    await linkedLibrary('songs', songs);
    await known(songs);
    const osu = path.join(root, 'games', 'osu!');
    await makeFakeStableInstall(osu);
    const { local, libraryLocation } = await start();
    expect(libraryLocation.path).toBe(rig.chosen);
    await beatmap(path.join(songs, '1 a - b'));
    expect((await libraryLocation.problem(true))?.kind).toBe('writesOsu');
    const named = { source: 'stable', mode: 'manual', path: osu } as const;
    expect(await local.configure(named)).toMatchObject({ mode: 'manual', path: osu });
  });

  it('is not remembered while the library writes there', async () => {
    const osu = autoStableFolder(home);
    const { root: stable } = await makeFakeStableInstall(osu);
    await rig.makeLibrary();
    await rig.choose();
    const own = dataPaths(rig.chosen).songs;
    const { local, libraryLocation } = await start();
    await local.start();
    await local.idle();
    await moveFolder(path.join(stable, 'Songs'), path.join(root, 'aside'));
    // It lists the folders set aside, without which Songs would count as missing.
    await rm(path.join(stable, 'osu!.db'));
    await symlink(own, path.join(stable, 'Songs'), 'junction');
    await local.rescan();
    await local.idle();
    expect(local.listBeatmapSets('stable')).toHaveLength(1);
    await rm(path.join(stable, 'Songs'));
    await mkdir(path.join(stable, 'Songs'));
    await local.rescan();
    await local.idle();
    expect(await libraryLocation.problem(true)).toBeNull();
    await expect(readFile(rig.settingsFile('local-sources.json'))).rejects.toThrow('ENOENT');
  });

  it('is named where a link of the library leads into it', async () => {
    const songs = path.join(root, 'disk', 'Songs');
    await beatmap(path.join(songs, '1 a - b'));
    const folder = await linkedLibrary('songs', songs);
    await known(songs);
    const { libraryLocation } = await start();
    expect(await libraryLocation.problem()).toEqual({ kind: 'osuData', folder, songs });
  });
});
