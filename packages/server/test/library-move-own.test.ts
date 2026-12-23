import { existsSync } from 'node:fs';
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeFakeStableInstall, snapshotTree } from '../../../test-support/stable-install.ts';
import { spaceMargin } from '../src/fs/free-space.ts';
import { resolveLibraryDir } from '../src/library/library-entry.ts';
import { LibraryLocationService } from '../src/library/library-location.ts';
import type { LibraryLocationOptions, MoveStep } from '../src/library/library-location.ts';
import { readLibrarySettings } from '../src/library/library-setting.ts';
import type { LibraryService } from '../src/library/library.ts';
import { importBytes, makeTempRoot, openTestLibrary, removeTempRoot } from './helpers.ts';
import { oneSet } from './library-rig.ts';

let root: string;
let old: string;
let target: string;
let settingsFile: string;
let library: LibraryService;
const SET = path.join('songs', 'mine', 'a.osu');
const recordFile = () => path.join(path.dirname(settingsFile), 'library-move.json');

function service(options: Partial<LibraryLocationOptions> = {}): LibraryLocationService {
  return new LibraryLocationService({
    library,
    settingsFile,
    defaultDir: old,
    fixed: false,
    memory: { confirmed: [], passedOver: null },
    cacheDir: path.join(root, 'cache'),
    overlapsOsu: async () => false,
    onSwitch: () => {},
    onProgress: () => {},
    warn: () => {},
    ...options,
  });
}

/** What a start of the application does with the library. */
async function restart(): Promise<LibraryLocationService> {
  const memory = { confirmed: [], passedOver: null };
  const dir = await resolveLibraryDir({
    settingsFile,
    defaultDir: old,
    fixed: false,
    memory,
    warn: () => {},
  });
  ({ library } = await openTestLibrary(dir));
  const started = service();
  await started.removeLeftover();
  return started;
}

/** Runs a move that ends as the application would when it is killed at `step`. */
async function killedAt(
  step: MoveStep,
  act: () => Promise<void> = async () => {},
  which = 1,
): Promise<void> {
  let calls = 0;
  await new Promise<void>((resolve, reject) => {
    service({
      beforeStep: async (reached) => {
        if (reached !== step || ++calls !== which) return;
        await act();
        resolve();
        await new Promise(() => {});
      },
    })
      .move(target)
      .then(() => reject(new Error(`${step} was not reached`)), reject);
  });
}

const placeOfOld = async (): Promise<string[]> =>
  (await readdir(root)).filter((name) => name === 'old' || name.startsWith('old.ord-moved-'));

/** The text of every file in the old folder, wherever it is, and in the new one. */
async function everything(): Promise<string[]> {
  const texts: string[] = [];
  for (const folder of [...(await placeOfOld()), 'new']) {
    const names = await readdir(path.join(root, folder), { recursive: true }).catch(() => []);
    for (const name of names) {
      const file = path.join(root, folder, name);
      if ((await stat(file)).isFile()) texts.push(await readFile(file, 'latin1'));
    }
  }
  return texts;
}

beforeEach(async () => {
  root = await makeTempRoot();
  old = path.join(root, 'old');
  target = path.join(root, 'new');
  settingsFile = path.join(root, 'settings', 'app-settings.json');
  ({ library } = await openTestLibrary(old));
  await importBytes(library, root, 'mine.osz', oneSet);
  await writeFile(path.join(old, 'settings.json'), 'portable');
});
afterEach(() => removeTempRoot(root));

describe('things of the user in the library folder', () => {
  it('stay in the old folder byte for byte, osu! and links included, and are told once', async () => {
    const songs = path.join(old, 'games', 'deep', 'Songs');
    await makeFakeStableInstall(path.join(old, 'osu!'));
    await mkdir(path.join(songs, '1 a - b'), { recursive: true });
    await writeFile(path.join(songs, '1 a - b', 'a.osu'), 'theirs');
    await mkdir(path.join(root, 'elsewhere'));
    await writeFile(path.join(root, 'elsewhere', 'b.osu'), 'theirs too');
    await symlink(path.join(root, 'elsewhere'), path.join(old, 'link'), 'junction');
    await writeFile(path.join(old, 'notes.txt'), 'x'.repeat(5000));
    const theirs = async () => ({
      osu: await snapshotTree(path.join(old, 'osu!')),
      games: await snapshotTree(path.join(old, 'games')),
      elsewhere: await snapshotTree(path.join(root, 'elsewhere')),
    });
    const before = await theirs();
    const seen: boolean[] = [];
    const location = service({
      beforeStep: () => void seen.push(existsSync(path.join(old, 'osu!', 'osu!.db'))),
    });
    const { files, bytes, problem } = await location.checkMove(target);
    expect(problem).toBeNull();
    expect(bytes).toBeLessThan(5000);
    const enough = service({ freeSpace: async () => bytes + spaceMargin(bytes) });
    expect((await enough.checkMove(target)).problem).toBeNull();

    expect(await location.move(target)).toMatchObject({ path: target, files, bytes });
    expect(seen).not.toContain(false);
    expect(await theirs()).toEqual(before);
    expect((await readdir(old)).sort()).toEqual(['games', 'link', 'notes.txt', 'osu!']);
    expect(await readdir(target)).not.toContain('notes.txt');
    const told = await location.leftBehind(false);
    expect(told).toMatchObject([{ folder: old, count: 4 }]);
    expect(told[0]!.names).toHaveLength(3);
    expect(await location.leftBehind(true)).toEqual([]);
    expect(await (await restart()).leftBehind(false)).toEqual([]);
    expect(existsSync(recordFile())).toBe(false);
    expect((await readLibrarySettings(settingsFile)).movedFrom).toBeNull();

    // What stayed is no old library: the library moves on.
    expect((await service().move(path.join(root, 'third'))).problem).toBeNull();
    expect(existsSync(target)).toBe(false);
  });
});

const during: [MoveStep, number][] = [
  ['copy', 2],
  ['verify', 2],
  ['settings', 1],
  ['switch', 1],
  ['reopen', 1],
  ['remove', 1],
  ['remove', 2],
];

describe('a file that comes or changes during a move', () => {
  const folderNow = async () => path.join(root, (await placeOfOld())[0]!);
  const comes = async () => {
    const folder = path.join(await folderNow(), 'songs', 'late');
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'late.osu'), 'came late');
    await writeFile(path.join(await folderNow(), 'late.txt'), 'came late too');
  };
  const changes = async () => {
    await writeFile(path.join(await folderNow(), 'settings.json'), 'CHANGED!');
  };

  it.each(during)('is kept at the %s step (%i)', async (step, which) => {
    let calls = 0;
    const location = service({
      beforeStep: async (reached) => {
        if (reached !== step || ++calls !== which) return;
        await comes();
        await changes();
      },
    });
    await location.move(target).catch(() => {});
    const texts = await everything();
    expect(texts).toEqual(expect.arrayContaining(['CHANGED!', 'came late', 'came late too']));
    expect(await placeOfOld()).toEqual(['old']);
    const moved = library.dataDir() === target;
    expect(await library.listBeatmapSets()).toHaveLength(1);
    const names = (await location.leftBehind(false)).flatMap((left) => left.names);
    // All of `songs` when it came after that folder was removed.
    expect(names.some((name) => name.startsWith('songs'))).toBe(moved);
  });

  it.each(during)('is kept when the application ends at the %s step (%i)', async (step, which) => {
    await killedAt(
      step,
      async () => {
        await comes();
        await changes();
      },
      which,
    );
    const started = await restart();
    const texts = await everything();
    expect(texts).toEqual(expect.arrayContaining(['CHANGED!', 'came late', 'came late too']));
    expect(await library.listBeatmapSets()).toHaveLength(1);
    expect(await placeOfOld()).toEqual(['old']);
    if (library.dataDir() === target) {
      expect(existsSync(path.join(old, SET))).toBe(false);
      expect(await started.leftBehind(false)).toMatchObject([{ folder: old, count: 3 }]);
    }
  });

  it('is kept when it changed while the application was not running', async () => {
    await killedAt('reopen');
    await writeFile(path.join(await folderNow(), SET), 'edited');
    const started = await restart();
    expect(await readFile(path.join(old, SET), 'utf8')).toBe('edited');
    expect(await started.leftBehind(false)).toEqual([{ folder: old, names: [SET], count: 1 }]);
  });
});

it('keeps an old file that was not copied, though the library has one of its name', async () => {
  const name = path.join('songs', 'mine', 'late.txt');
  await killedAt('reopen');
  await writeFile(path.join(root, (await placeOfOld())[0]!, name), 'old');
  await writeFile(path.join(target, name), 'new');
  await restart();
  expect(await readFile(path.join(old, name), 'utf8')).toBe('old');
});

describe('a move that the application ended in', () => {
  it.each(during)('leaves a complete library and no old files (%s, %i)', async (step, which) => {
    const before = await library.listBeatmapSets();
    await killedAt(step, undefined, which);
    const started = await restart();
    expect(await library.listBeatmapSets()).toEqual(before);
    expect(await started.leftBehind(false)).toEqual([]);
    const moved = library.dataDir() === target;
    expect(await placeOfOld()).toEqual(moved ? [] : ['old']);
    expect((await readLibrarySettings(settingsFile)).movedFrom).toBeNull();
    if (moved) expect(existsSync(recordFile())).toBe(false);
  });

  it('keeps an old file whose copy is gone', async () => {
    await killedAt('remove');
    await rm(path.join(target, SET));
    await restart();
    expect(existsSync(path.join(old, SET))).toBe(true);
  });

  it.each(['none', 'damaged'])(
    'has only equal files removed without a record of what was copied (%s)',
    async (record) => {
      await writeFile(path.join(old, 'notes.txt'), 'theirs');
      await writeFile(path.join(old, 'songs', 'mine', 'b.txt'), 'one');
      await killedAt('reopen');
      // A version that took everything along renamed the folder whatever it held.
      const { movedFrom } = await readLibrarySettings(settingsFile);
      await rename(old, movedFrom!);
      if (record === 'none') await rm(recordFile());
      else await writeFile(recordFile(), '{');
      const same = await stat(path.join(movedFrom!, 'songs', 'mine', 'b.txt'));
      await writeFile(path.join(target, 'songs', 'mine', 'b.txt'), 'two');
      await utimes(path.join(target, 'songs', 'mine', 'b.txt'), same.atime, same.mtime);
      const started = await restart();
      expect(await placeOfOld()).toEqual(['old']);
      expect((await readdir(old)).sort()).toEqual(['notes.txt', 'songs']);
      expect(await readdir(path.join(old, 'songs', 'mine'))).toEqual(['b.txt']);
      expect(await started.leftBehind(false)).toMatchObject([{ folder: old, count: 2 }]);
      expect((await readLibrarySettings(settingsFile)).movedFrom).toBeNull();
    },
  );
});

describe('the old folder', () => {
  it('keeps its other name when its own is taken, and says where it is', async () => {
    const location = service({
      beforeStep: async (step) => {
        if (step !== 'reopen') return;
        const [aside] = await placeOfOld();
        await writeFile(path.join(root, aside!, 'late.txt'), 'x');
        await mkdir(old);
      },
    });
    await location.move(target);
    const [left] = await location.leftBehind(false);
    expect(left!.folder).toMatch(/old\.ord-moved-[0-9a-f]{8}$/);
    expect(await readdir(left!.folder)).toEqual(['late.txt']);
    expect(await readdir(old)).toEqual([]);
    expect((await service().move(path.join(root, 'third'))).problem).toBeNull();
  });

  it('keeps a file another program holds until it can go, telling of the rest once', async () => {
    const busy = (file: string | undefined) => {
      if (file === SET) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    };
    const held = service({
      beforeStep: async (step, file) => {
        if (step === 'reopen') {
          await writeFile(path.join(root, (await placeOfOld())[0]!, 'late.txt'), 'x');
        }
        if (step === 'remove') busy(file);
      },
    });
    await held.move(target);
    expect(existsSync(path.join(old, SET))).toBe(true);
    expect(await held.leftBehind(false)).toEqual([{ folder: old, names: ['late.txt'], count: 1 }]);
    await held.leftBehind(true);
    await expect(held.move(path.join(root, 'third'))).rejects.toMatchObject({
      code: 'OLD_LIBRARY_LEFT',
    });
    const started = await restart();
    expect(await readdir(old)).toEqual(['late.txt']);
    expect(await started.leftBehind(false)).toEqual([]);
    expect((await started.move(path.join(root, 'third'))).problem).toBeNull();
  });
});

it('removes nothing that was put into the new folder when the move fails', async () => {
  const location = service({
    beforeStep: async (step) => {
      if (step !== 'verify') return;
      await writeFile(path.join(target, 'songs', 'theirs.txt'), 'x');
      throw new Error('stopped');
    },
  });
  await expect(location.move(target)).rejects.toThrow('stopped');
  expect(await readdir(target, { recursive: true })).toEqual([
    'songs',
    path.join('songs', 'theirs.txt'),
  ]);
  expect(existsSync(path.join(old, SET))).toBe(true);
});
