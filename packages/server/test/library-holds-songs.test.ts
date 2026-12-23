import { existsSync } from 'node:fs';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { snapshotTree } from '../../../test-support/stable-install.ts';
import { dataPaths } from '../src/data-dir.ts';
import { newWorkDir, parkedPath } from '../src/import/scratch.ts';
import { nodeDetectHost } from '../src/installs/detect.ts';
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
  release: [] as (() => void)[],
}));
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  type Call = (target: unknown, ...rest: unknown[]) => Promise<unknown>;
  const guard = (name: 'stat' | 'lstat' | 'realpath' | 'readdir' | 'readlink') => {
    const call: Call = async (target, ...rest) => {
      const at = String(target);
      if (drive.dead.some((folder) => at.startsWith(folder))) {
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
      osuFolderIn: (place) => osu.foundIn(place),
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
  drive.dead = [];
  drive.asked = [];
  for (const resolve of drive.release.splice(0)) resolve();
  await removeTempRoot(root);
});

describe('a library with a Songs folder of osu! in its folders', () => {
  const stays = async (known: string[]): Promise<void> => {
    const before = await snapshotTree(folder());
    const location = remembering(known);
    const found = { problem: 'holdsOsu', place: theirs() };
    expect(await location.checkMove(target())).toMatchObject(found);
    await expect(location.move(target())).rejects.toMatchObject({
      code: 'WRITE_FAILED',
      message: expect.stringContaining(
        `${theirs()} is, or looks like, a folder of osu!, so nothing was moved. Keep osu! in a folder of its own outside the library folder, then try again.`,
      ),
    });
    expect(await snapshotTree(folder())).toEqual(before);
    expect(existsSync(target())).toBe(false);
    expect(drive.asked).toEqual([]);
  };

  it('stays, and no drive is asked where a remembered folder leads', async () => {
    await putSongs(theirs());
    const [link, ...others] = onDeadDrive('Songs', 'a', 'b', 'c') as [string, ...string[]];
    await mkdir(path.dirname(link));
    await symlink(theirs(), link, 'junction');
    await stays([link]);
    await stays([...others, link]);
  });

  it('stays when a beatmap lies loose among the sets', async () => {
    await putSongs(theirs());
    await writeFile(path.join(theirs(), 'loose.osu'), 'x');
    await stays([]);
  });

  it('stays when most folders in it hold no beatmap', async () => {
    for (let i = 0; i < 60; i++) {
      const set = path.join(theirs(), String(i).padStart(2, '0'));
      await mkdir(set, { recursive: true });
      await writeFile(path.join(set, i < 28 ? 'a.osu' : 'a.txt'), 'x');
    }
    await stays([]);
  });
});

describe('a library of imported beatmaps', () => {
  it('moves without a question to the drives of the remembered folders', async () => {
    await mkdir(path.join(folder(), 'songs', 'mine', 'sb', 'deep'), { recursive: true });
    await writeFile(path.join(folder(), 'songs', 'mine', 'sb', 'deep', 'a.png'), 'x');
    const location = remembering(onDeadDrive('Songs'));
    expect((await location.checkMove(target())).problem).toBeNull();
    expect(await location.move(target())).toMatchObject({ path: target() });
    expect(drive.asked).toEqual([]);
  });

  it('moves with what an import that was cut short had set aside', async () => {
    const work = newWorkDir(dataPaths(folder()));
    const parked = parkedPath(work, 'songs', 'mine');
    await mkdir(parked, { recursive: true });
    await writeFile(path.join(parked, 'a.osu'), 'x');
    expect(await remembering([]).move(target())).toMatchObject({ path: target() });
    expect(existsSync(path.join(target(), path.relative(folder(), parked), 'a.osu'))).toBe(true);
  });
});
