import { existsSync } from 'node:fs';
import { chmod, mkdir, readFile, readdir, rm, rmdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { snapshotTree } from '../../../test-support/stable-install.ts';
import { LIBRARY_SUBFOLDER } from '../src/library/library-location.ts';
import type {
  LibraryLocationOptions,
  LibraryLocationService,
  MoveStep,
} from '../src/library/library-location.ts';
import { readLibrarySettings } from '../src/library/library-setting.ts';
import type { LibraryService } from '../src/library/library.ts';
import {
  importBytes,
  isCaseSensitiveDir,
  makeTempRoot,
  openTestLibrary,
  removeTempRoot,
} from './helpers.ts';
import { moveService, openAtStart, textsIn } from './library-move-rig.ts';
import { oneSet } from './library-rig.ts';

/** Every path a call of the file system names, while it is not null. */
const calls = vi.hoisted(() => ({ named: null as string[] | null }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const watched = Object.entries(actual)
    .filter(([, value]) => typeof value === 'function')
    .map(([name, call]) => [
      name,
      (...args: unknown[]) => {
        calls.named?.push(...args.filter((arg) => typeof arg === 'string'));
        return (call as (...all: unknown[]) => unknown)(...args);
      },
    ]);
  const all = { ...actual, ...(Object.fromEntries(watched) as object) };
  return { ...all, default: all };
});

const SET = path.join('songs', 'mine', 'a.osu');
let root: string;
let home: string;
let away: string;
let settingsFile: string;
let library: LibraryService;
let texts: string[];

const service = (options: Partial<LibraryLocationOptions> = {}): LibraryLocationService =>
  moveService({ library, settingsFile, defaultDir: home }, options);
const inHome = (...names: string[]) => path.join(home, ...names);
const filesIn = async (folder: string) =>
  (await readdir(folder, { recursive: true })).toSorted((a, b) => (a < b ? -1 : 1));

/** Things of the user, a link among them. */
async function putTheirs(): Promise<void> {
  await mkdir(inHome('pictures', 'a'), { recursive: true });
  await writeFile(inHome('pictures', 'a', 'b.txt'), 'a picture');
  await writeFile(inHome('notes.txt'), 'notes');
  await writeFile(inHome('songs.txt'), 'a list');
  await mkdir(path.join(root, 'elsewhere'));
  await writeFile(path.join(root, 'elsewhere', 'c.txt'), 'elsewhere');
  await symlink(path.join(root, 'elsewhere'), inHome('link'), 'junction');
}
const THEIRS = ['link', 'notes.txt', 'pictures', 'songs.txt'];

const theirsNow = async () =>
  Object.entries(await snapshotTree(home)).filter(([name]) => THEIRS.includes(name.split('/')[0]!));

beforeEach(async () => {
  root = await makeTempRoot();
  home = path.join(root, 'home');
  away = path.join(root, 'away');
  settingsFile = path.join(root, 'settings', 'app-settings.json');
  await mkdir(home);
  await openTestLibrary(away);
  ({ library } = await openTestLibrary(path.join(root, 'first')));
  await service().use(away);
  await importBytes(library, root, 'mine.osz', oneSet);
  await writeFile(path.join(away, 'settings.json'), 'portable');
  texts = await textsIn([away]);
});
afterEach(async () => {
  calls.named = null;
  await removeTempRoot(root);
});

const holdsAll = async (folder: string) => {
  const held = await textsIn([folder]);
  return texts.every((text) => held.includes(text));
};

describe('a reset to a default folder with things of the user', () => {
  beforeEach(putTheirs);

  it.each(['alone', 'beside the empty folders of a library'])(
    'puts the library beside them, %s, and never touches them',
    async (where) => {
      if (where !== 'alone') await openTestLibrary(home);
      const before = await theirsNow();
      calls.named = [];
      expect(await service().resetLocation()).toMatchObject({ path: home, isDefault: true });
      const named = calls.named.map((file) => path.relative(home, file).split(path.sep)[0]!);
      calls.named = null;
      expect(named).toContain('songs');
      expect(named.filter((name) => THEIRS.includes(name))).toEqual([]);
      expect(await theirsNow()).toEqual(before);
      expect(await holdsAll(home)).toBe(true);
      expect((await library.listBeatmapSets()).map((set) => set.id)).toEqual(['imported:mine']);
      expect(await readLibrarySettings(settingsFile)).toEqual({ dir: null, movedFrom: null });
      expect(existsSync(away)).toBe(false);
      expect(await service().leftBehind(false)).toEqual([]);
    },
  );

  it('goes there and back again as often as the user likes', async () => {
    const before = await theirsNow();
    for (let round = 0; round < 2; round++) {
      await service().resetLocation();
      await service().move(away);
      expect(await theirsNow()).toEqual(before);
      expect((await readdir(home)).toSorted()).toEqual(THEIRS);
    }
  });

  const inTheWay: [string, string, () => Promise<unknown>][] = [
    ['a library', 'replays', async () => importBytes(await homeLibrary(), root, 'x.osz', oneSet)],
    ['a folder with one file', 'skins', () => writeIn('skins', 'x.txt')],
    [
      'an empty folder that a library makes when it needs it',
      'assets',
      () => mkdir(inHome('assets')),
    ],
    ['a file named as a folder', 'songs', () => writeFile(inHome('songs'), 'x')],
    ['a folder named as a file', 'settings.json', () => mkdir(inHome('settings.json'))],
    [
      'a kept copy of the settings',
      'settings.json.damaged',
      () => writeFile(inHome('settings.json.damaged'), 'x'),
    ],
    [
      'a link',
      'projects',
      () => symlink(path.join(root, 'elsewhere'), inHome('projects'), 'junction'),
    ],
  ];
  const homeLibrary = async () => (await openTestLibrary(home)).library;
  const writeIn = async (folder: string, file: string) => {
    await mkdir(inHome(folder));
    await writeFile(inHome(folder, file), 'x');
  };

  it.each(inTheWay)('is refused for %s, naming %s', async (_what, name, make) => {
    await make();
    // The first by name is told: with a whole library that is not `songs`.
    if (name === 'replays') await writeFile(inHome('replays', 'x.osr'), 'x');
    const before = [await snapshotTree(home), await snapshotTree(away)];
    await expect(service().resetLocation()).rejects.toMatchObject({
      code: 'TARGET_NOT_EMPTY',
      message: expect.stringContaining(inHome(name)),
    });
    expect([await snapshotTree(home), await snapshotTree(away)]).toEqual(before);
  });

  // Root reads every folder, and Windows has no such permissions.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'is refused for a folder that cannot be read, naming it',
    async () => {
      await writeIn('songs', 'x.txt');
      await chmod(inHome('songs'), 0);
      try {
        await expect(service().resetLocation()).rejects.toMatchObject({
          code: 'TARGET_NOT_EMPTY',
          message: expect.stringContaining(inHome('songs')),
        });
      } finally {
        await chmod(inHome('songs'), 0o755);
      }
      expect(await filesIn(inHome('songs'))).toEqual(['x.txt']);
    },
  );

  it('takes a name in other letters as the file system does', async () => {
    await writeIn('Songs', 'x.txt');
    const before = await snapshotTree(inHome('Songs'));
    const reset = service().resetLocation();
    if (await isCaseSensitiveDir(root)) {
      expect(await reset).toMatchObject({ path: home });
      expect(await holdsAll(home)).toBe(true);
    } else {
      await expect(reset).rejects.toThrow(inHome('Songs'));
    }
    expect(await snapshotTree(inHome('Songs'))).toEqual(before);
  });

  it('is the only move that goes among other things', async () => {
    expect(await service().checkMove(home)).toMatchObject({
      target: inHome(LIBRARY_SUBFOLDER),
      problem: null,
    });
    await expect(service().move(home)).rejects.toMatchObject({ code: 'TARGET_NOT_EMPTY' });
    expect((await readdir(home)).toSorted()).toEqual(THEIRS);
  });

  const steps: MoveStep[] = ['copy', 'verify', 'settings', 'switch', 'reopen'];
  it.each(steps.flatMap((step) => [false, true].map((opened) => [step, opened] as const)))(
    'leaves the folder as it was when it fails at the %s step (empty folders there: %s)',
    async (step, opened) => {
      if (opened) await openTestLibrary(home);
      const before = [await theirsNow(), await filesIn(home), await filesIn(away)];
      const beforeStep = (reached: MoveStep, file?: string) => {
        if (reached !== step || (step === 'copy' && file !== SET)) return;
        throw new Error('the step failed');
      };
      const location = service({ beforeStep });
      await expect(location.resetLocation()).rejects.toThrow('the step failed');
      expect([await theirsNow(), await filesIn(home), await filesIn(away)]).toEqual(before);
      expect(await location.leftBehind(false)).toEqual([]);
      expect((await readLibrarySettings(settingsFile)).dir).toBe(away);
    },
  );

  it.each([false, true])(
    'takes back what a failed opening made too, and no more (empty folders there: %s)',
    async (opened) => {
      if (opened) await openTestLibrary(home);
      await rmdir(path.join(away, 'skins'));
      const before = await filesIn(home);
      const relocate = async (folder: string): Promise<never> => {
        await openTestLibrary(folder);
        expect(existsSync(inHome('skins'))).toBe(true);
        throw new Error('it could not be opened');
      };
      const location = service({ library: { ...library, relocate } });
      await expect(location.resetLocation()).rejects.toThrow('it could not be opened');
      expect(await filesIn(home)).toEqual(before);
    },
  );

  it('keeps a folder without files that appears while it is taken back', async () => {
    const beforeStep = async (step: MoveStep) => {
      if (step !== 'reopen') return;
      await mkdir(inHome('assets'));
      throw new Error('the step failed');
    };
    await expect(service({ beforeStep }).resetLocation()).rejects.toThrow('the step failed');
    expect(existsSync(inHome('assets'))).toBe(true);
    expect(existsSync(inHome('songs'))).toBe(false);
  });
});

describe('what appears in the default folder during a reset, under a name of the application', () => {
  beforeEach(putTheirs);

  const comes: [MoveStep, string, () => Promise<unknown>][] = [
    ['copy', 'settings.json', () => writeFile(inHome('settings.json'), 'theirs')],
    ['copy', SET, () => writeFile(inHome(SET), 'theirs')],
    ['verify', 'layout-presets', () => mkdir(inHome('layout-presets'))],
    ['settings', 'settings.json.newer', () => writeFile(inHome('settings.json.newer'), 'theirs')],
    ['switch', 'assets', () => mkdir(inHome('assets'))],
  ];
  it.each(comes)('stops the move at the %s step: %s', async (step, name, make) => {
    let made = false;
    const beforeStep = async (reached: MoveStep) => {
      if (reached !== step || made) return;
      made = true;
      await make();
    };
    const before = await filesIn(home);
    const location = service({ beforeStep });
    await expect(location.resetLocation()).rejects.toMatchObject({
      code: 'TARGET_NOT_EMPTY',
      message: expect.stringContaining(inHome(name)),
    });
    expect(library.dataDir()).toBe(away);
    expect(await holdsAll(away)).toBe(true);
    const parents = name === SET ? ['songs', path.join('songs', 'mine')] : [];
    expect(await filesIn(home)).toEqual([...before, ...parents, name].toSorted());
    if (made && name !== 'assets' && name !== 'layout-presets') {
      expect(await readFile(inHome(name), 'utf8')).toBe('theirs');
    }
  });

  it('does not stop it when it is a file of the check whether the folder can be written', async () => {
    const beforeStep = async (step: MoveStep) => {
      if (step === 'settings') await writeFile(inHome('.ord-write-check-1'), '');
    };
    expect(await service({ beforeStep }).resetLocation()).toMatchObject({ path: home });
  });

  it('stops it between the check and the first copy too', async () => {
    let looks = 0;
    const osuFolderIn = async () => {
      if (++looks === 2) {
        await mkdir(inHome('songs'));
        await writeFile(inHome('songs', 'theirs.txt'), 'theirs');
      }
      return null;
    };
    await expect(service({ osuFolderIn }).resetLocation()).rejects.toThrow(inHome('songs'));
    expect(await filesIn(inHome('songs'))).toEqual(['theirs.txt']);
    expect(await holdsAll(away)).toBe(true);
  });

  it('copies nothing through a link to an empty folder that comes then', async () => {
    const empty = path.join(root, 'empty');
    await mkdir(empty);
    let looks = 0;
    const osuFolderIn = async () => {
      if (++looks === 2) await symlink(empty, inHome('songs'), 'junction');
      return null;
    };
    const seen: string[][] = [];
    const beforeStep = async () => void seen.push(await readdir(empty));
    const location = service({ osuFolderIn, beforeStep });
    await expect(location.resetLocation()).rejects.toThrow(inHome('songs'));
    expect(seen.flat()).toEqual([]);
    expect(await readdir(empty)).toEqual([]);
    expect(await holdsAll(away)).toBe(true);
  });
});

describe('a reset that the application ended in', () => {
  beforeEach(putTheirs);

  async function killedAt(step: MoveStep, failing?: MoveStep): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const beforeStep = async (reached: MoveStep, file?: string) => {
        if (reached === failing) throw new Error('the step failed');
        if (reached !== step || (step === 'copy' && file !== SET)) return;
        resolve();
        await new Promise(() => {});
      };
      service({ beforeStep })
        .resetLocation()
        .then(() => reject(new Error(`${step} was not reached`)), reject);
    });
  }

  const ends: [MoveStep, 'away' | 'home', MoveStep?][] = [
    ['copy', 'away'],
    ['verify', 'away'],
    ['settings', 'away'],
    ['switch', 'home'],
    ['reopen', 'home'],
    ['remove', 'home'],
    ['restore', 'home', 'reopen'],
    ['revert', 'home', 'reopen'],
  ];
  it.each(ends)('at the %s step opens the whole library, in %s', async (step, opens, failing) => {
    const before = await theirsNow();
    await killedAt(step, failing);
    library = await openAtStart(settingsFile, home);
    const started = service();
    await started.removeLeftover();
    expect(library.dataDir()).toBe(opens === 'home' ? home : away);
    expect(await holdsAll(library.dataDir())).toBe(true);
    expect(await theirsNow()).toEqual(before);
    expect(await started.leftBehind(false)).toEqual([]);
    if (opens === 'home') {
      expect((await readdir(root)).filter((name) => name.startsWith('away'))).toEqual([]);
      return;
    }
    // The copy that was not finished is the application's, which the user has to take away.
    await expect(started.resetLocation()).rejects.toThrow(inHome('settings.json'));
    for (const name of await readdir(home)) {
      if (!THEIRS.includes(name)) await rm(inHome(name), { recursive: true });
    }
    expect(await started.resetLocation()).toMatchObject({ path: home });
    expect(await theirsNow()).toEqual(before);
  });
});

it('makes the default folder anew when it is gone', async () => {
  await rmdir(home);
  expect(await service().resetLocation()).toMatchObject({ path: home });
  expect(await holdsAll(home)).toBe(true);
});
