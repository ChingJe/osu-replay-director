import { mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { moveFolder } from '../../../test-support/move-folder.ts';
import type { LocalSourceMode } from '@ord/core';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { makeFakeStableInstall } from '../../../test-support/stable-install.ts';
import { ExportQueue } from '../src/export/queue.ts';
import { allOsuFolders, nodeDetectHost } from '../src/installs/detect.ts';
import type { DetectHost } from '../src/installs/detect.ts';
import { songsToRemember } from '../src/installs/known-songs.ts';
import { osuFoldersOf } from '../src/installs/osu-folders.ts';
import { LocalSources } from '../src/installs/sources.ts';
import { LibraryLocationService } from '../src/library/library-location.ts';
import { StyleLinkService } from '../src/style-folders/links.ts';
import { DraftStore } from '../src/style-packs/drafts.ts';
import {
  autoLazerFolder,
  autoStableFolder,
  makeTempRoot,
  openTestLibrary,
  removeTempRoot,
} from './helpers.ts';
import { comboManifest, writeStyleFiles } from './style-folder-helpers.ts';

let root: string;
let home: string;
let sources: LocalSources;

const makeSources = () =>
  new LocalSources({
    settingsFile: path.join(root, 'settings', 'local-sources.json'),
    cacheDir: path.join(root, 'cache'),
    helper: null,
    host: { ...nodeDetectHost(), env: {}, homedir: home, queryRegistry: async () => null },
  });

beforeEach(async () => {
  root = await makeTempRoot();
  home = path.join(root, 'home');
  sources = makeSources();
});
afterEach(async () => {
  await sources.close();
  await removeTempRoot(root);
});

async function makeLazer(folder: string): Promise<string> {
  await mkdir(path.join(folder, 'files'), { recursive: true });
  await writeFile(path.join(folder, 'client.realm'), 'x');
  return folder;
}

async function makeStable(folder: string): Promise<string> {
  return (await makeFakeStableInstall(folder)).root;
}

async function setSources(mode: LocalSourceMode): Promise<void> {
  if (mode !== 'manual') {
    for (const source of ['stable', 'lazer'] as const) await sources.configure({ source, mode });
  } else {
    const stable = await makeStable(path.join(root, 'other-stable'));
    const lazer = await makeLazer(path.join(root, 'other-lazer'));
    await sources.configure({ source: 'stable', mode, path: stable });
    await sources.configure({ source: 'lazer', mode, path: lazer });
  }
  await sources.idle();
}

describe('the folders of osu!', () => {
  for (const mode of ['auto', 'off', 'manual'] as const) {
    it(`are kept clear of by everything that writes, with the sources ${mode}`, async () => {
      const stable = await makeStable(autoStableFolder(home));
      const lazer = await makeLazer(autoLazerFolder(home));
      await setSources(mode);
      const { library } = await openTestLibrary(path.join(root, 'library'));
      const overlapsOsu = (folder: string) => sources.osuFolders.overlap(folder);
      const location = new LibraryLocationService({
        library,
        settingsFile: path.join(root, 'settings', 'app-settings.json'),
        defaultDir: path.join(root, 'library'),
        fixed: false,
        memory: { confirmed: [], passedOver: null },
        cacheDir: path.join(root, 'cache'),
        overlapsOsu,
        onSwitch: () => {},
        onProgress: () => {},
        warn: () => {},
      });
      const queue = await ExportQueue.open({
        file: path.join(root, 'settings', 'queue.json'),
        defaultFolder: path.join(root, 'videos'),
        tempFolder: path.join(root, 'temp'),
        describe: async () => ({ title: 'x', fileNameValues: {} as never }),
        overlapsOsu,
        ffmpeg: async () => ({ found: false }) as never,
        onChange: () => {},
        onProgress: () => {},
        wake: () => {},
      });
      for (const osu of [stable, lazer]) {
        const before = await readdir(osu);
        const target = path.join(osu, 'Mine');
        expect((await location.checkMove(target)).problem).toBe('overlapsOsu');
        await expect(location.move(target)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        const job = sampleExportJob();
        job.output.folder = target;
        await expect(queue.enqueue(job)).rejects.toThrow(/inside an osu! folder/);
        await expect(sources.osuFolders.refuse(path.join(target, 'a.png'))).rejects.toMatchObject({
          code: 'WRITE_FAILED',
          message: expect.stringContaining('inside an osu! folder'),
        });
        expect(await readdir(osu)).toEqual(before);
      }
      await expect(sources.osuFolders.refuse(path.join(home, 'a.png'))).resolves.toBeUndefined();
      expect(await sources.osuFolders.overlap(home)).toBe(true);
      await queue.close();
    });
  }

  it('refuses an existing library inside osu! with the source off', async () => {
    const stable = await makeStable(autoStableFolder(home));
    await setSources('off');
    const inside = path.join(stable, 'Library');
    await openTestLibrary(inside);
    const { library } = await openTestLibrary(path.join(root, 'library'));
    const location = new LibraryLocationService({
      library,
      settingsFile: path.join(root, 'settings', 'app-settings.json'),
      defaultDir: path.join(root, 'library'),
      fixed: false,
      memory: { confirmed: [], passedOver: null },
      cacheDir: path.join(root, 'cache'),
      overlapsOsu: (folder) => sources.osuFolders.overlap(folder),
      onSwitch: () => {},
      onProgress: () => {},
      warn: () => {},
    });
    expect((await location.checkUse(inside)).problem).toBe('overlapsOsu');
    await expect(location.use(inside)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('are known by their files where neither the settings nor detection names them', async () => {
    const stable = await makeStable(path.join(root, 'games', 'second osu'));
    const lazer = await makeLazer(path.join(root, 'games', 'lazer data'));
    await setSources('off');
    expect(await sources.osuFolders.contain(path.join(stable, 'Skins', 'new', 'a.png'))).toBe(true);
    expect(await sources.osuFolders.contain(lazer)).toBe(true);
    const songs = path.join(root, 'music');
    await mkdir(path.join(songs, 'Songs'), { recursive: true });
    expect(await sources.osuFolders.contain(path.join(songs, 'a.png'))).toBe(false);
    expect(await sources.osuFolders.contain(path.join(root, 'games', 'a.png'))).toBe(false);
  });

  it.each(['off', 'auto'] as const)(
    'include a Songs folder named by hand after the source is set to %s',
    async (mode) => {
      const songs = path.join(root, 'disk2', 'Beatmaps');
      await mkdir(path.join(songs, '1 a - b'), { recursive: true });
      const stable = await makeStable(path.join(root, 'games', 'osu!'));
      const manual = { source: 'stable', mode: 'manual', path: stable, songsPath: songs } as const;
      await sources.configure(manual);
      await sources.configure({ source: 'stable', mode });
      await sources.idle();
      const target = path.join(songs, 'osu-replay-director');
      expect(await sources.osuFolders.overlap(target)).toBe(true);
      expect(sources.statuses()[0]).toMatchObject({ mode, path: null, songsPath: null });
    },
  );

  describe('with the Songs folder of a stable that is no longer chosen', () => {
    let songs: string;
    let first: string;
    const file = () => path.join(root, 'settings', 'local-sources.json');
    const saved = async () =>
      JSON.parse(await readFile(file(), 'utf8')) as { knownSongs?: string[] };
    const choose = async (folder: string, songsPath?: string): Promise<void> => {
      const choice = { source: 'stable', mode: 'manual', path: folder } as const;
      await sources.configure(songsPath === undefined ? choice : { ...choice, songsPath });
    };
    const later = (settings = file()) =>
      osuFoldersOf(path.dirname(settings), false).contain(path.join(songs, 'Videos', 'a.mp4'));

    beforeEach(async () => {
      first = await makeStable(path.join(root, 'games', 'first'));
      songs = path.join(root, 'disk2', 'Beatmaps');
      await mkdir(path.dirname(songs));
      await moveFolder(path.join(first, 'Songs'), songs);
    });

    it('keep it, and that of every one before it, also after a restart', async () => {
      const second = await makeStable(path.join(root, 'games', 'second'));
      const others = path.join(root, 'disk3', 'Beatmaps');
      await mkdir(path.dirname(others));
      await moveFolder(path.join(second, 'Songs'), others);
      const third = await makeStable(path.join(root, 'games', 'third'));
      await choose(first, songs);
      await sources.idle();
      await choose(second, `${others}${path.sep}`);
      await choose(third);
      await sources.idle();
      for (const folder of [songs, others]) {
        expect(await sources.osuFolders.overlap(path.join(folder, 'Videos'))).toBe(true);
        await expect(sources.osuFolders.refuse(path.join(folder, 'a.mp4'))).rejects.toMatchObject({
          code: 'WRITE_FAILED',
        });
      }
      expect(await later()).toBe(true);
      expect((await saved()).knownSongs).toEqual(expect.arrayContaining([songs, others]));
      expect(JSON.stringify(sources.statuses())).not.toContain('disk2');
    });

    it('keep one that a version before this one had chosen, before it was read', async () => {
      await mkdir(path.dirname(file()), { recursive: true });
      const stable = { mode: 'off', path: first, songsPath: songs };
      await writeFile(file(), JSON.stringify({ version: 1, stable, lazer: { mode: 'off' } }));
      await choose(await makeStable(path.join(root, 'games', 'second')));
      expect(await sources.osuFolders.contain(path.join(songs, 'a.mp4'))).toBe(true);
    });

    it('keep the place a link in the osu! folder led to', async () => {
      await symlink(songs, path.join(first, 'Songs'), 'junction');
      await choose(first);
      await sources.idle();
      await choose(await makeStable(path.join(root, 'games', 'second')));
      expect(await sources.osuFolders.contain(path.join(songs, 'a.mp4'))).toBe(true);
      const link = path.join(root, 'link');
      await symlink(songs, link, 'junction');
      expect(await sources.osuFolders.contain(path.join(link, 'a.mp4'))).toBe(true);
    });

    it('let one go that is not there any more, or was named by mistake', async () => {
      const videos = path.join(root, 'videos');
      await mkdir(path.join(videos, 'holiday'), { recursive: true });
      await choose(first, videos);
      await choose(first, songs);
      await sources.idle();
      await choose(await makeStable(path.join(root, 'games', 'second')));
      expect(await sources.osuFolders.contain(path.join(videos, 'a.mp4'))).toBe(false);
      await moveFolder(songs, path.join(root, 'moved'));
      expect(await sources.osuFolders.contain(path.join(songs, 'a.mp4'))).toBe(false);
    });

    const beatmapIn = async (folder: string, name: string): Promise<void> => {
      await mkdir(path.join(folder, name), { recursive: true });
      await writeFile(path.join(folder, name, 'a.osu'), 'x');
    };

    it('let one go that was named by mistake though a beatmap is among its things', async () => {
      const stuff = path.join(root, 'stuff');
      await beatmapIn(stuff, '1 a - b');
      for (const name of ['holiday', 'work']) await mkdir(path.join(stuff, name));
      await choose(first, stuff);
      await sources.idle();
      await choose(first, songs);
      await sources.idle();
      const target = path.join(stuff, 'Videos', 'a.mp4');
      await expect(sources.osuFolders.refuse(target)).resolves.toBeUndefined();
      expect(await sources.osuFolders.overlap(path.dirname(target))).toBe(false);
      expect(await osuFoldersOf(path.dirname(file()), false).contain(target)).toBe(false);
    });

    it('let one go that was emptied and is used for other things', async () => {
      const second = await makeStable(path.join(root, 'games', 'second'));
      await choose(first, songs);
      await sources.idle();
      await choose(second);
      await expect(sources.osuFolders.refuse(path.join(songs, 'a.mp4'))).rejects.toMatchObject({
        code: 'WRITE_FAILED',
        message: expect.stringMatching(/found before/),
      });
      await expect(sources.osuFolders.refuse(path.join(songs, 'a.mp4'))).rejects.toThrow(songs);
      for (const name of await readdir(songs))
        await rm(path.join(songs, name), { recursive: true });
      expect(await later()).toBe(false);
      await mkdir(path.join(songs, 'holiday'));
      await beatmapIn(songs, 'one left');
      expect(await later()).toBe(false);
      await beatmapIn(songs, 'another');
      expect(await later()).toBe(true);
    });

    it('count links to files, and links that lead nowhere, as no beatmaps', async () => {
      const stuff = path.join(root, 'stuff');
      for (const name of ['holiday', 'work'])
        await mkdir(path.join(stuff, name), { recursive: true });
      await beatmapIn(stuff, '1 a - b');
      await writeFile(path.join(root, 'a.txt'), 'x');
      for (const name of ['c', 'd', 'e']) {
        await symlink(path.join(root, 'a.txt'), path.join(stuff, name), 'junction');
        await symlink(path.join(root, 'nowhere'), path.join(stuff, `${name}2`), 'junction');
      }
      await mkdir(path.dirname(file()), { recursive: true });
      const off = { stable: { mode: 'off' }, lazer: { mode: 'off' } };
      await writeFile(file(), JSON.stringify({ version: 1, ...off, knownSongs: [stuff] }));
      expect(await sources.osuFolders.contain(path.join(stuff, 'a.mp4'))).toBe(false);
    });

    it('never remember the root of a drive', async () => {
      const holders = { library: undefined, personal: [] };
      expect(await songsToRemember(path.parse(root).root, holders)).toEqual([]);
      expect(await songsToRemember(songs, holders)).toEqual([songs]);
    });

    it.each(['', 'Desktop', 'Documents', 'Downloads'])(
      'never remember the home folder’s “%s”',
      async (name) => {
        const folder = path.join(home, name);
        await beatmapIn(folder, '1 a - b');
        const link = path.join(root, 'link');
        await symlink(folder, link, 'junction');
        await choose(first, link);
        await sources.idle();
        await choose(first, folder);
        await sources.idle();
        await choose(first, songs);
        await sources.idle();
        expect((await saved()).knownSongs ?? []).not.toContain(folder);
        expect(await sources.osuFolders.contain(path.join(folder, 'a.mp4'))).toBe(false);
      },
    );

    it('remember the one a scan found', async () => {
      await symlink(songs, path.join(first, 'Songs'), 'junction');
      await choose(first);
      await sources.idle();
      expect((await saved()).knownSongs).toEqual([songs]);
    });

    it.each([
      ['damaged', '{"half'],
      ['of a newer version', JSON.stringify({ version: 99, stable: { mode: 'auto' } })],
    ])('leave settings that are %s as they are when a scan finds one', async (_, text) => {
      await mkdir(path.dirname(file()), { recursive: true });
      await writeFile(file(), text);
      const auto = await makeStable(autoStableFolder(home));
      await rm(path.join(auto, 'Songs'), { recursive: true });
      await symlink(songs, path.join(auto, 'Songs'), 'junction');
      await sources.start();
      await sources.idle();
      expect(sources.listBeatmapSets('stable')).not.toEqual([]);
      expect(await readFile(file(), 'utf8')).toBe(text);
    });
  });

  it('are known by any two of the database, the program and Songs', async () => {
    const parts = { 'osu!.db': false, 'osu!.exe': false, Songs: true };
    const names = Object.keys(parts) as (keyof typeof parts)[];
    for (const missing of names) {
      const osu = path.join(root, 'games', `without ${missing}`);
      await mkdir(osu, { recursive: true });
      for (const name of names) {
        if (name === missing) continue;
        if (parts[name]) await mkdir(path.join(osu, name));
        else await writeFile(path.join(osu, name), 'x');
      }
      const skin = path.join(osu, 'Skins', 'a.png');
      expect(await sources.osuFolders.contain(skin), `without ${missing}`).toBe(true);
    }
    const { library } = await openTestLibrary(path.join(root, 'library'));
    expect(await sources.osuFolders.contain(library.dataDir())).toBe(false);
  });

  it('are found behind a link', async () => {
    const stable = await makeStable(autoStableFolder(home));
    await setSources('off');
    const link = path.join(root, 'link');
    await symlink(path.join(stable, 'Skins'), link, 'junction');
    expect(await sources.osuFolders.contain(path.join(link, 'new', 'a.png'))).toBe(true);
  });

  it('are found behind links to what is not there yet, one link after another', async () => {
    const stable = await makeStable(autoStableFolder(home));
    const link = path.join(root, 'cover.png');
    const second = path.join(root, 'second');
    await symlink(path.join(stable, 'Skins', 'cover.png'), link, 'junction');
    await symlink(link, second, 'junction');
    expect(await sources.osuFolders.contain(link)).toBe(true);
    expect(await sources.osuFolders.contain(path.join(second, 'new', 'a.png'))).toBe(true);
    const harmless = path.join(root, 'harmless');
    await symlink(path.join(root, 'elsewhere', 'a'), harmless, 'junction');
    expect(await sources.osuFolders.contain(harmless)).toBe(false);
  });

  it.skipIf(process.platform === 'win32')('are found behind a relative broken link', async () => {
    const stable = await makeStable(autoStableFolder(home));
    const real = path.join(root, 'real', 'deep');
    await mkdir(real, { recursive: true });
    await symlink(real, path.join(root, 'folder'));
    await symlink(path.relative(real, path.join(stable, 'a.png')), path.join(real, 'a.png'));
    expect(await sources.osuFolders.contain(path.join(root, 'folder', 'a.png'))).toBe(true);
  });

  it('do not hang on links that lead to each other', async () => {
    const [a, b] = [path.join(root, 'a'), path.join(root, 'b')];
    await symlink(b, a, 'junction');
    await symlink(a, b, 'junction');
    expect(await sources.osuFolders.contain(path.join(a, 'x.png'))).toBe(false);
  });

  it('are not written by a watched folder of a style', async () => {
    const stable = await makeStable(autoStableFolder(home));
    await setSources('off');
    const folder = path.join(stable, 'Skins', 'mine');
    await writeStyleFiles(folder, comboManifest(1));
    const links = new StyleLinkService({
      drafts: new DraftStore({ folder: () => path.join(root, 'drafts'), warn: () => {} }),
      emit: () => {},
      refuseWrite: (target) => sources.osuFolders.refuse(target),
      warn: () => {},
    });
    try {
      const outcome = await links.open(folder, 'combo');
      if (outcome.status !== 'linked') throw new Error(outcome.status);
      const style = path.join(folder, 'style.json');
      const own = '{ "edited": true }';
      await writeFile(style, own);
      await expect(links.useVersion(outcome.state.link, 1, true)).rejects.toMatchObject({
        code: 'WRITE_FAILED',
        message: expect.stringContaining('inside an osu! folder'),
      });
      expect(await readFile(style, 'utf8')).toBe(own);
    } finally {
      await links.close();
    }
  });
});

describe('allOsuFolders', () => {
  const HOME = 'C:\\Users\\me';
  function windows(
    files: readonly string[],
    folders: readonly string[],
    more: Partial<DetectHost> = {},
  ): DetectHost {
    return {
      platform: 'win32',
      env: {},
      homedir: HOME,
      kind: async (target) =>
        files.includes(target) ? 'file' : folders.includes(target) ? 'directory' : null,
      readText: async () => null,
      queryRegistry: async () => null,
      ...more,
    };
  }

  it('lists every stable found, not only the first, with the source off', async () => {
    const host = windows(['D:\\osu!\\osu!.db', `${HOME}\\AppData\\Local\\osu!\\osu!.db`], [], {
      queryRegistry: async () => '    (Default)    REG_SZ    "D:\\osu!\\osu!.exe" "%1"',
    });
    const found = await allOsuFolders({ stable: { mode: 'off' }, lazer: { mode: 'off' } }, host);
    expect(found).toEqual(
      expect.arrayContaining(['D:\\osu!', 'D:\\osu!\\Songs', `${HOME}\\AppData\\Local\\osu!`]),
    );
  });

  it('lists a Songs folder elsewhere, and both folders of a lazer whose data was moved', async () => {
    const lazer = `${HOME}\\AppData\\Roaming\\osu`;
    const host = windows(['D:\\osu!\\osu!.db', 'E:\\lazer\\client.realm'], ['E:\\lazer\\files'], {
      readText: async (file) =>
        file === `${lazer}\\storage.ini` ? 'FullPath = E:\\lazer\r\n' : null,
    });
    const found = await allOsuFolders(
      {
        stable: { mode: 'manual', path: 'D:\\osu!', songsPath: 'F:\\Songs' },
        lazer: { mode: 'off' },
      },
      host,
    );
    expect(found).toEqual(expect.arrayContaining(['D:\\osu!', 'F:\\Songs', lazer, 'E:\\lazer']));
  });
});
