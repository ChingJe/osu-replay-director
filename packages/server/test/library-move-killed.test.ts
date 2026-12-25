import { existsSync } from 'node:fs';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { snapshotTree } from '../../../test-support/stable-install.ts';
import { moveFolder } from '../../../test-support/move-folder.ts';
import type {
  LibraryLocationOptions,
  LibraryLocationService,
  MoveStep,
} from '../src/library/library-location.ts';
import type { LibraryService } from '../src/library/library.ts';
import { importBytes, makeTempRoot, openTestLibrary, removeTempRoot } from './helpers.ts';
import { moveService, openAtStart, textsIn } from './library-move-rig.ts';
import { oneSet } from './library-rig.ts';

/**
 * The changes a run may still make on the disk. All others are refused, so what the disk holds is
 * what a run that ended there would leave.
 */
const run = vi.hoisted(() => ({ left: Infinity, made: 0 }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const counted = (name: string, change: (...args: never[]) => Promise<unknown>) =>
    [
      name,
      async (...args: never[]) => {
        run.made++;
        if (run.left-- <= 0) throw new Error('the application has ended');
        return change(...args);
      },
    ] as const;
  const { copyFile, mkdir, open, rename, rm, rmdir, unlink, writeFile } = actual;
  const changes = { copyFile, mkdir, open, rename, rm, rmdir, unlink, writeFile };
  return {
    ...actual,
    ...Object.fromEntries(
      Object.entries(changes).map(([name, change]) => counted(name, change as never)),
    ),
  };
});

const EVERY = 5;
let root: string;
let library: LibraryService;
let texts: string[];
const at = (name: string) => path.join(root, name);

const settingsFile = () => path.join(at('settings'), 'app-settings.json');
const service = (options: Partial<LibraryLocationOptions> = {}) =>
  moveService({ library, settingsFile: settingsFile(), defaultDir: at('old') }, options);

/** `from` is the folder of the library; the default one is always `old`. */
async function begin(from: 'old' | 'x' = 'old'): Promise<void> {
  root = await makeTempRoot();
  ({ library } = await openTestLibrary(at('old')));
  if (from !== 'old') {
    await openTestLibrary(at(from));
    await service().use(at(from));
  }
  await importBytes(library, root, 'mine.osz', oneSet);
  await writeFile(path.join(at(from), 'settings.json'), 'portable');
  await writeFile(path.join(at(from), 'songs', 'mine', 'b.txt'), 'second');
  texts = await textsIn([at(from)]);
}
beforeEach(() => begin());
afterEach(async () => {
  run.left = Infinity;
  await removeTempRoot(root);
});

async function linked(): Promise<void> {
  await moveFolder(path.join(at('new'), 'songs'), at('moved off'));
  await symlink(path.join(at('old'), 'songs'), path.join(at('new'), 'songs'), 'junction');
}

async function move(failing: MoveStep | null, act?: () => Promise<void>): Promise<void> {
  const beforeStep = async (step: MoveStep) => {
    if (step !== failing) return;
    await act?.();
    throw new Error('the step failed');
  };
  await service({ beforeStep })
    .move(at('new'))
    .catch(() => {});
}

async function resetTo(failing: MoveStep | null): Promise<void> {
  const beforeStep = (step: MoveStep) => {
    if (step === failing) throw new Error('the step failed');
  };
  await service({ beforeStep })
    .resetLocation()
    .catch(() => {});
}

async function startAgain(): Promise<LibraryLocationService> {
  library = await openAtStart(settingsFile(), at('old'));
  const started = service();
  await started.removeLeftover();
  return started;
}

const opensAll = async () => {
  const held = await textsIn([library.dataDir()]);
  return texts.every((text) => held.includes(text));
};

/**
 * With the drive of the new folder taken out: starts, resets the location, and opens what the
 * message names, at once or after another start.
 */
async function findsTheLibrary(atOnce: boolean): Promise<void> {
  const taken = existsSync(at('new'));
  if (taken) await moveFolder(at('new'), at('taken out'));
  let started = await startAgain();
  if ((await started.problem())?.kind === 'missing') await started.resetLocation();
  const [note] = await started.leftBehind(false);
  if (!atOnce) {
    await started.leftBehind(true);
    started = await startAgain();
  }
  if (await opensAll()) return;
  if (taken) await moveFolder(at('taken out'), at('new'));
  expect(note?.what).toMatch(/^(?:library|part)$/);
  await started.use(note!.what === 'part' ? note!.complete : note!.folder);
}

/** Each text there was before is whole somewhere, not only through a link. */
async function nothingIsLost(): Promise<void> {
  const held = await textsIn([root]);
  expect(held).toEqual(expect.arrayContaining(texts));
}

it.each([
  ['succeeds', null, undefined],
  ['fails before the settings are written', 'settings', undefined],
  ['fails after they are', 'switch', undefined],
  ['fails after the old folder was renamed', 'reopen', undefined],
  ['fails with a link to the old folder in the new one', 'switch', linked],
] as [string, MoveStep | null, (() => Promise<void>) | undefined][])(
  'loses nothing when the application ends at any change of a move that %s',
  async (_what, failing, act) => {
    run.made = 0;
    await move(failing, act);
    await nothingIsLost();
    const all = run.made;
    expect(all).toBeGreaterThan(20);
    for (let left = 0; left < all; left += EVERY) {
      await removeTempRoot(root);
      await begin();
      run.left = left;
      await move(failing, act);
      run.left = Infinity;
      await nothingIsLost();
      await startAgain();
      await nothingIsLost();
      expect(await opensAll(), `after ${left} changes`).toBe(true);
    }
  },
  60_000,
);

it.each([
  ['old', 'succeeds', null],
  ['old', 'fails after the old folder was renamed', 'reopen'],
  ['x', 'succeeds', null],
  ['x', 'fails after the old folder was renamed', 'reopen'],
] as ['old' | 'x', string, MoveStep | null][])(
  'leads to the whole library without the new folder, from %s, when a move that %s is cut short',
  async (from, _what, failing) => {
    await removeTempRoot(root);
    await begin(from);
    run.made = 0;
    await move(failing);
    const all = run.made;
    for (let left = 0; left < all; left += 3) {
      await removeTempRoot(root);
      await begin(from);
      run.left = left;
      await move(failing);
      run.left = Infinity;
      await findsTheLibrary(left % 2 === 0);
      expect(await opensAll(), `after ${left} changes`).toBe(true);
      await nothingIsLost();
    }
  },
  60_000,
);

it.each([
  ['succeeds', null],
  ['fails after the settings are written', 'switch'],
  ['fails after the old folder was renamed', 'reopen'],
] as [string, MoveStep | null][])(
  'leaves the things in the default folder alone when a reset that %s is cut short',
  async (_what, failing) => {
    const theirs = path.join(at('old'), 'theirs');
    const beginBeside = async (): Promise<Record<string, string>> => {
      await removeTempRoot(root);
      await begin('x');
      await mkdir(path.join(theirs, 'deep'), { recursive: true });
      await writeFile(path.join(theirs, 'deep', 'a.osu'), 'theirs');
      return snapshotTree(theirs);
    };
    let before = await beginBeside();
    run.made = 0;
    await resetTo(failing);
    const all = run.made;
    expect(all).toBeGreaterThan(15);
    expect(library.dataDir()).toBe(at(failing === null ? 'old' : 'x'));
    for (let left = 0; left < all; left += 2) {
      before = await beginBeside();
      run.left = left;
      await resetTo(failing);
      run.left = Infinity;
      await nothingIsLost();
      await startAgain();
      expect(await opensAll(), `after ${left} changes`).toBe(true);
      await nothingIsLost();
      expect(await snapshotTree(theirs)).toEqual(before);
    }
  },
  60_000,
);
