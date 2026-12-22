import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  chmod,
  mkdir,
  readdir,
  readFile,
  rename,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import type { MoveProgress } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { osrFile } from '../../../test-support/osr.ts';
import { snapshotTree } from '../../../test-support/stable-install.ts';
import type { DataPaths } from '../src/data-dir.ts';
import { OrdError } from '../src/errors.ts';
import { spaceMargin } from '../src/fs/free-space.ts';
import { caseInsensitiveAt, overlapsAny } from '../src/installs/folder-overlap.ts';
import { LIBRARY_SUBFOLDER, LibraryLocationService } from '../src/library/library-location.ts';
import {
  isAsideOf,
  readLibrarySetting,
  readLibrarySettings,
} from '../src/library/library-setting.ts';
import { resolveLibraryDir } from '../src/library/library-entry.ts';
import type { LibraryLocationOptions, MoveStep } from '../src/library/library-location.ts';
import type { LibraryService } from '../src/library/library.ts';
import {
  importBytes,
  makeTempRoot,
  makeZip,
  openTestLibrary,
  outcome,
  removeTempRoot,
  sampleOsuFile,
} from './helpers.ts';

let root: string;
let defaultDir: string;
let settingsFile: string;
let cacheDir: string;
let osuDir: string;
let library: LibraryService;
let progress: MoveProgress[];
let switched: DataPaths[];
let warnings: string[];

function service(options: Partial<LibraryLocationOptions> = {}): LibraryLocationService {
  return new LibraryLocationService({
    library,
    settingsFile,
    defaultDir,
    fixed: false,
    memory: { confirmed: [], passedOver: null },
    cacheDir,
    overlapsOsu: (folder) => overlapsAny([osuDir], folder),
    onSwitch: (paths) => switched.push(paths),
    onProgress: (step) => progress.push(step),
    warn: (message) => warnings.push(message),
    ...options,
  });
}

/** What the folder holds: each file's contents and each folder, without times. */
async function contents(dir: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  for (const relative of (await readdir(dir, { recursive: true })).sort()) {
    const file = path.join(dir, relative);
    found[relative.split(path.sep).join('/')] = (await stat(file)).isFile()
      ? createHash('sha256')
          .update(await readFile(file))
          .digest('hex')
      : 'dir';
  }
  return found;
}

/** The lists the library hands out (all of them, as the library screen shows them). */
async function lists(): Promise<unknown> {
  return {
    sets: await library.listBeatmapSets(),
    skins: await library.listSkins(),
    replays: await library.listReplays(),
  };
}

async function errorCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return 'ok';
  } catch (error) {
    return error instanceof OrdError ? error.code : `not an OrdError: ${String(error)}`;
  }
}

beforeEach(async () => {
  root = await makeTempRoot();
  defaultDir = path.join(root, 'app', 'library');
  settingsFile = path.join(root, 'settings', 'app-settings.json');
  cacheDir = path.join(root, 'cache');
  osuDir = path.join(root, 'osu');
  await mkdir(cacheDir, { recursive: true });
  await mkdir(osuDir, { recursive: true });
  progress = [];
  switched = [];
  warnings = [];
  library = (await openTestLibrary(defaultDir)).library;
  const set = makeZip([
    { name: 'a.osu', data: sampleOsuFile() },
    { name: 'audio.mp3', data: 'audio' },
    { name: 'sb/deep/star.png', data: 'star' },
  ]);
  expect((await importBytes(library, root, 'Set.osz', set)).ok).toBe(true);
  const skin = makeZip([{ name: 'skin.ini', data: '[General]\nName: S\n' }]);
  expect((await importBytes(library, root, 'Skin.osk', skin)).ok).toBe(true);
  expect((await importBytes(library, root, 'play.osr', osrFile())).ok).toBe(true);
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('library.location', () => {
  it('says where the library is and how much it holds', async () => {
    const location = await service().location();
    const files = Object.entries(await contents(defaultDir)).filter(([, kind]) => kind !== 'dir');
    expect(location).toMatchObject({
      path: defaultDir,
      defaultPath: defaultDir,
      isDefault: true,
      fixed: false,
      files: files.length,
    });
    expect(location.bytes).toBeGreaterThan(0);
  });
});

describe('library.checkMove', () => {
  const problem = async (target: string, options: Partial<LibraryLocationOptions> = {}) =>
    (await service(options).checkMove(target)).problem;

  it('accepts a new or empty folder, and says what the move would copy', async () => {
    const empty = path.join(root, 'empty');
    await mkdir(empty);
    const check = await service().checkMove(path.join(root, 'new', 'library'));
    expect(check).toMatchObject({ target: path.join(root, 'new', 'library'), problem: null });
    expect(check.files).toBe((await service().location()).files);
    expect(check.freeBytes).toBeGreaterThan(0);
    expect(await problem(empty)).toBeNull();
    // Nothing was created or left behind.
    expect(existsSync(path.join(root, 'new'))).toBe(false);
    expect(await readdir(empty)).toEqual([]);
  });

  it('takes a path that differs only in case as the same folder where the file system ignores case', async () => {
    const insensitive = await caseInsensitiveAt(root);
    // Windows keeps no two folders apart by their case: this is the check that matters there.
    if (process.platform === 'win32') expect(insensitive).toBe(true);
    const shouted = path.join(root, 'APP', 'LIBRARY');
    if (insensitive) {
      expect(await problem(shouted)).toBe('same');
      expect(await problem(path.join(root, 'app', 'LIBRARY', 'songs'))).toBe('insideLibrary');
    } else {
      // Another folder, which does not exist: a new place for the library.
      expect(await problem(shouted)).toBeNull();
    }
  });

  it('reports the first problem, in the documented order', async () => {
    const file = path.join(root, 'a-file');
    await writeFile(file, 'x');
    const full = path.join(root, 'full');
    await mkdir(full);
    await writeFile(path.join(full, 'thing'), 'x');
    await mkdir(path.join(cacheDir, 'full'));
    await writeFile(path.join(cacheDir, 'full', 'thing'), 'x');
    expect(await problem(path.join(root, 'new'), { fixed: true })).toBe('fixed');
    expect(await problem(defaultDir)).toBe('same');
    expect(await problem(path.join(defaultDir, 'songs'))).toBe('insideLibrary');
    expect(await problem(path.join(osuDir, 'inside'))).toBe('overlapsOsu');
    // Not empty either, but overlapping the cache comes first.
    expect(await problem(path.join(cacheDir, 'full'))).toBe('overlapsCache');
    expect(await problem(file)).toBe('notFolder');
    expect(await problem(path.join(file, 'library'))).toBe('notFolder');
    // A folder with things in it, whose folder for the library has things in it too.
    await mkdir(path.join(full, LIBRARY_SUBFOLDER));
    await writeFile(path.join(full, LIBRARY_SUBFOLDER, 'thing'), 'x');
    expect(await problem(full)).toBe('notEmpty');
    expect(await problem(path.join(root, 'new'), { freeSpace: async () => 10 })).toBe('noSpace');
    // The library's size is not enough: a margin is kept free.
    const { bytes } = await service().location();
    const margin = spaceMargin(bytes);
    expect(margin).toBe(100 * 1024 * 1024);
    expect(spaceMargin(10 * 1024 ** 3)).toBe(512 * 1024 ** 2);
    const space = (free: number) => ({ freeSpace: async () => free });
    expect(await problem(path.join(root, 'new'), space(bytes))).toBe('noSpace');
    expect(await problem(path.join(root, 'new'), space(bytes + margin - 1))).toBe('noSpace');
    expect(await problem(path.join(root, 'new'), space(bytes + margin))).toBeNull();
    // An unknown free space does not stop a move.
    expect(await problem(path.join(root, 'new'), { freeSpace: async () => null })).toBeNull();
  });

  it('uses a new folder inside a chosen folder that holds other things', async () => {
    const full = path.join(root, 'full');
    await mkdir(full);
    await writeFile(path.join(full, 'thing'), 'x');
    const inside = path.join(full, LIBRARY_SUBFOLDER);
    expect(await service().checkMove(full)).toMatchObject({ target: inside, problem: null });
    // Nothing was created.
    expect(await readdir(full)).toEqual(['thing']);
    // The library's own folder's parent holds the library: a new folder beside it.
    expect(await service().checkMove(path.join(root, 'app'))).toMatchObject({
      target: path.join(root, 'app', LIBRARY_SUBFOLDER),
      problem: null,
    });
    // An empty folder of that name is used.
    await mkdir(inside);
    expect(await service().checkMove(full)).toMatchObject({ target: inside, problem: null });
    // The library folder itself, and a file, are reported as they are.
    expect(await service().checkMove(defaultDir)).toMatchObject({
      target: defaultDir,
      problem: 'same',
    });
    expect(await service().checkMove(path.join(full, 'thing'))).toMatchObject({
      target: path.join(full, 'thing'),
      problem: 'notFolder',
    });
  });

  it('reports a folder that contains the library, through the folder made inside', async () => {
    const outer = path.join(root, 'outer');
    await service().move(path.join(outer, LIBRARY_SUBFOLDER, 'library'));
    expect(await service().checkMove(outer)).toMatchObject({
      target: path.join(outer, LIBRARY_SUBFOLDER),
      problem: 'containsLibrary',
    });
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'reports a folder that cannot be written',
    async () => {
      const locked = path.join(root, 'locked');
      await mkdir(locked);
      await chmod(locked, 0o555);
      try {
        expect(await problem(path.join(locked, 'library'))).toBe('notWritable');
        expect(await problem(locked)).toBe('notWritable');
        // A folder that cannot even be looked into.
        await chmod(locked, 0o000);
        expect(await problem(path.join(locked, 'library'))).toBe('notWritable');
      } finally {
        await chmod(locked, 0o755);
      }
    },
  );

  it('refuses a relative path', async () => {
    expect(await errorCode(service().checkMove('relative/folder'))).toBe('BAD_REQUEST');
  });
});

describe('library.move', () => {
  it('copies everything, switches, removes the old folder and lists the same', async () => {
    const before = await contents(defaultDir);
    const listed = await lists();
    const target = path.join(root, 'moved', 'library');
    const location = await service().move(target);
    expect(location).toMatchObject({ path: target, isDefault: false });
    expect(await contents(target)).toEqual(before);
    expect(existsSync(defaultDir)).toBe(false);
    // Nothing left beside it either (the folder renamed aside is gone).
    expect(await readdir(path.dirname(defaultDir))).toEqual([]);
    expect(await readLibrarySetting(settingsFile)).toBe(target);
    expect(library.dataDir()).toBe(target);
    expect(switched.map((paths) => paths.root)).toEqual([target]);
    expect(await lists()).toEqual(listed);
    // Every phase reports, and ends with all its files.
    const files = (await service().location()).files;
    for (const phase of ['copy', 'verify', 'remove'] as const) {
      const last = progress.filter((step) => step.phase === phase).at(-1);
      expect(last).toMatchObject({ done: files, total: files });
    }
    // The library works in its new folder.
    expect(
      outcome(await importBytes(library, root, 'two.osr', osrFile({ score: 2 }))),
    ).toMatchObject({ ok: true });
    expect(await readdir(path.join(target, 'replays'))).toHaveLength(3);
    expect(warnings).toEqual([]);
  });

  it('moves the drafts of style folders with the library, and says it was a move', async () => {
    const hash = 'a'.repeat(64);
    const drafts = path.join(defaultDir, 'style-drafts');
    await mkdir(path.join(drafts, hash, 'images'), { recursive: true });
    await writeFile(path.join(drafts, hash, 'style.json'), '{}');
    await writeFile(path.join(drafts, hash, 'images', 'a.png'), 'png');
    await writeFile(path.join(drafts, `${hash}.ordstyle`), 'archive');
    const before = await contents(defaultDir);
    const kinds: string[] = [];
    const target = path.join(root, 'moved', 'library');
    await service({
      onSwitch: (paths, kind) => {
        switched.push(paths);
        kinds.push(kind);
      },
    }).move(target);
    const after = await contents(target);
    expect(after).toEqual(before);
    expect(Object.keys(after)).toEqual(
      expect.arrayContaining([
        'style-drafts',
        `style-drafts/${hash}`,
        `style-drafts/${hash}.ordstyle`,
        `style-drafts/${hash}/images/a.png`,
      ]),
    );
    expect(switched[0]!.styleDrafts).toBe(path.join(target, 'style-drafts'));
    expect(kinds).toEqual(['move']);
  });

  it('moves back to the default folder, which the setting then names no more', async () => {
    const listed = await lists();
    const target = path.join(root, 'elsewhere');
    await service().move(target);
    const back = await service().resetLocation();
    expect(back).toMatchObject({ path: defaultDir, isDefault: true });
    expect(await readLibrarySetting(settingsFile)).toBeNull();
    expect(existsSync(target)).toBe(false);
    expect(await lists()).toEqual(listed);
    // Already there: nothing happens.
    progress = [];
    expect((await service().resetLocation()).path).toBe(defaultDir);
    expect(progress).toEqual([]);
  });

  it('moves back to a default folder that holds only the empty folders of a library', async () => {
    const listed = await lists();
    const target = path.join(root, 'elsewhere');
    await service().move(target);
    // A run opened the default folder while the chosen one was missing.
    await openTestLibrary(defaultDir);
    expect((await readdir(defaultDir)).length).toBeGreaterThan(0);
    expect((await service().resetLocation()).path).toBe(defaultDir);
    expect(await lists()).toEqual(listed);
    // Anything more is not empty, and only the default folder is taken as it is.
    const full = path.join(root, 'full');
    await service().move(path.join(root, 'third'));
    await mkdir(path.join(defaultDir, 'songs', 'x'), { recursive: true });
    expect(await errorCode(service().resetLocation())).toBe('TARGET_NOT_EMPTY');
    await openTestLibrary(full);
    expect(await errorCode(service().move(full))).toBe('TARGET_NOT_EMPTY');
  });

  it.skipIf(process.platform === 'win32')(
    'moves back to the default folder under its own spelling when named through a link',
    async () => {
      const listed = await lists();
      await service().move(path.join(root, 'elsewhere'));
      const link = path.join(root, 'link');
      await symlink(path.dirname(defaultDir), link);
      const location = await service().move(path.join(link, path.basename(defaultDir)));
      expect(location).toMatchObject({ path: defaultDir, isDefault: true });
      expect(library.dataDir()).toBe(defaultDir);
      expect(await readLibrarySetting(settingsFile)).toBeNull();
      expect(await lists()).toEqual(listed);
    },
  );

  it('moves into the folder the check answered with, and takes the folder given as it is', async () => {
    const listed = await lists();
    const full = path.join(root, 'full');
    await mkdir(full);
    await writeFile(path.join(full, 'thing'), 'x');
    // A move is given the folder the check answered with; the chosen one is refused.
    expect(await errorCode(service().move(full))).toBe('TARGET_NOT_EMPTY');
    const { target } = await service().checkMove(full);
    const location = await service().move(target);
    expect(location).toMatchObject({ path: path.join(full, LIBRARY_SUBFOLDER) });
    expect((await readdir(full)).sort()).toEqual([LIBRARY_SUBFOLDER, 'thing']);
    expect(await lists()).toEqual(listed);
  });

  const stepFailures: [string, string, RegExp][] = [
    ['ENOSPC', 'NO_SPACE', /ran out of space; nothing was moved/],
  ];
  // On Windows a refused permission means a file in use (see the lock test above).
  if (process.platform !== 'win32') {
    stepFailures.push(['EACCES', 'WRITE_FAILED', /permission denied.*nothing was moved/]);
  }
  it.each(stepFailures)(
    'tells a %s of a step of the move like every other failure',
    async (code, expected, message) => {
      const failing = service({
        beforeStep: (step) => {
          if (step === 'copy') throw Object.assign(new Error(`${code}: injected`), { code });
        },
      });
      await expect(failing.move(path.join(root, 'n'))).rejects.toMatchObject({
        code: expected,
        message: expect.stringMatching(message),
      });
    },
  );

  it('fails with the code of the problem, and while a move runs', async () => {
    const full = path.join(root, 'full');
    await mkdir(full);
    await writeFile(path.join(full, 'thing'), 'x');
    expect(await errorCode(service().move(full))).toBe('TARGET_NOT_EMPTY');
    expect(await errorCode(service({ freeSpace: async () => 1 }).move(path.join(root, 'n')))).toBe(
      'NO_SPACE',
    );
    expect(await errorCode(service().move(defaultDir))).toBe('BAD_REQUEST');
    expect(await errorCode(service({ fixed: true }).move(path.join(root, 'n')))).toBe(
      'BAD_REQUEST',
    );

    // A second move and the library's own changes wait for nothing: they are refused.
    let release: () => void = () => {};
    const paused = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reached: () => void = () => {};
    const atCopy = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const moving = service({
      beforeStep: async (step) => {
        if (step === 'copy') {
          reached();
          await paused;
        }
      },
    });
    const first = moving.move(path.join(root, 'first'));
    await atCopy;
    expect(moving.moving).toBe(true);
    expect(await errorCode(moving.move(path.join(root, 'second')))).toBe('LIBRARY_MOVING');
    expect(await errorCode(service().move(path.join(root, 'third')))).toBe('LIBRARY_MOVING');
    const imported = await importBytes(library, root, 'late.osr', osrFile({ score: 3 }));
    expect(outcome(imported)).toEqual({ ok: false, code: 'LIBRARY_MOVING' });
    expect(
      (await library.deleteItems([{ kind: 'replays', id: 'imported:x' }], async () => {}))[0],
    ).toMatchObject({ ok: false });
    release();
    await first;
    expect(moving.moving).toBe(false);
  });

  it('does not move a library that holds a link to a folder, and names it', async () => {
    const disk = path.join(root, 'big disk');
    const songs = path.join(defaultDir, 'songs');
    await rename(songs, disk);
    await symlink(disk, songs, 'junction');
    const before = await snapshotTree(disk);
    const target = path.join(root, 'target');
    for (const there of [true, false]) {
      if (!there) await rename(disk, `${disk} away`);
      expect(await service().checkMove(target)).toMatchObject({
        problem: 'linkedFolder',
        place: songs,
      });
      await expect(service().move(target)).rejects.toMatchObject({
        code: 'WRITE_FAILED',
        message: expect.stringContaining(songs),
      });
    }
    expect(await snapshotTree(`${disk} away`)).toEqual(before);
    expect(existsSync(target)).toBe(false);
    expect(library.dataDir()).toBe(defaultDir);
  });

  it('does not move or switch the library while an export runs or waits', async () => {
    const exporting = service({ exportsUnfinished: () => true });
    expect(await errorCode(exporting.move(path.join(root, 'target')))).toBe('EXPORT_RUNNING');
    expect(await errorCode(exporting.use(path.join(root, 'target')))).toBe('EXPORT_RUNNING');
    expect(exporting.moving).toBe(false);
    expect(existsSync(path.join(root, 'target'))).toBe(false);
    expect(switched).toEqual([]);
  });

  it('does not move or switch the library while files are being imported', async () => {
    const importing = service({ importRunning: () => true });
    expect(await errorCode(importing.move(path.join(root, 'target')))).toBe('IMPORT_RUNNING');
    expect(await errorCode(importing.use(path.join(root, 'target')))).toBe('IMPORT_RUNNING');
    expect(importing.moving).toBe(false);
    expect(existsSync(path.join(root, 'target'))).toBe(false);
    expect(switched).toEqual([]);
  });

  const steps: [MoveStep, string | undefined][] = [
    ['copy', undefined],
    ['copy', 'songs'],
    ['verify', undefined],
    ['verify', 'replays'],
    ['switch', undefined],
    ['settings', undefined],
    ['reopen', undefined],
  ];

  it.each(steps)(
    'leaves the old folder as it was, and in use, when the %s step fails (%s)',
    async (failing, inFolder) => {
      // A setting of an earlier move, which must survive.
      const current = path.join(root, 'current');
      await service().move(current);
      const before = await snapshotTree(current);
      const settingsBefore = await readFile(settingsFile, 'utf8');
      const listed = await lists();
      const target = path.join(root, 'target', 'library');
      let calls = 0;
      const failingService = service({
        beforeStep: (step, file) => {
          if (step !== failing) return;
          if (inFolder !== undefined && !file?.startsWith(inFolder)) return;
          // The second file of the phase, so some work was done before.
          if (++calls < (file === undefined ? 1 : 2)) return;
          throw new Error(`${step} failed`);
        },
      });
      await expect(failingService.move(target)).rejects.toThrow(`${failing} failed`);
      expect(await snapshotTree(current)).toEqual(before);
      expect(await readFile(settingsFile, 'utf8')).toBe(settingsBefore);
      expect(library.dataDir()).toBe(current);
      expect((await failingService.location()).path).toBe(current);
      expect(await lists()).toEqual(listed);
      // The copy is gone, and the folders made for it.
      expect(existsSync(path.join(root, 'target'))).toBe(false);
      expect(failingService.moving).toBe(false);
      // The library goes on working where it was.
      expect(
        outcome(await importBytes(library, root, 'x.osr', osrFile({ score: 5 }))),
      ).toMatchObject({ ok: true });
      expect(await readdir(path.join(current, 'replays'))).toHaveLength(3);
    },
  );

  it('pauses the background work for the whole move, also when it fails', async () => {
    for (const failing of [false, true]) {
      const events: string[] = [];
      const moving = service({
        pauseBackground: async () => {
          events.push('pause');
          return () => events.push('resume');
        },
        beforeStep: (step) => {
          events.push(step);
          if (failing && step === 'reopen') throw new Error('reopen failed');
        },
      });
      const target = path.join(root, failing ? 'failing' : 'moved');
      await moving.move(target).catch(() => {});
      expect(events[0]).toBe('pause');
      expect(events.at(-1)).toBe('resume');
      expect(events.filter((event) => event === 'resume')).toHaveLength(1);
    }
  });

  it('removes only the copy from an empty folder the user chose, which stays', async () => {
    const chosen = path.join(root, 'chosen');
    await mkdir(chosen);
    const failing = service({
      beforeStep: (step) => {
        if (step === 'verify') throw new Error('verify failed');
      },
    });
    await expect(failing.move(chosen)).rejects.toThrow('verify failed');
    expect(await readdir(chosen)).toEqual([]);
  });

  it('reports a locked old folder as IN_USE, with nothing moved', async () => {
    const before = await snapshotTree(defaultDir);
    const locked = service({
      beforeStep: (step) => {
        if (step === 'switch') {
          throw Object.assign(new Error('resource busy or locked'), { code: 'EBUSY' });
        }
      },
    });
    expect(await errorCode(locked.move(path.join(root, 'target')))).toBe('IN_USE');
    expect(await snapshotTree(defaultDir)).toEqual(before);
    expect(await readLibrarySetting(settingsFile)).toBeNull();
    expect(existsSync(path.join(root, 'target'))).toBe(false);
  });

  /** Fails `step`, always or `times` times, with `error` (a plain one by default). */
  const failAt =
    (failing: MoveStep[], options: { times?: number; code?: string } = {}) =>
    (step: MoveStep) => {
      if (!failing.includes(step)) return;
      if (options.times !== undefined && options.times-- <= 0) return;
      throw Object.assign(new Error(`${step} failed`), options.code ? { code: options.code } : {});
    };

  /** The folders beside `folder` that a move renamed aside. */
  const asideOf = async (folder: string) =>
    (await readdir(path.dirname(folder))).filter((name) =>
      name.startsWith(`${path.basename(folder)}.ord-moved-`),
    );

  it('retries renaming the old folder back while it is locked', async () => {
    const before = await snapshotTree(defaultDir);
    const fail = failAt(['restore'], { times: 1, code: 'EBUSY' });
    const failing = service({
      beforeStep: (step) => {
        if (step === 'reopen') throw new Error('reopen failed');
        fail(step);
      },
    });
    await expect(failing.move(path.join(root, 'target'))).rejects.toThrow('reopen failed');
    expect(await snapshotTree(defaultDir)).toEqual(before);
    expect(await asideOf(defaultDir)).toEqual([]);
    expect(existsSync(path.join(root, 'target'))).toBe(false);
  });

  it.each([
    ['the old folder cannot be renamed back', ['restore'] as MoveStep[]],
    ['the setting cannot be restored', ['revert'] as MoveStep[]],
    ['neither can be undone', ['restore', 'revert'] as MoveStep[]],
  ])('completes the move when %s', async (_, undoing) => {
    const before = await contents(defaultDir);
    const listed = await lists();
    const target = path.join(root, 'target');
    const fail = failAt(undoing);
    const failing = service({
      beforeStep: (step) => {
        if (step === 'reopen') throw new Error('reopen failed');
        fail(step);
      },
    });
    expect((await failing.move(target)).path).toBe(target);
    expect(await contents(target)).toEqual(before);
    expect(await readLibrarySetting(settingsFile)).toBe(target);
    expect(library.dataDir()).toBe(target);
    expect(await lists()).toEqual(listed);
    // The old folder, wherever it was left, is removed as after any move.
    expect(existsSync(defaultDir)).toBe(false);
    expect(await asideOf(defaultDir)).toEqual([]);
    expect(warnings).toContain(
      'A step of the library move failed and could not be undone; the move was completed.',
    );
  });

  it('removes nothing and reports the first error when the move can go neither way', async () => {
    const before = await contents(defaultDir);
    const listed = await lists();
    const target = path.join(root, 'target');
    const broken: LibraryService = {
      ...library,
      relocate: async () => {
        throw new Error('relocate failed');
      },
    };
    const failing = service({ library: broken, beforeStep: failAt(['restore']) });
    await expect(failing.move(target)).rejects.toThrow('relocate failed');
    // Both the copy and the old folder (still aside) are complete.
    expect(await contents(target)).toEqual(before);
    const [aside] = await asideOf(defaultDir);
    expect(aside).toBeDefined();
    expect(await contents(path.join(root, 'app', aside!))).toEqual(before);
    expect(failing.moving).toBe(false);
    // Nothing changes the library (or makes its folder anew) until the next start.
    const refused = await importBytes(library, root, 'late.osr', osrFile({ score: 9 }));
    expect(outcome(refused)).toEqual({ ok: false, code: 'RESTART_REQUIRED' });
    const deleted = await library.deleteItems(
      [{ kind: 'replays', id: 'imported:x' }],
      async () => {},
    );
    expect(deleted[0]).toMatchObject({ ok: false, error: { code: 'RESTART_REQUIRED' } });
    expect(await errorCode(service().move(path.join(root, 'again')))).toBe('RESTART_REQUIRED');
    expect(existsSync(defaultDir)).toBe(false);
    // This run's library still names the old folder; the setting names the copy.
    expect(library.dataDir()).toBe(defaultDir);
    expect(await readLibrarySettings(settingsFile)).toEqual({
      dir: target,
      movedFrom: path.join(root, 'app', aside!),
    });

    // The next start opens the copy with every item and removes the old folder.
    const opened = await resolveLibraryDir({
      settingsFile,
      defaultDir,
      fixed: false,
      memory: { confirmed: [], passedOver: null },
      warn: (message) => warnings.push(message),
    });
    expect(opened).toBe(target);
    library = (await openTestLibrary(opened)).library;
    expect(await lists()).toEqual(listed);
    await service().removeLeftover();
    expect(await asideOf(defaultDir)).toEqual([]);
    expect(await readLibrarySettings(settingsFile)).toEqual({ dir: target, movedFrom: null });
    expect(
      outcome(await importBytes(library, root, 'after.osr', osrFile({ score: 10 }))),
    ).toMatchObject({ ok: true });
  });

  it('leaves the setting on the copy when the old folder cannot be renamed back', async () => {
    const current = path.join(root, 'current');
    await service().move(current);
    const listed = await lists();
    const before = await contents(current);
    const target = path.join(root, 'target');
    const failing = service({
      beforeStep: (step) => {
        if (step === 'reopen') throw new Error('reopen failed');
        failAt(['restore', 'forward'])(step);
      },
    });
    await expect(failing.move(target)).rejects.toThrow('reopen failed');
    expect(await readLibrarySetting(settingsFile)).toBe(target);
    // The next start opens the copy, with every item, and removes the old folder left aside.
    const opened = await resolveLibraryDir({
      settingsFile,
      defaultDir,
      fixed: false,
      memory: { confirmed: [], passedOver: null },
      warn: (message) => warnings.push(message),
    });
    expect(opened).toBe(target);
    expect(await contents(target)).toEqual(before);
    library = (await openTestLibrary(opened)).library;
    expect(await lists()).toEqual(listed);
    await service().removeLeftover();
    expect(await asideOf(current)).toEqual([]);
    expect(await readLibrarySettings(settingsFile)).toEqual({ dir: target, movedFrom: null });
  });

  it.each([
    [
      'ENOSPC',
      'NO_SPACE',
      /ran out of space; the move was not finished \(a complete copy .* restart the application\)\./,
    ],
    [
      'EBUSY',
      'IN_USE',
      /in use, so the move was not finished \(a complete copy .* restart the application\)\./,
    ],
  ])(
    'does not say nothing was moved when the move had to be completed and could not be (%s)',
    async (code, expected, message) => {
      const target = path.join(root, 'target');
      const failing = service({
        beforeStep: (step) => {
          if (step === 'reopen') {
            throw Object.assign(new Error('reopen failed'), { code });
          }
          failAt(['restore', 'forward'])(step);
        },
      });
      const error = await failing.move(target).catch((caught: unknown) => caught);
      expect(error).toMatchObject({ code: expected, message: expect.stringMatching(message) });
      expect((error as Error).message).toContain(target);
      expect((error as Error).message).not.toContain('nothing was moved');
    },
  );

  it('keeps the move when old files cannot be removed, and says so in the log', async () => {
    const target = path.join(root, 'target');
    const location = await service({
      beforeStep: (step, file) => {
        if (step === 'remove' && file?.endsWith('.osr')) throw new Error('remove failed');
      },
    }).move(target);
    expect(location.path).toBe(target);
    expect(warnings).toEqual(['Some files of the old library folder could not be removed.']);
    expect(library.dataDir()).toBe(target);
    // The setting still names what is left, which the next start removes.
    const [aside] = await asideOf(defaultDir);
    const leftover = path.join(path.dirname(defaultDir), aside!);
    expect((await readLibrarySettings(settingsFile)).movedFrom).toBe(leftover);
    // Another move would forget it: refused until it is gone.
    expect(await errorCode(service().move(path.join(root, 'next')))).toBe('OLD_LIBRARY_LEFT');
    expect(existsSync(path.join(root, 'next'))).toBe(false);
    await service().removeLeftover();
    expect(existsSync(leftover)).toBe(false);
    expect(await readLibrarySettings(settingsFile)).toEqual({ dir: target, movedFrom: null });
    expect(warnings.at(-1)).toMatch(
      /^Removing .*, the old folder of an unfinished library move\.$/,
    );
    expect((await service().move(path.join(root, 'next'))).path).toBe(path.join(root, 'next'));
  });

  it('names the verified copy in the setting before the old folder goes', async () => {
    const before = await contents(defaultDir);
    const target = path.join(root, 'target');
    const seen: { step: MoveStep; setting: string | null }[] = [];
    await service({
      beforeStep: async (step) => {
        if (step !== 'switch' && step !== 'reopen') return;
        const setting = await readLibrarySetting(settingsFile);
        seen.push({ step, setting });
        // Were the application to end here, it would open a complete library.
        expect(await contents(setting ?? defaultDir)).toEqual(before);
      },
    }).move(target);
    expect(seen).toEqual([
      { step: 'switch', setting: target },
      { step: 'reopen', setting: target },
    ]);
  });

  it('removes a leftover only while the library is open where the setting points', async () => {
    const leftover = path.join(root, 'old.ord-moved-0123abcd');
    await mkdir(leftover);
    await writeFile(path.join(leftover, 'keep'), 'x');
    const elsewhere = path.join(root, 'elsewhere');
    await mkdir(path.dirname(settingsFile), { recursive: true });
    await writeFile(
      settingsFile,
      JSON.stringify({ version: 1, libraryDir: elsewhere, movedFrom: leftover }),
    );
    await service().removeLeftover();
    expect(existsSync(path.join(leftover, 'keep'))).toBe(true);
    // A name a move does not give is never removed.
    const named = path.join(root, 'other');
    await mkdir(named);
    await writeFile(settingsFile, JSON.stringify({ version: 1, movedFrom: named }));
    await service().removeLeftover();
    expect(existsSync(named)).toBe(true);
  });
});

describe('resolveLibraryDir', () => {
  const resolve = (fixed = false) =>
    resolveLibraryDir({
      settingsFile,
      defaultDir,
      fixed,
      memory: { confirmed: [], passedOver: null },
      warn: (message) => warnings.push(message),
    });

  it('opens the folder the settings name, the default without one, the fixed one always', async () => {
    expect(await resolve()).toBe(defaultDir);
    const target = path.join(root, 'moved');
    await service().move(target);
    expect(await resolve()).toBe(target);
    expect(await resolve(true)).toBe(defaultDir);
  });

  it('uses the default folder for now when the chosen one is missing', async () => {
    const target = path.join(root, 'gone');
    await service().move(target);
    await removeTempRoot(target);
    expect(await resolve()).toBe(defaultDir);
    expect(await readLibrarySetting(settingsFile)).toBe(target);
    expect(warnings).toHaveLength(1);
  });

  it('renames back a library folder that a move left aside', async () => {
    const chosen = path.join(root, 'chosen');
    await service().move(chosen);
    const before = await contents(chosen);
    const aside = `${chosen}.ord-moved-89abcdef`;
    await rename(chosen, aside);
    expect(await resolve()).toBe(chosen);
    expect(await contents(chosen)).toEqual(before);
    expect(existsSync(aside)).toBe(false);
    expect(warnings.at(-1)).toMatch(/^The library folder was restored from /);
    // The default folder too, when the setting names none.
    await service().resetLocation();
    await rename(defaultDir, `${defaultDir}.ord-moved-01234567`);
    expect(await resolve()).toBe(defaultDir);
    expect(await contents(defaultDir)).toEqual(before);
  });

  it('renames the library back in place of the empty folders a run made', async () => {
    const before = await contents(defaultDir);
    const aside = `${defaultDir}.ord-moved-0a1b2c3d`;
    await rename(defaultDir, aside);
    // A run opened the default folder meanwhile, which made its empty folders.
    await openTestLibrary(defaultDir);
    expect(await readdir(defaultDir)).not.toEqual([]);
    expect(await resolve()).toBe(defaultDir);
    expect(await contents(defaultDir)).toEqual(before);
    expect(existsSync(aside)).toBe(false);
  });

  it('keeps a library folder that holds anything, beside the folder set aside', async () => {
    const aside = `${defaultDir}.ord-moved-0a1b2c3d`;
    await rename(defaultDir, aside);
    await openTestLibrary(defaultDir);
    await writeFile(path.join(defaultDir, 'songs', 'new'), 'x');
    expect(await resolve()).toBe(defaultDir);
    expect(existsSync(path.join(defaultDir, 'songs', 'new'))).toBe(true);
    expect(existsSync(aside)).toBe(true);
  });

  it('restores nothing when more than one folder could be the library', async () => {
    const chosen = path.join(root, 'chosen');
    await service().move(chosen);
    await rename(chosen, `${chosen}.ord-moved-00000001`);
    await mkdir(`${chosen}.ord-moved-00000002`);
    expect(await resolve()).toBe(defaultDir);
    expect(existsSync(chosen)).toBe(false);
    expect(existsSync(`${chosen}.ord-moved-00000001`)).toBe(true);
  });

  it('matches the folders set aside as the file system compares names', () => {
    const folder = path.join(root, 'Library');
    expect(isAsideOf('Library.ord-moved-0123abcd', folder, false)).toBe(true);
    expect(isAsideOf('library.ORD-MOVED-0123abcd', folder, false)).toBe(false);
    expect(isAsideOf('library.ORD-MOVED-0123abcd', folder, true)).toBe(true);
    expect(isAsideOf('Library.ord-moved-0123abcd.bak', folder, true)).toBe(false);
    expect(isAsideOf('Other.ord-moved-0123abcd', folder, true)).toBe(false);
  });

  it('ignores a settings file it cannot use', async () => {
    await mkdir(path.dirname(settingsFile), { recursive: true });
    for (const text of [
      '{',
      '{"version":2,"libraryDir":"/x"}',
      '{"version":1,"libraryDir":"rel"}',
    ]) {
      await writeFile(settingsFile, text);
      expect(await resolve()).toBe(defaultDir);
    }
  });
});
