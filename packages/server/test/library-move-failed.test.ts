import { existsSync } from 'node:fs';
import { link, mkdir, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { snapshotTree } from '../../../test-support/stable-install.ts';
import type { LibraryLocationService, MoveStep } from '../src/library/library-location.ts';
import { readLibrarySettings } from '../src/library/library-setting.ts';
import type { LibraryService } from '../src/library/library.ts';
import { importBytes, makeTempRoot, openTestLibrary, removeTempRoot } from './helpers.ts';
import { moveService, openAtStart, textsIn } from './library-move-rig.ts';
import { oneSet } from './library-rig.ts';

let root: string;
let old: string;
let settingsFile: string;
let library: LibraryService;
const SET = path.join('songs', 'mine', 'a.osu');

beforeEach(async () => {
  root = await makeTempRoot();
  old = path.join(root, 'old');
  settingsFile = path.join(root, 'settings', 'app-settings.json');
  ({ library } = await openTestLibrary(old));
  await importBytes(library, root, 'mine.osz', oneSet);
  await writeFile(path.join(old, 'settings.json'), 'portable');
});
afterEach(() => removeTempRoot(root));

/** Runs a move to `target` that fails at `step`, after `act`. */
async function failedAt(
  step: MoveStep,
  target: string,
  act: () => Promise<unknown> = async () => {},
): Promise<LibraryLocationService> {
  let calls = 0;
  const location = moveService(
    { library, settingsFile, defaultDir: old },
    {
      beforeStep: async (reached) => {
        if (reached !== step || ++calls !== (step === 'verify' ? 2 : 1)) return;
        await act();
        throw new Error('the step failed');
      },
    },
  );
  await expect(location.move(target)).rejects.toThrow('the step failed');
  return location;
}

const oldNow = async () => {
  const names = await readdir(root);
  return path.join(
    root,
    names.find((name) => name === 'old' || name.startsWith('old.ord-'))!,
  );
};

describe.each(['verify', 'settings', 'switch', 'reopen'] as const)(
  'a move that fails at the %s step',
  (step) => {
    const target = () => path.join(root, 'new');

    it('takes its copies away again and leaves nothing to tell', async () => {
      const before = await snapshotTree(old);
      const location = await failedAt(step, target());
      expect(await snapshotTree(old)).toEqual(before);
      expect(existsSync(target())).toBe(false);
      expect(await location.leftBehind(false)).toEqual([]);
    });

    it('removes nothing through a link to the old files', async () => {
      const before = await snapshotTree(old);
      await failedAt(step, target(), async () => {
        await rename(path.join(target(), 'songs'), path.join(root, 'moved off'));
        await symlink(path.join(old, 'songs'), path.join(target(), 'songs'), 'junction');
      });
      expect(await snapshotTree(old)).toEqual(before);
    });

    it('removes nothing through a link to another copy of them', async () => {
      const other = path.join(root, 'other');
      await failedAt(step, target(), async () => {
        await rename(path.join(target(), 'songs'), other);
        await symlink(other, path.join(target(), 'songs'), 'junction');
      });
      expect(existsSync(path.join(other, 'mine', 'a.osu'))).toBe(true);
    });

    it('removes nothing when a folder above the new one leads to the old one', async () => {
      const before = await snapshotTree(old);
      const above = path.join(root, 'above');
      await failedAt(step, path.join(above, 'old'), async () => {
        await rename(above, path.join(root, 'moved off'));
        await symlink(root, above, 'junction');
      });
      expect(await snapshotTree(old)).toEqual(before);
    });

    it.each([
      ['was changed', () => writeFile(path.join(target(), SET), 'edited')],
      ['has lost its original', async () => rm(path.join(await oldNow(), SET))],
      [
        'has an original that was changed',
        async () => writeFile(path.join(await oldNow(), SET), 'edited'),
      ],
      [
        'is one file with its original',
        async () => {
          await rm(path.join(target(), SET));
          await link(path.join(await oldNow(), SET), path.join(target(), SET));
        },
      ],
    ])('keeps a copy that %s, and tells of it once', async (_what, act) => {
      const text = await readFile(path.join(old, SET), 'latin1');
      const location = await failedAt(step, target(), act);
      expect(await readdir(path.join(target(), 'songs', 'mine'))).toEqual(['a.osu']);
      expect(await textsIn([old, target()])).toContain(text);
      expect(existsSync(path.join(target(), 'settings.json'))).toBe(false);
      expect(await location.leftBehind(false)).toEqual([
        { what: 'copies', folder: target(), names: [SET], count: 1 },
      ]);
      expect(await location.leftBehind(true)).toEqual([]);
    });
  },
);

describe('a reset while the new place of a move is away', () => {
  /** Ends a move from `from` at `step`, takes the new folder away and starts again. */
  async function interrupted(from: string, step: MoveStep): Promise<LibraryLocationService> {
    const places = { library, settingsFile, defaultDir: old };
    if (from !== old) await moveService(places).use(from);
    await new Promise<void>((resolve, reject) => {
      const beforeStep = (reached: MoveStep) => {
        if (reached !== step) return undefined;
        resolve();
        return new Promise<void>(() => {});
      };
      moveService(places, { beforeStep }).move(path.join(root, 'new')).catch(reject);
    });
    await rename(path.join(root, 'new'), path.join(root, 'taken out'));
    library = await openAtStart(settingsFile, old);
    const started = moveService({ library, settingsFile, defaultDir: old });
    await started.removeLeftover();
    return started;
  }

  it.each(['switch', 'reopen'] as const)('says where the library is (%s)', async (step) => {
    const from = path.join(root, 'x');
    await importBytes((await openTestLibrary(from)).library, root, 'mine.osz', oneSet);
    const before = await snapshotTree(from);
    const started = await interrupted(from, step);
    await started.resetLocation();
    expect(await readLibrarySettings(settingsFile)).toEqual({ dir: null, movedFrom: null });
    const [left, ...more] = await started.leftBehind(false);
    expect(more).toEqual([]);
    expect(left).toMatchObject({ what: 'library' });
    expect(path.basename(left!.folder)).toMatch(step === 'switch' ? /^x$/ : /^x\.ord-moved-/);
    expect(await snapshotTree(left!.folder)).toEqual(before);
  });

  it('says nothing more once the user has chosen it again', async () => {
    const from = path.join(root, 'x');
    await importBytes((await openTestLibrary(from)).library, root, 'mine.osz', oneSet);
    const started = await interrupted(from, 'switch');
    await started.resetLocation();
    await started.use(from);
    expect(await started.leftBehind(false)).toEqual([]);
  });

  it('says it of the default library when another is in its place by now', async () => {
    const started = await interrupted(old, 'reopen');
    await importBytes(library, root, 'mine.osz', oneSet);
    await started.resetLocation();
    library = await openAtStart(settingsFile, old);
    const again = moveService({ library, settingsFile, defaultDir: old });
    const [left] = await again.leftBehind(false);
    expect(left).toMatchObject({ what: 'library' });
    expect(await readFile(path.join(left!.folder, 'settings.json'), 'utf8')).toBe('portable');
  });

  it('says nothing more once the library is open again', async () => {
    const started = await interrupted(old, 'reopen');
    await started.resetLocation();
    library = await openAtStart(settingsFile, old);
    expect(await library.listBeatmapSets()).toHaveLength(1);
    const again = moveService({ library, settingsFile, defaultDir: old });
    expect(await again.leftBehind(false)).toEqual([]);
  });

  it('forgets nothing when it cannot write down where the library is', async () => {
    const started = await interrupted(old, 'reopen');
    const { movedFrom } = await readLibrarySettings(settingsFile);
    const record = path.join(path.dirname(settingsFile), 'library-move.json');
    await rm(record, { force: true });
    await mkdir(path.join(record, 'in the way'), { recursive: true });
    await expect(started.resetLocation()).rejects.toThrow();
    expect((await readLibrarySettings(settingsFile)).movedFrom).toBe(movedFrom);
  });
});
