import { existsSync } from 'node:fs';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { snapshotTree } from '../../../test-support/stable-install.ts';
import { nodeDetectHost } from '../src/installs/detect.ts';
import { worthAsking } from '../src/installs/known-songs.ts';
import { OsuFolders } from '../src/installs/osu-folders.ts';
import { defaultLocalSourceSettings } from '../src/installs/settings.ts';
import type { LibraryLocationService } from '../src/library/library-location.ts';
import type { LibraryService } from '../src/library/library.ts';
import { importBytes, makeTempRoot, openTestLibrary, removeTempRoot } from './helpers.ts';
import { moveService } from './library-move-rig.ts';
import { oneSet } from './library-rig.ts';

/** Drives that do not answer, and which paths on them were asked. */
const drive = vi.hoisted(() => ({
  dead: [] as string[],
  asked: [] as string[],
  calls: ['stat', 'lstat', 'realpath', 'readdir', 'readlink'],
  release: [] as (() => void)[],
  /** What its calls fail with; null: they do not answer. */
  code: null as string | null,
}));
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  type Call = (target: unknown, ...rest: unknown[]) => Promise<unknown>;
  const guard = (name: 'stat' | 'lstat' | 'realpath' | 'readdir' | 'readlink') => {
    const call: Call = async (target, ...rest) => {
      const at = String(target);
      if (drive.calls.includes(name) && drive.dead.some((folder) => at.startsWith(folder))) {
        drive.asked.push(at);
        if (drive.code !== null) throw Object.assign(new Error(drive.code), { code: drive.code });
        await new Promise<void>((resolve) => drive.release.push(resolve));
      }
      return (actual[name] as unknown as Call)(target, ...rest);
    };
    return [name, call] as const;
  };
  const names = ['stat', 'lstat', 'realpath', 'readdir', 'readlink'] as const;
  const guarded = Object.fromEntries(names.map(guard));
  return { ...actual, ...guarded, default: { ...actual, ...guarded } };
});

let root: string;
let library: LibraryService;
const folder = () => path.join(root, 'library');
const target = () => path.join(root, 'new');
const theirs = () => path.join(folder(), 'songs', 'theirs');

function remembering(knownSongs: string[]): LibraryLocationService {
  const host = {
    ...nodeDetectHost(),
    env: {},
    homedir: path.join(root, 'home'),
    queryRegistry: async () => null,
  };
  const osu = new OsuFolders(host, async () => ({
    settings: { ...defaultLocalSourceSettings(), knownSongs },
  }));
  return moveService(
    { library, settingsFile: path.join(root, 'settings', 'a.json'), defaultDir: folder() },
    {
      overlapsOsu: (place) => osu.overlap(place),
      knownSongsAt: (place) => osu.knownSongsAt(place),
      osuFolderIn: (...asked) => osu.foundIn(...asked),
    },
  );
}

function onDeadDrive(...names: string[]): string[] {
  const nas = path.join(root, 'nas');
  drive.dead.push(nas);
  return names.map((name) => path.join(nas, name));
}

async function putSongs(songs: string): Promise<void> {
  for (const name of ['1 a - b', '2 a - b']) {
    await mkdir(path.join(songs, name), { recursive: true });
    await writeFile(path.join(songs, name, 'a.osu'), 'x');
  }
}

beforeEach(async () => {
  root = await makeTempRoot();
  ({ library } = await openTestLibrary(folder()));
  await importBytes(library, root, 'mine.osz', oneSet);
});
afterEach(async () => {
  Object.assign(drive, {
    dead: [],
    code: null,
    calls: ['stat', 'lstat', 'realpath', 'readdir', 'readlink'],
  });
  drive.asked = [];
  for (const resolve of drive.release.splice(0)) resolve();
  await removeTempRoot(root);
});

describe('the Songs folders found before, when the library moves', () => {
  it('are not asked where they lead while no folder of the library can be one', async () => {
    await mkdir(path.join(folder(), 'songs', 'mine', 'sb', 'deep'), { recursive: true });
    await writeFile(path.join(folder(), 'songs', 'mine', 'sb', 'deep', 'a.png'), 'x');
    const location = remembering(onDeadDrive('Songs'));
    expect((await location.checkMove(target())).problem).toBeNull();
    expect(await location.move(target())).toMatchObject({ path: target() });
    expect(drive.asked).toEqual([]);
  });

  it('are found through a link into the library, whatever waits behind it', async () => {
    await putSongs(theirs());
    const link = path.join(root, 'elsewhere');
    await symlink(theirs(), link, 'junction');
    const dead = onDeadDrive('Songs', 'Old');
    const found = { problem: 'holdsOsu', place: theirs() };
    expect(await remembering([link, ...dead]).checkMove(target())).toMatchObject(found);
  }, 15_000);

  const isKept = async (location: LibraryLocationService, place: string): Promise<void> => {
    const before = await snapshotTree(folder());
    expect(await location.checkMove(target())).toMatchObject({ problem: 'songsNoAnswer', place });
    await expect(location.move(target())).rejects.toMatchObject({
      code: 'FOLDER_UNREACHABLE',
      message: expect.stringContaining(place),
    });
    expect(await snapshotTree(folder())).toEqual(before);
    expect(existsSync(target())).toBe(false);
  };

  it('keep the library where it is while one is a link on a drive that is slow to answer', async () => {
    await putSongs(theirs());
    const [link] = onDeadDrive('Songs') as [string];
    await mkdir(path.dirname(link));
    await symlink(theirs(), link, 'junction');
    const location = remembering([link]);
    await isKept(location, link);
    // It wakes, and the next try knows.
    drive.dead = [];
    for (const resolve of drive.release.splice(0)) resolve();
    const found = { problem: 'holdsOsu', place: theirs() };
    expect(await location.checkMove(target())).toMatchObject(found);
  }, 15_000);

  it('keep it while others hold up one that would answer, and name the first of those', async () => {
    await putSongs(theirs());
    const link = path.join(root, 'elsewhere');
    await symlink(theirs(), link, 'junction');
    const dead = onDeadDrive('a', 'b', 'c');
    await isKept(remembering([...dead, link]), dead[0]!);
    await isKept(remembering([link, ...dead]), dead[0]!);
    expect(new Set(drive.asked)).toEqual(new Set(dead.slice(0, 1)));
    expect(drive.asked).toHaveLength(1);
  }, 15_000);

  it('keep it while the drive of one cannot be reached, but not when the drive does not tell', async () => {
    await putSongs(theirs());
    const [songs] = onDeadDrive('Songs') as [string];
    drive.code = 'EHOSTDOWN';
    await isKept(remembering([songs]), songs);
    drive.code = 'EISDIR';
    expect((await remembering([songs]).checkMove(target())).problem).toBeNull();
  });

  it('do not keep it when they are not there', async () => {
    await putSongs(theirs());
    const gone = path.join(root, 'gone', 'Songs');
    const location = remembering([gone, path.join(theirs(), 'gone')]);
    expect(await location.move(target())).toMatchObject({ path: target() });
  });
});

describe('the Songs folders worth asking', () => {
  const win = path.win32;

  it('are all but the library’s own folders and those that hold them', () => {
    const own = ['C:\\Games\\Lib\\songs', '\\\\nas\\media\\Lib\\skins'];
    const known = [
      'C:\\Games\\Lib\\songs',
      'c:\\games\\lib',
      'C:\\',
      '\\\\NAS\\media\\lib',
      'C:\\Games\\Lib\\songs\\theirs',
      'C:\\Games\\Lib2',
      'D:\\Games\\Lib\\songs',
      '\\\\nas\\other\\Lib',
      '\\\\nas\\media\\Songs',
    ];
    expect(worthAsking(own, known, win)).toEqual(known.slice(4));
  });

  it('are told apart by case where paths are', () => {
    const own = ['/data/Lib/songs'];
    const known = ['/data/Lib', '/data/lib', '/data/Lib/songs/theirs', '/mnt/nas/Songs'];
    expect(worthAsking(own, known, path.posix)).toEqual(known.slice(1));
  });
});
