import { mkdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
}));
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  type Call = (target: unknown, ...rest: unknown[]) => Promise<unknown>;
  const guard = (name: 'stat' | 'lstat' | 'realpath' | 'readdir' | 'readlink') => {
    const call: Call = async (target, ...rest) => {
      const at = String(target);
      if (drive.calls.includes(name) && drive.dead.some((folder) => at.startsWith(folder))) {
        drive.asked.push(at);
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
  Object.assign(drive, { dead: [], calls: ['stat', 'lstat', 'realpath', 'readdir', 'readlink'] });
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

  it('are found through a link into the library though another drive does not answer', async () => {
    await putSongs(theirs());
    const link = path.join(root, 'elsewhere');
    await symlink(theirs(), link, 'junction');
    const dead = onDeadDrive('Songs', 'Old');
    const found = { problem: 'holdsOsu', place: theirs() };
    expect(await remembering([...dead, link]).checkMove(target())).toMatchObject(found);
    await expect(remembering([...dead, link]).move(target())).rejects.toThrow(theirs());
    expect((await remembering(dead).checkMove(target())).problem).toBeNull();
  }, 15_000);

  it('are asked three at a time, and one that does not answer once only', async () => {
    await putSongs(theirs());
    const location = remembering(onDeadDrive('a', 'b', 'c', 'd', 'e'));
    for (let check = 0; check < 2; check++) {
      expect((await location.checkMove(target())).problem).toBeNull();
    }
    expect(drive.asked).toHaveLength(3);
  }, 15_000);

  it('count by their path in the library when they do not answer', async () => {
    await putSongs(theirs());
    const location = remembering([theirs()]);
    Object.assign(drive, { dead: [theirs()], calls: ['realpath'] });
    const found = { problem: 'holdsOsu', place: theirs() };
    expect(await location.checkMove(target())).toMatchObject(found);
    expect(drive.asked).toEqual([theirs()]);
  }, 15_000);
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
