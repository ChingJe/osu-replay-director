import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeFakeStableInstall, snapshotTree } from '../../../test-support/stable-install.ts';
import { moveFolder } from '../../../test-support/move-folder.ts';
import { nodeDetectHost } from '../src/installs/detect.ts';
import { LocalSources } from '../src/installs/sources.ts';
import { LibraryLocationService } from '../src/library/library-location.ts';
import { libraryPlaces } from '../src/installs/library-places.ts';
import { resolveLibraryDir } from '../src/library/library-entry.ts';
import type { LibraryService } from '../src/index.ts';
import {
  autoLazerFolder,
  autoStableFolder,
  importBytes,
  isCaseSensitiveDir,
  makeTempRoot,
  makeZip,
  openTestLibrary,
  removeTempRoot,
  sampleOsuFile,
} from './helpers.ts';

let root: string;
let home: string;
let settingsFile: string;
let defaultDir: string;
let sources: LocalSources;
let library: LibraryService;

beforeEach(async () => {
  root = await makeTempRoot();
  home = path.join(root, 'home');
  settingsFile = path.join(root, 'settings', 'app-settings.json');
  defaultDir = path.join(root, 'app', 'library');
  await mkdir(path.dirname(settingsFile));
  sources = new LocalSources({
    settingsFile: path.join(root, 'settings', 'local-sources.json'),
    cacheDir: path.join(root, 'cache'),
    helper: null,
    host: { ...nodeDetectHost(), env: {}, homedir: home, queryRegistry: async () => null },
  });
});
afterEach(async () => {
  await sources.close();
  await removeTempRoot(root);
});

const makeStable = async (folder: string) => (await makeFakeStableInstall(folder)).root;

async function makeLazer(folder: string): Promise<string> {
  await mkdir(path.join(folder, 'files', 'a', 'ab'), { recursive: true });
  await writeFile(path.join(folder, 'files', 'a', 'ab', 'abc'), 'x');
  await writeFile(path.join(folder, 'client.realm'), 'x');
  return folder;
}

const oneSet = makeZip([{ name: 'a.osu', data: sampleOsuFile() }]);

async function makeLibrary(folder: string): Promise<void> {
  await importBytes((await openTestLibrary(folder)).library, root, 'mine.osz', oneSet);
}

async function start(
  chosen?: string,
  mustChooseOsu?: () => Promise<boolean>,
): Promise<LibraryLocationService> {
  if (chosen !== undefined) {
    await writeFile(settingsFile, JSON.stringify({ version: 1, libraryDir: chosen }));
  }
  const lookForOsu = sources.osuFolders.look.bind(sources.osuFolders);
  const askLinks = async () => true;
  const base = {
    settingsFile,
    defaultDir,
    fixed: false,
    memory: { confirmed: [], passedOver: null },
    lookForOsu,
    askLinks,
    warn: () => {},
  };
  ({ library } = await openTestLibrary(await resolveLibraryDir(base)));
  return new LibraryLocationService({
    ...base,
    library,
    cacheDir: path.join(root, 'cache'),
    overlapsOsu: (folder) => sources.osuFolders.overlap(folder),
    osuFolderIn: (folder) => sources.osuFolders.foundIn(folder),
    ...(mustChooseOsu === undefined ? {} : { mustChooseOsu }),
    onSwitch: () => {},
    onProgress: () => {},
  });
}

const sets = async () => (await library.listBeatmapSets()).map((set) => set.id);

async function contents(folder: string): Promise<Record<string, string>> {
  const tree = Object.entries(await snapshotTree(folder));
  return Object.fromEntries(tree.map(([name, is]) => [name, is.endsWith(' dir') ? 'dir' : is]));
}

describe('a library inside an osu! folder', () => {
  const places: [string, () => Promise<string>, string[]][] = [
    ['the stable found', () => makeStable(autoStableFolder(home)), ['Mine']],
    ['the Songs of stable', () => makeStable(autoStableFolder(home)), ['Songs', 'Mine']],
    ['a second stable', () => makeStable(path.join(root, 'games', 'osu 2')), ['Mine']],
    ['the lazer found', () => makeLazer(autoLazerFolder(home)), ['Mine']],
  ];

  it.each(places)('opens with a notice and moves out, %s staying as it is', async (...place) => {
    const [, install, names] = place;
    const osu = await install();
    const before = await contents(osu);
    const inside = path.join(osu, ...names);
    await makeLibrary(inside);
    const location = await start(inside);
    const problem = { kind: 'insideOsu', folder: inside };
    expect(await location.location()).toMatchObject({ path: inside, problem });
    expect(await sets()).toEqual(['imported:mine']);
    expect((await location.checkUse(inside)).problem).toBe('same');
    expect((await location.checkMove(path.join(osu, 'Other'))).problem).toBe('overlapsOsu');
    expect(await location.openChosen()).toMatchObject({ path: inside, problem });

    const outside = path.join(root, 'moved');
    expect(await location.move(outside)).toMatchObject({ path: outside, problem: null });
    expect(await location.problem()).toBeNull();
    expect(await sets()).toEqual(['imported:mine']);
    expect(existsSync(inside)).toBe(false);
    expect(await contents(osu)).toEqual(before);
    const again = await start();
    expect(await again.location()).toMatchObject({ path: outside, problem: null });
  });

  it('can be the default folder, and is moved back to it by no reset then', async () => {
    const osu = await makeStable(path.join(root, 'games', 'osu!'));
    defaultDir = path.join(osu, 'app');
    await makeLibrary(defaultDir);
    const location = await start();
    const problem = { kind: 'insideOsu', folder: defaultDir };
    expect(await location.resetLocation()).toMatchObject({ path: defaultDir, problem });
  });

  it('is not moved while a folder of it is a link into osu!, and stays open', async () => {
    const osu = await makeStable(autoStableFolder(home));
    const inside = path.join(osu, 'Mine');
    await makeLibrary(inside);
    await mkdir(path.join(osu, 'My media'));
    await writeFile(path.join(osu, 'My media', 'a.png'), 'x');
    await symlink(path.join(osu, 'My media'), path.join(inside, 'assets'), 'junction');
    const location = await start(inside);
    expect(await location.problem()).toEqual({ kind: 'insideOsu', folder: inside });
    const before = await contents(osu);
    const outside = path.join(root, 'moved');
    expect(await location.checkMove(outside)).toMatchObject({
      problem: 'linkedFolder',
      place: path.join(inside, 'assets'),
    });
    await expect(location.move(outside)).rejects.toMatchObject({ code: 'WRITE_FAILED' });
    expect(await contents(osu)).toEqual(before);
    expect(existsSync(outside)).toBe(false);
  });
});

it('opens a library with a link to a folder of its own inside osu!', async () => {
  const osu = await makeStable(autoStableFolder(home));
  const chosen = path.join(root, 'mine');
  await makeLibrary(chosen);
  await mkdir(path.join(osu, 'My media'));
  await symlink(path.join(osu, 'My media'), path.join(chosen, 'assets'), 'junction');
  const location = await start(chosen);
  expect(await location.location()).toMatchObject({ path: chosen, problem: null });
});

describe('a library that would write among the files of osu!', () => {
  const link = async (chosen: string, name: string, target: string): Promise<string> => {
    await makeLibrary(chosen);
    const place = path.join(chosen, name);
    await rm(place, { recursive: true, force: true });
    await symlink(target, place, 'junction');
    return place;
  };
  const libraries: [string, (stable: string, lazer: string) => Promise<[string, string]>][] = [
    ['is the folder of stable', async (stable) => [stable, stable]],
    [
      'is the Songs of stable',
      async (stable) => [path.join(stable, 'Songs'), path.join(stable, 'Songs')],
    ],
    [
      'has its songs linked to Songs',
      async (stable) => {
        const chosen = path.join(root, 'mine');
        return [chosen, await link(chosen, 'songs', path.join(stable, 'Songs'))];
      },
    ],
    [
      'has a folder it makes later linked into Skins',
      async (stable) => {
        const chosen = path.join(root, 'mine');
        const target = path.join(stable, 'Skins', 'not yet');
        return [chosen, await link(chosen, 'style-drafts', target)];
      },
    ],
    [
      'has its replays linked to the files of lazer',
      async (_stable, lazer) => {
        const chosen = path.join(root, 'mine');
        return [chosen, await link(chosen, 'replays', path.join(lazer, 'files'))];
      },
    ],
    [
      'lies in osu! and has a link to Replays',
      async (stable) => {
        const chosen = path.join(stable, 'Mine');
        return [chosen, await link(chosen, 'replays', path.join(stable, 'Replays'))];
      },
    ],
  ];

  it.each(libraries)('is not opened when it %s: the default one is', async (_what, make) => {
    const stable = await makeStable(autoStableFolder(home));
    const lazer = await makeLazer(autoLazerFolder(home));
    const [chosen, folder] = await make(stable, lazer);
    const before = [await contents(stable), await contents(lazer)];
    const location = await start(chosen);
    const text = await readFile(settingsFile, 'utf8');
    expect(await location.location()).toMatchObject({
      path: defaultDir,
      problem: { kind: 'osuData', folder },
    });
    await importBytes(library, root, 'new.osz', oneSet);
    await expect(location.openChosen()).rejects.toMatchObject({
      code: 'WRITE_FAILED',
      message: expect.stringContaining(folder),
    });
    expect((await location.checkUse(chosen)).problem).not.toBeNull();
    expect([await contents(stable), await contents(lazer)]).toEqual(before);
    expect(await readFile(settingsFile, 'utf8')).toBe(text);
  });

  it('is opened by trying again once the link is a folder', async () => {
    const stable = await makeStable(autoStableFolder(home));
    const chosen = path.join(root, 'mine');
    const place = await link(chosen, 'songs', path.join(stable, 'Songs'));
    const location = await start(chosen);
    expect((await location.problem())?.kind).toBe('osuData');
    await rm(place);
    await mkdir(place);
    expect(await location.openChosen()).toMatchObject({ path: chosen, problem: null });
  });

  it('is known where Songs is named by hand, in the letter case of the file system', async () => {
    const stable = await makeStable(path.join(root, 'games', 'osu!'));
    const disk = path.join(root, 'disk');
    await moveFolder(path.join(stable, 'Songs'), path.join(root, 'songs before'));
    await mkdir(disk);
    const sensitive = await isCaseSensitiveDir(disk);
    const songs = path.join(disk, 'Songs');
    await moveFolder(path.join(root, 'songs before'), songs);
    const manual = { source: 'stable', mode: 'manual', path: stable, songsPath: songs } as const;
    await sources.configure(manual);
    await sources.idle();
    const { own } = await sources.osuFolders.look(await libraryPlaces(disk));
    expect(own?.folder ?? null).toEqual(sensitive ? null : path.join(disk, 'songs'));
  });

  it('is not opened as the default folder either: the start says why', async () => {
    const stable = await makeStable(autoStableFolder(home));
    const place = await link(defaultDir, 'songs', path.join(stable, 'Songs'));
    const before = await contents(stable);
    await expect(start()).rejects.toMatchObject({
      code: 'WRITE_FAILED',
      message: expect.stringContaining(place),
    });
    expect(await contents(stable)).toEqual(before);
  });
});

describe('a library with osu! in its folder', () => {
  let chosen: string;
  const outside = () => path.join(root, 'moved');
  const beatmapsIn = async (folder: string): Promise<string> => {
    for (const name of ['1 a - b', '2 a - b']) {
      await mkdir(path.join(folder, name), { recursive: true });
      await writeFile(path.join(folder, name, 'a.osu'), 'x');
    }
    return folder;
  };
  const nameSongs = async (songsPath: string): Promise<void> => {
    const osu = path.join(root, 'elsewhere', 'osu!');
    if (!existsSync(osu)) await makeStable(osu);
    await sources.configure({ source: 'stable', mode: 'manual', path: osu, songsPath });
    await sources.idle();
  };
  beforeEach(async () => {
    chosen = path.join(root, 'games');
    await makeLibrary(chosen);
  });

  const beside: [string, () => Promise<string>][] = [
    ['an osu! that is found', () => makeStable(path.join(chosen, 'osu!'))],
    ['an osu!lazer', () => makeLazer(path.join(chosen, 'lazer'))],
    ['a Songs folder nobody knows', () => beatmapsIn(path.join(chosen, 'old', 'maps'))],
    [
      'the Songs folder named by hand',
      async () => {
        const songs = await beatmapsIn(path.join(chosen, 'maps'));
        await nameSongs(songs);
        return songs;
      },
    ],
  ];
  it.each(beside)('is moved without %s, which stays as it is', async (_what, make) => {
    const theirs = await make();
    const before = await snapshotTree(theirs);
    const location = await start(chosen);
    expect((await location.checkMove(outside())).problem).toBeNull();
    await location.move(outside());
    expect(await snapshotTree(theirs)).toEqual(before);
    expect(await sets()).toEqual(['imported:mine']);
    expect(existsSync(path.join(chosen, 'songs'))).toBe(false);
  });

  const among: [string, () => Promise<string>][] = [
    [
      'its songs are the Songs of osu!',
      async () => {
        await nameSongs(path.join(chosen, 'songs'));
        return path.join(chosen, 'songs');
      },
    ],
    ['one of its folders holds osu!', () => makeStable(path.join(chosen, 'assets', 'osu!'))],
    [
      'one of its folders holds a Songs folder found before',
      async () => {
        const songs = await beatmapsIn(path.join(chosen, 'songs', 'theirs'));
        await nameSongs(songs);
        await nameSongs(path.join(root, 'elsewhere', 'osu!', 'Songs'));
        return songs;
      },
    ],
    [
      'osu! was installed into it',
      async () => {
        await writeFile(path.join(chosen, 'osu!.exe'), 'x');
        await writeFile(path.join(chosen, 'osu!.db'), 'x');
        return chosen;
      },
    ],
  ];
  it.each(among)('is not moved when %s', async (_what, make) => {
    const location = await start(chosen);
    const place = await make();
    const before = await contents(chosen);
    expect(await location.checkMove(outside())).toMatchObject({ problem: 'holdsOsu', place });
    await expect(location.move(outside())).rejects.toThrow(place);
    expect(await contents(chosen)).toEqual(before);
    expect(existsSync(outside())).toBe(false);
  });

  it('is not moved when osu! comes into one of its folders after the check', async () => {
    let checks = 0;
    const location = await start(chosen, async () => {
      if (++checks > 1) await makeStable(path.join(chosen, 'assets', 'osu!'));
      return false;
    });
    expect((await location.checkMove(outside())).problem).toBeNull();
    await expect(location.move(outside())).rejects.toThrow('osu!');
    expect(existsSync(outside())).toBe(false);
  });

  it('is moved with its own beatmaps, once taken for Songs', async () => {
    const knownSongs = [path.join(chosen, 'songs')];
    await writeFile(
      path.join(root, 'settings', 'local-sources.json'),
      JSON.stringify({ version: 1, stable: { mode: 'off' }, lazer: { mode: 'off' }, knownSongs }),
    );
    const location = await start(chosen);
    await location.move(outside());
    expect(await sets()).toHaveLength(1);
  });
});
