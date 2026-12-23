import { existsSync } from 'node:fs';
import { rename, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MoveStep } from '../src/library/library-location.ts';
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

async function begin(): Promise<void> {
  root = await makeTempRoot();
  ({ library } = await openTestLibrary(at('old')));
  await importBytes(library, root, 'mine.osz', oneSet);
  await writeFile(path.join(at('old'), 'settings.json'), 'portable');
  await writeFile(path.join(at('old'), 'songs', 'mine', 'b.txt'), 'second');
  texts = await textsIn([at('old')]);
}
beforeEach(begin);
afterEach(async () => {
  run.left = Infinity;
  await removeTempRoot(root);
});

const settingsFile = () => path.join(at('settings'), 'app-settings.json');

async function linked(): Promise<void> {
  await rename(path.join(at('new'), 'songs'), at('moved off'));
  await symlink(path.join(at('old'), 'songs'), path.join(at('new'), 'songs'), 'junction');
}

async function move(failing: MoveStep | null, act?: () => Promise<void>): Promise<void> {
  const places = { library, settingsFile: settingsFile(), defaultDir: at('old') };
  const beforeStep = async (step: MoveStep) => {
    if (step !== failing) return;
    await act?.();
    throw new Error('the step failed');
  };
  await moveService(places, { beforeStep })
    .move(at('new'))
    .catch(() => {});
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
      library = await openAtStart(settingsFile(), at('old'));
      const places = { library, settingsFile: settingsFile(), defaultDir: at('old') };
      await moveService(places).removeLeftover();
      await nothingIsLost();
      expect(await library.listBeatmapSets(), `after ${left} changes`).toHaveLength(1);
      expect(existsSync(library.dataDir())).toBe(true);
    }
  },
  60_000,
);
