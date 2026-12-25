import { existsSync } from 'node:fs';
import { link, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { snapshotTree } from '../../../test-support/stable-install.ts';
import { moveFolder } from '../../../test-support/move-folder.ts';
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
        await moveFolder(path.join(target(), 'songs'), path.join(root, 'moved off'));
        await symlink(path.join(old, 'songs'), path.join(target(), 'songs'), 'junction');
      });
      expect(await snapshotTree(old)).toEqual(before);
    });

    it('removes nothing through a link to another copy of them', async () => {
      const other = path.join(root, 'other');
      await failedAt(step, target(), async () => {
        await moveFolder(path.join(target(), 'songs'), other);
        await symlink(other, path.join(target(), 'songs'), 'junction');
      });
      expect(existsSync(path.join(other, 'mine', 'a.osu'))).toBe(true);
    });

    it('removes nothing when a folder above the new one leads to the old one', async () => {
      const before = await snapshotTree(old);
      const above = path.join(root, 'above');
      await failedAt(step, path.join(above, 'old'), async () => {
        await moveFolder(above, path.join(root, 'moved off'));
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

it('writes over no file that comes into the new folder during the copying', async () => {
  const target = path.join(root, 'new');
  const theirs = path.join(target, SET);
  const before = await snapshotTree(old);
  const beforeStep = async (step: MoveStep, file?: string) => {
    if (step === 'copy' && file === SET) await writeFile(theirs, 'theirs');
  };
  const location = moveService({ library, settingsFile, defaultDir: old }, { beforeStep });
  await expect(location.move(target)).rejects.toThrow();
  expect(await readFile(theirs, 'utf8')).toBe('theirs');
  expect(await snapshotTree(old)).toEqual(before);
});

it('goes on to the new folder when the old one is gone at the moment of failing', async () => {
  const target = path.join(root, 'new');
  const before = await textsIn([old]);
  const beforeStep = async (step: MoveStep) => {
    if (step !== 'switch') return;
    await moveFolder(old, path.join(root, 'moved off'));
    throw new Error('the step failed');
  };
  await moveService({ library, settingsFile, defaultDir: old }, { beforeStep }).move(target);
  expect(library.dataDir()).toBe(target);
  expect((await readLibrarySettings(settingsFile)).dir).toBe(target);
  expect(await textsIn([target])).toEqual(expect.arrayContaining(before));
});

describe('a reset while the new place of a move is away', () => {
  /** Ends a move from `from` at `step`, takes the new folder away and starts again. */
  async function interrupted(
    from: string,
    step: MoveStep,
    which = 1,
  ): Promise<LibraryLocationService> {
    const places = { library, settingsFile, defaultDir: old };
    if (from !== old) await moveService(places).use(from);
    await new Promise<void>((resolve, reject) => {
      let calls = 0;
      const beforeStep = (reached: MoveStep) => {
        if (reached !== step || ++calls !== which) return undefined;
        resolve();
        return new Promise<void>(() => {});
      };
      moveService(places, { beforeStep }).move(path.join(root, 'new')).catch(reject);
    });
    await moveFolder(path.join(root, 'new'), path.join(root, 'taken out'));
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
    expect(left).toMatchObject({ what: 'library', complete: path.join(root, 'new') });
    expect(path.basename(left!.folder)).toMatch(step === 'switch' ? /^x$/ : /^x\.ord-moved-/);
    expect(await snapshotTree(left!.folder)).toEqual(before);
  });

  const backAgain = () => moveFolder(path.join(root, 'taken out'), path.join(root, 'new'));

  it('says where all of it is when the old folder holds only a part', async () => {
    const from = path.join(root, 'x');
    await importBytes((await openTestLibrary(from)).library, root, 'mine.osz', oneSet);
    await writeFile(path.join(from, 'settings.json'), 'portable');
    const before = await textsIn([from]);
    const started = await interrupted(from, 'remove', 2);
    await started.resetLocation();
    const [left, ...more] = await started.leftBehind(false);
    expect(more).toEqual([]);
    expect(left).toMatchObject({ what: 'part', complete: path.join(root, 'new') });
    expect(path.basename(left!.folder)).toMatch(/^x\.ord-moved-/);
    await backAgain();
    await started.use((left as { complete: string }).complete);
    expect(await textsIn([library.dataDir()])).toEqual(expect.arrayContaining(before));
    expect(await started.leftBehind(false)).toEqual([]);
  });

  it('never opens a part of the default library in its place', async () => {
    const started = await interrupted(old, 'remove', 2);
    await started.resetLocation();
    const [left] = await started.leftBehind(false);
    expect(left).toMatchObject({ what: 'part', complete: path.join(root, 'new') });
    expect(await started.leftBehind(true)).toEqual([]);
    for (const _start of [1, 2]) {
      library = await openAtStart(settingsFile, old);
      await moveService({ library, settingsFile, defaultDir: old }).removeLeftover();
      expect(existsSync(left!.folder)).toBe(true);
      expect(await textsIn([old])).toEqual([]);
    }
  });

  it('opens no part either when the settings are lost', async () => {
    await interrupted(old, 'remove', 2);
    await rm(settingsFile);
    library = await openAtStart(settingsFile, old);
    expect(await textsIn([old])).toEqual([]);
  });

  it('says it when the default folder itself holds the part, and at the next start', async () => {
    await writeFile(path.join(old, 'notes.txt'), 'theirs');
    let started = await interrupted(old, 'remove', 2);
    const part = { what: 'part', folder: old, complete: path.join(root, 'new') };
    expect(await started.leftBehind(false)).toMatchObject([part]);
    expect(await started.leftBehind(true)).toEqual([]);
    await started.resetLocation();
    for (const told of [[part], []]) {
      library = await openAtStart(settingsFile, old);
      started = moveService({ library, settingsFile, defaultDir: old });
      await started.removeLeftover();
      expect(library.dataDir()).toBe(old);
      expect(await started.leftBehind(false)).toMatchObject(told);
      await started.leftBehind(true);
    }
  });

  describe('and the choice of an existing folder', () => {
    const renamed = () => path.join(root, 'taken out');

    it.each([
      ['reopen', 1],
      ['remove', 2],
    ] as const)('opens the new folder under its new name (%s, %i)', async (step, which) => {
      const before = await textsIn([old]);
      const started = await interrupted(old, step, which);
      await started.use(renamed());
      expect(library.dataDir()).toBe(renamed());
      expect(await textsIn([library.dataDir()])).toEqual(expect.arrayContaining(before));
      expect(await readLibrarySettings(settingsFile)).toEqual({ dir: renamed(), movedFrom: null });
      expect(await started.leftBehind(false)).toMatchObject([{ what: 'old' }]);
      library = await openAtStart(settingsFile, old);
      expect(library.dataDir()).toBe(renamed());
    });

    it('goes on with the move when it is the new folder, back in its place', async () => {
      const started = await interrupted(old, 'reopen');
      await backAgain();
      await started.use(path.join(root, 'new'));
      library = await openAtStart(settingsFile, old);
      const again = moveService({ library, settingsFile, defaultDir: old });
      await again.removeLeftover();
      expect((await readLibrarySettings(settingsFile)).movedFrom).toBeNull();
      expect((await readdir(root)).filter((name) => name.includes('.ord-moved-'))).toEqual([]);
      expect(await again.leftBehind(false)).toEqual([]);
    });

    it('leaves the move as it is when the folder is refused', async () => {
      const started = await interrupted(old, 'reopen');
      const before = await readLibrarySettings(settingsFile);
      await expect(started.use(path.join(root, 'settings'))).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
      expect(await readLibrarySettings(settingsFile)).toEqual(before);
      expect(await started.leftBehind(false)).toEqual([]);
    });
  });

  it('says where the library is when nothing is left in the old folder', async () => {
    const started = await interrupted(old, 'reopen');
    const { movedFrom } = await readLibrarySettings(settingsFile);
    await moveFolder(movedFrom!, path.join(root, 'gone'));
    await started.resetLocation();
    expect(await started.leftBehind(false)).toMatchObject([
      { what: 'part', count: 0, complete: path.join(root, 'new') },
    ]);
  });

  it('says where the rest may be when the user goes back to the old folder', async () => {
    const from = path.join(root, 'x');
    await importBytes((await openTestLibrary(from)).library, root, 'mine.osz', oneSet);
    const started = await interrupted(from, 'switch');
    await started.resetLocation();
    await started.use(from);
    expect(await started.leftBehind(false)).toMatchObject([
      { what: 'library', folder: from, complete: path.join(root, 'new') },
    ]);
  });

  it('says both when the whole default library is opened without being asked for', async () => {
    const started = await interrupted(old, 'switch');
    const both = [{ what: 'library', folder: old, complete: path.join(root, 'new') }];
    expect(library.dataDir()).toBe(old);
    expect(await started.leftBehind(false)).toMatchObject(both);
    expect(await started.leftBehind(true)).toEqual([]);
    await started.resetLocation();
    library = await openAtStart(settingsFile, old);
    const again = moveService({ library, settingsFile, defaultDir: old });
    await again.removeLeftover();
    expect(await again.leftBehind(false)).toEqual([]);
  });

  it('says it of the default library when another is in its place by now', async () => {
    const started = await interrupted(old, 'reopen');
    await importBytes(library, root, 'mine.osz', oneSet);
    await started.resetLocation();
    library = await openAtStart(settingsFile, old);
    const again = moveService({ library, settingsFile, defaultDir: old });
    const [left] = await again.leftBehind(false);
    expect(left).toMatchObject({ what: 'library', complete: path.join(root, 'new') });
    expect(await readFile(path.join(left!.folder, 'settings.json'), 'utf8')).toBe('portable');
  });

  it('says both once when the default library was put back at the next start', async () => {
    const started = await interrupted(old, 'reopen');
    await started.resetLocation();
    library = await openAtStart(settingsFile, old);
    expect(await library.listBeatmapSets()).toHaveLength(1);
    const again = moveService({ library, settingsFile, defaultDir: old });
    expect(await again.leftBehind(false)).toMatchObject([
      { what: 'library', folder: old, complete: path.join(root, 'new') },
    ]);
    expect(await again.leftBehind(true)).toEqual([]);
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
