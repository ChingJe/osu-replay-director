import { existsSync } from 'node:fs';
import type { Dirent } from 'node:fs';
import {
  chmod,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeStableInstall, snapshotTree } from '../../../test-support/stable-install.ts';
import { moveFolder } from '../../../test-support/move-folder.ts';
import { spaceMargin } from '../src/fs/free-space.ts';
import type { LibraryLocationService } from '../src/library/library-location.ts';
import type { LibraryLocationOptions, MoveStep } from '../src/library/library-location.ts';
import { readLibrarySettings } from '../src/library/library-setting.ts';
import type { LibraryService } from '../src/library/library.ts';
import { importBytes, makeTempRoot, openTestLibrary, removeTempRoot } from './helpers.ts';
import { moveService, openAtStart, textsIn } from './library-move-rig.ts';
import { oneSet } from './library-rig.ts';

const files = vi.hoisted(() => ({
  hashed: null as ((file: string) => Promise<void>) | null,
  flushed: [] as string[],
  /** Files (by the end of the path) and folders that cannot be flushed. */
  cannotFlush: [] as string[],
}));
vi.mock('../src/fs/file-hash.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/fs/file-hash.ts')>();
  return {
    hashFile: async (file: string) => {
      const hash = await actual.hashFile(file);
      await files.hashed?.(file);
      return hash;
    },
  };
});
vi.mock('../src/fs/flush-file.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/fs/flush-file.ts')>();
  return {
    flushFile: async (file: string) => {
      if (files.cannotFlush.some((name) => file.endsWith(name))) return false;
      files.flushed.push(file);
      return actual.flushFile(file);
    },
    flushFolder: async (folder: string) => {
      if (files.cannotFlush.includes(folder)) return false;
      files.flushed.push(folder);
      return actual.flushFolder(folder);
    },
  };
});

let root: string;
let old: string;
let target: string;
let settingsFile: string;
let library: LibraryService;
const SET = path.join('songs', 'mine', 'a.osu');
const recordFile = () => path.join(path.dirname(settingsFile), 'library-move.json');

function service(options: Partial<LibraryLocationOptions> = {}): LibraryLocationService {
  return moveService({ library, settingsFile, defaultDir: old }, options);
}

/** What a start of the application does with the library. */
async function restart(): Promise<LibraryLocationService> {
  library = await openAtStart(settingsFile, old);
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
  return textsIn([...(await placeOfOld()), 'new'].map((name) => path.join(root, name)));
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
afterEach(async () => {
  Object.assign(files, { hashed: null, flushed: [], cannotFlush: [] });
  await removeTempRoot(root);
});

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
    expect(await started.leftBehind(false)).toEqual([
      { what: 'old', folder: old, names: [SET], count: 1 },
    ]);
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

  it.each(['none', 'damaged'])(
    'has only equal files removed without a record of what was copied (%s)',
    async (record) => {
      await writeFile(path.join(old, 'notes.txt'), 'theirs');
      await writeFile(path.join(old, 'songs', 'mine', 'b.txt'), 'one');
      await killedAt('reopen');
      // A version that took everything along renamed the folder whatever it held.
      const { movedFrom } = await readLibrarySettings(settingsFile);
      await moveFolder(old, movedFrom!);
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
    expect(await held.leftBehind(false)).toEqual([
      { what: 'old', folder: old, names: ['late.txt'], count: 1 },
    ]);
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

/** The library of a move whose new place is out of reach, as a drive that was taken out. */
const awayFrom = () => path.join(root, 'taken out');
const oldNow = async () => path.join(root, (await placeOfOld())[0]!);

describe('a move whose old folder is the library again', () => {
  const other = () => path.join(root, 'other');
  beforeEach(async () => {
    await openTestLibrary(other());
    const theirs = await openTestLibrary(other());
    await importBytes(theirs.library, root, 'mine.osz', oneSet);
    await writeFile(path.join(other(), 'settings.json'), 'of the other');
  });

  it.each([
    ['before it was renamed', 'switch' as const, false],
    ['with other things in it', 'reopen' as const, true],
  ])('is never cleaned for it, %s, though another is chosen', async (_what, step, notes) => {
    if (notes) await writeFile(path.join(old, 'notes.txt'), 'x');
    await killedAt(step);
    await moveFolder(target, awayFrom());
    let started = await restart();
    expect(library.dataDir()).toBe(old);
    const before = await snapshotTree(old);
    await started.use(other());
    expect((await readLibrarySettings(settingsFile)).movedFrom).toBeNull();
    started = await restart();
    expect(library.dataDir()).toBe(other());
    expect(await snapshotTree(old)).toEqual(before);
    expect(await started.leftBehind(false)).toMatchObject([
      { what: 'library', folder: old, complete: target },
    ]);
  });

  it('is not cleaned when the new place is there again', async () => {
    await killedAt('switch');
    await moveFolder(target, awayFrom());
    await restart();
    const before = await snapshotTree(old);
    await moveFolder(awayFrom(), target);
    await restart();
    expect(library.dataDir()).toBe(target);
    expect(await snapshotTree(old)).toEqual(before);
  });

  it('is not cleaned, nor told of, without a record either', async () => {
    const setting = { version: 1, libraryDir: old, movedFrom: `${old}.ord-moved-0123abcd` };
    await mkdir(path.dirname(settingsFile), { recursive: true });
    await writeFile(settingsFile, JSON.stringify(setting));
    const before = await snapshotTree(old);
    const started = await restart();
    expect(await snapshotTree(old)).toEqual(before);
    expect(await started.leftBehind(false)).toEqual([]);
    expect((await readLibrarySettings(settingsFile)).movedFrom).toBeNull();
  });

  it('is not cleaned when the library is a folder in it', async () => {
    const inner = path.join(old, 'inner');
    const made = await openTestLibrary(inner);
    await importBytes(made.library, root, 'mine.osz', oneSet);
    const setting = { version: 1, libraryDir: inner, movedFrom: `${old}.ord-moved-0123abcd` };
    await mkdir(path.dirname(settingsFile), { recursive: true });
    await writeFile(settingsFile, JSON.stringify(setting));
    await restart();
    expect(library.dataDir()).toBe(inner);
    expect(existsSync(path.join(old, SET))).toBe(true);
  });
});

describe('an old folder', () => {
  it('is not touched while another library than the new one is open', async () => {
    await killedAt('reopen');
    const aside = await oldNow();
    const before = await snapshotTree(aside);
    const other = path.join(root, 'other');
    ({ library } = await openTestLibrary(other));
    await service({ defaultDir: other }).removeLeftover();
    expect(await snapshotTree(aside)).toEqual(before);
    expect((await readLibrarySettings(settingsFile)).movedFrom).toBe(aside);
  });

  it('is not touched while the open library is fixed from outside', async () => {
    await killedAt('reopen');
    const aside = await oldNow();
    const before = await snapshotTree(aside);
    ({ library } = await openTestLibrary(target));
    await service({ fixed: true }).removeLeftover();
    expect(await snapshotTree(aside)).toEqual(before);
    expect((await readLibrarySettings(settingsFile)).movedFrom).toBe(aside);
  });

  it('is not touched while it is the open library under its other name', async () => {
    await killedAt('reopen');
    const aside = await oldNow();
    const setting = { version: 1, libraryDir: aside, movedFrom: aside };
    await writeFile(settingsFile, JSON.stringify(setting));
    await restart();
    expect(library.dataDir()).toBe(aside);
    expect(await placeOfOld()).toEqual([path.basename(aside)]);
    expect(existsSync(path.join(aside, SET))).toBe(true);
  });
});

describe('a copy that changes during a move', () => {
  /** Changes the copy of a file that is still in the old folder; returns the text of the old one. */
  const changesCopy = async (): Promise<string> => {
    const folder = path.join(root, (await placeOfOld())[0]!);
    for (const name of [SET, 'settings.json']) {
      if (!existsSync(path.join(folder, name))) continue;
      await mkdir(path.dirname(path.join(target, name)), { recursive: true });
      await writeFile(path.join(target, name), 'COPY CHANGED');
      return readFile(path.join(folder, name), 'latin1');
    }
    throw new Error('No old file is left.');
  };

  it.each(during)('leaves the old file (%s, %i)', async (step, which) => {
    let calls = 0;
    let text = '';
    const location = service({
      beforeStep: async (reached) => {
        if (reached === step && ++calls === which) text = await changesCopy();
      },
    });
    await location.move(target).catch(() => {});
    expect(text).not.toBe('');
    expect(await everything()).toContain(text);
  });

  it.each(during)('leaves it when the application ends too (%s, %i)', async (step, which) => {
    let text = '';
    await killedAt(
      step,
      async () => {
        text = await changesCopy();
      },
      which,
    );
    await restart();
    expect(text).not.toBe('');
    expect(await everything()).toContain(text);
  });
});

describe('an old file', () => {
  const copy = () => path.join(target, SET);
  const spoiled: [string, () => Promise<unknown>][] = [
    ['is changed', () => writeFile(copy(), 'something else')],
    ['is emptied', () => writeFile(copy(), '')],
    ['is gone', () => rm(copy())],
    [
      'is a folder',
      async () => {
        await rm(copy());
        await mkdir(copy());
      },
    ],
    [
      'is the old file, through a link',
      async () => {
        await rm(path.join(target, 'songs'), { recursive: true });
        await symlink(path.join(await oldNow(), 'songs'), path.join(target, 'songs'), 'junction');
      },
    ],
  ];
  const kept = async () =>
    expect((await everything()).some((text) => text.includes('osu file format'))).toBe(true);

  it.each(spoiled)('stays when its copy %s during the move', async (_what, spoil) => {
    await service({
      beforeStep: async (step, file) => {
        if (step === 'remove' && file === SET) await spoil();
      },
    }).move(target);
    await kept();
    expect(existsSync(path.join(old, SET))).toBe(true);
  });

  it.each(spoiled)('stays when its copy %s before the next start', async (_what, spoil) => {
    await killedAt('reopen');
    await spoil();
    await restart();
    await kept();
  });

  it.each(spoiled)('stays without a record when its copy %s', async (_what, spoil) => {
    await killedAt('reopen');
    await rm(recordFile());
    await spoil();
    await restart();
    await kept();
  });

  it('stays when others of its size and time took its place', async () => {
    // A whole second, which `utimes` gives back exactly.
    await utimes(path.join(old, SET), 1_700_000_000, 1_700_000_000);
    const swap = async () => {
      const file = path.join(await oldNow(), SET);
      const { size, atime, mtime } = await stat(file);
      await writeFile(file, 'y'.repeat(size));
      await utimes(file, atime, mtime);
    };
    await service({
      beforeStep: async (step, file) => {
        if (step === 'remove' && file === SET) await swap();
      },
    }).move(target);
    expect(await readFile(path.join(old, SET), 'latin1')).toMatch(/^y+$/);
  });

  it.each(['old', 'new'])(
    'stays when the %s one changes right after they are compared',
    async (of) => {
      files.hashed = async (file) => {
        if (file !== path.join(root, of, SET)) return;
        files.hashed = null;
        await writeFile(file, 'edited');
      };
      await service().move(target);
      expect(existsSync(path.join(old, SET))).toBe(true);
      expect(await everything()).toContain('edited');
    },
  );

  it('stays when it changes while it is compared after a restart', async () => {
    await killedAt('reopen');
    const file = path.join(await oldNow(), SET);
    files.hashed = async (hashed) => {
      if (hashed !== file) return;
      files.hashed = null;
      await writeFile(file, 'edited');
    };
    await restart();
    expect(await readFile(path.join(old, SET), 'utf8')).toBe('edited');
  });

  it('is compared by its contents after a restart, whatever was recorded', async () => {
    await killedAt('reopen');
    const print = async (file: string) => {
      const { size, mtimeNs, ctimeNs } = await stat(file, { bigint: true });
      return [size, mtimeNs, ctimeNs].map(String);
    };
    const before = await print(copy());
    await writeFile(copy(), 'edited');
    const after = await print(copy());
    const text = await readFile(recordFile(), 'utf8');
    const forged = text.replace(JSON.stringify(before), JSON.stringify(after));
    expect(forged).not.toBe(text);
    await writeFile(recordFile(), forged);
    await restart();
    expect(existsSync(path.join(old, SET))).toBe(true);
  });

  it('goes only after every copy was written to the disk', async () => {
    let atFirst: string[] | null = null;
    await service({
      beforeStep: (step) => {
        if (step === 'remove') atFirst ??= [...files.flushed];
      },
    }).move(target);
    const made = await readdir(target, { recursive: true, withFileTypes: true });
    const madeOf = (isWanted: (entry: Dirent) => boolean) =>
      made.filter(isWanted).map((entry) => path.join(entry.parentPath, entry.name));
    const copies = madeOf((entry) => entry.isFile());
    const folders = [...madeOf((entry) => entry.isDirectory()), target, root];
    const settings = [recordFile(), settingsFile, path.dirname(settingsFile)];
    expect(atFirst!.slice(0, copies.length).sort()).toEqual(copies.sort());
    expect(atFirst!.slice(copies.length, -settings.length).sort()).toEqual(folders.sort());
    expect(atFirst!.slice(-settings.length)).toEqual(settings);
  });

  it.each([
    ['its folder', () => path.dirname(copy()), false],
    ['a folder above it', () => path.join(target, 'songs'), false],
    ['the new folder', () => target, true],
    ['the folder that holds the new one', () => root, true],
    ['the settings folder', () => path.dirname(settingsFile), true],
    ['the settings file', () => settingsFile, true],
  ] as [string, () => string, boolean][])(
    'waits for the next start when %s may not be on the disk',
    async (_what, unflushed, all) => {
      files.cannotFlush = [unflushed()];
      await service().move(target);
      expect(library.dataDir()).toBe(target);
      const aside = await oldNow();
      expect(existsSync(path.join(aside, SET))).toBe(true);
      expect(existsSync(path.join(aside, 'settings.json'))).toBe(all);
      await restart();
      expect(await placeOfOld()).toEqual([]);
    },
  );

  it('waits for the next start when its copy may not be on the disk', async () => {
    files.cannotFlush = ['a.osu'];
    const location = service();
    await location.move(target);
    expect(library.dataDir()).toBe(target);
    const aside = await oldNow();
    expect(await textsIn([aside])).toHaveLength(1);
    expect(existsSync(path.join(aside, SET))).toBe(true);
    expect(await location.leftBehind(false)).toEqual([]);
    await expect(location.move(path.join(root, 'third'))).rejects.toMatchObject({
      code: 'RESTART_REQUIRED',
    });
    expect(existsSync(path.join(aside, SET))).toBe(true);
    await restart();
    expect(await placeOfOld()).toEqual([]);
    expect(existsSync(copy())).toBe(true);
  });

  it('that may not be written is moved too', async () => {
    await chmod(path.join(old, SET), 0o444);
    await service().move(target);
    expect(await placeOfOld()).toEqual([]);
    expect((await stat(copy())).mode & 0o222).toBe(0);
    await chmod(copy(), 0o644);
  });
});

it('cleans only the folder set aside once a library was opened in the old place', async () => {
  await killedAt('reopen');
  await moveFolder(target, awayFrom());
  await restart();
  await importBytes(library, root, 'mine.osz', oneSet);
  const before = await snapshotTree(old);
  await moveFolder(awayFrom(), target);
  await restart();
  expect(library.dataDir()).toBe(target);
  expect(await placeOfOld()).toEqual(['old']);
  expect(await snapshotTree(old)).toEqual(before);
});

describe('an old folder that is not empty of files yet', () => {
  const folders = async (folder: string) =>
    (await readdir(folder, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(path.relative(folder, entry.parentPath), entry.name))
      .sort();

  it.each(['settings.json', SET])('keeps every folder while %s cannot go', async (held) => {
    await mkdir(path.join(old, 'songs', 'empty'));
    const before = await folders(old);
    await service({
      beforeStep: async (step, file) => {
        if (step === 'remove' && file === held)
          throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      },
    }).move(target);
    expect(await folders(await oldNow())).toEqual(before);
    await restart();
    expect(await placeOfOld()).toEqual([]);
  });

  it('keeps every folder when the application ends before the last file', async () => {
    const before = await folders(old);
    await killedAt('remove', undefined, 2);
    expect(await folders(await oldNow())).toEqual(before);
  });
});

it('takes no record of another move for its own', async () => {
  await killedAt('reopen');
  const { move, ...rest } = JSON.parse(await readFile(recordFile(), 'utf8'));
  const another = { ...move, id: 'another', files: [], dirs: [] };
  await writeFile(recordFile(), JSON.stringify({ ...rest, move: another }));
  await restart();
  expect(await placeOfOld()).toEqual([]);
});

it('does not look into a folder that was never copied', async () => {
  await killedAt('reopen');
  for (const folder of [await oldNow(), target]) {
    await mkdir(path.join(folder, 'songs', 'late'));
    for (const name of ['a', 'b']) await writeFile(path.join(folder, 'songs', 'late', name), 'x');
  }
  const started = await restart();
  const names = [path.join('songs', 'late')];
  expect(await started.leftBehind(false)).toEqual([{ what: 'old', folder: old, names, count: 1 }]);
});

it('tells later of what was out of reach when the rest was told', async () => {
  await writeFile(path.join(old, 'notes.txt'), 'x');
  await service().move(target);
  await moveFolder(old, awayFrom());
  await writeFile(path.join(target, 'more.txt'), 'x');
  const location = service();
  await location.move(path.join(root, 'third'));
  const [shown, ...more] = await location.leftBehind(false);
  expect(more).toEqual([]);
  expect(shown).toMatchObject({ folder: target, names: ['more.txt'] });
  await moveFolder(awayFrom(), old);
  await location.leftBehind(true);
  expect(await location.leftBehind(false)).toMatchObject([{ folder: old, names: ['notes.txt'] }]);
  await location.leftBehind(true);
  expect(existsSync(recordFile())).toBe(false);
});

it('tells what is left only when the old files are gone', async () => {
  await killedAt('reopen');
  await writeFile(path.join(await oldNow(), 'late.txt'), 'x');
  let release = (): void => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const dir = target;
  ({ library } = await openTestLibrary(dir));
  const started = service({ beforeStep: () => held });
  const cleaning = started.removeLeftover();
  const asked = started.leftBehind(false);
  await readFile(settingsFile);
  release();
  expect(await asked).toEqual([{ what: 'old', folder: old, names: ['late.txt'], count: 1 }]);
  await cleaning;
});

it('tells of the other things in an old folder that kept its name, without a record', async () => {
  await writeFile(path.join(old, 'notes.txt'), 'x');
  await killedAt('reopen');
  await writeFile(recordFile(), '{');
  const started = await restart();
  expect(await readdir(old)).toEqual(['notes.txt']);
  expect(await started.leftBehind(false)).toEqual([
    { what: 'old', folder: old, names: ['notes.txt'], count: 1 },
  ]);
});

it('names the place that is away, until the user goes back to the old folder', async () => {
  const listed = await library.listBeatmapSets();
  await killedAt('reopen');
  await moveFolder(target, awayFrom());
  const started = await restart();
  await expect(started.move(path.join(root, 'third'))).rejects.toMatchObject({
    code: 'FOLDER_UNREACHABLE',
    message: expect.stringMatching(/new cannot be reached.*Check that its drive is connected/),
  });
  await started.resetLocation();
  expect(await readLibrarySettings(settingsFile)).toEqual({ dir: null, movedFrom: null });
  await restart();
  expect(library.dataDir()).toBe(old);
  expect(await library.listBeatmapSets()).toEqual(listed);
});

it.each(['osu!', path.join('assets', 'osu!')])(
  'never moves an osu! that comes during the copying (%s)',
  async (place) => {
    const seen: boolean[] = [];
    let copying = 0;
    await service({
      beforeStep: async (step) => {
        if (step === 'copy' && ++copying === 2) await makeFakeStableInstall(path.join(old, place));
        if (step === 'reopen') seen.push(existsSync(path.join(old, place, 'osu!.db')));
      },
    }).move(target);
    expect(seen).toEqual([true]);
  },
);
