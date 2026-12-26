/** Pointing the application at an existing library folder (`library.checkUse`, `library.use`). */
import { existsSync } from 'node:fs';
import { chmod, mkdir, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DataPaths } from '../src/data-dir.ts';
import { OrdError } from '../src/errors.ts';
import { overlapsAny } from '../src/installs/folder-overlap.ts';
import { LibraryLocationService } from '../src/library/library-location.ts';
import { readLibrarySetting } from '../src/library/library-setting.ts';
import type { LibraryLocationOptions } from '../src/library/library-location.ts';
import type { LibraryService } from '../src/library/library.ts';
import { osrFile } from '../../../test-support/osr.ts';
import {
  importBytes,
  makeTempRoot,
  makeZip,
  openTestLibrary,
  removeTempRoot,
  sampleOsuFile,
} from './helpers.ts';
import { until } from '../../../test-support/timing.ts';
import { moveFolder } from '../../../test-support/move-folder.ts';

let root: string;
let defaultDir: string;
let otherDir: string;
let settingsFile: string;
let cacheDir: string;
let osuDir: string;
let library: LibraryService;
let switched: DataPaths[];
let switchKinds: string[];

function service(options: Partial<LibraryLocationOptions> = {}): LibraryLocationService {
  return new LibraryLocationService({
    library,
    settingsFile,
    defaultDir,
    fixed: false,
    memory: { confirmed: [], passedOver: null },
    cacheDir,
    overlapsOsu: (folder) => overlapsAny([osuDir], folder),
    onSwitch: (paths, kind) => {
      switched.push(paths);
      switchKinds.push(kind);
    },
    onProgress: () => {},
    warn: () => {},
    ...options,
  });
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
  otherDir = path.join(root, 'other', 'library');
  settingsFile = path.join(root, 'settings', 'app-settings.json');
  cacheDir = path.join(root, 'cache');
  osuDir = path.join(root, 'osu');
  await mkdir(cacheDir, { recursive: true });
  await mkdir(osuDir, { recursive: true });
  switched = [];
  switchKinds = [];
  library = (await openTestLibrary(defaultDir)).library;
  // The library of another computer: a set, a replay, a project and a layout preset.
  const other = (await openTestLibrary(otherDir)).library;
  const set = makeZip([{ name: 'a.osu', data: sampleOsuFile() }]);
  expect((await importBytes(other, root, 'Set.osz', set)).ok).toBe(true);
  expect((await importBytes(other, root, 'play.osr', osrFile())).ok).toBe(true);
  for (const folder of ['projects', 'layout-presets']) {
    await mkdir(path.join(otherDir, folder), { recursive: true });
    await writeFile(path.join(otherDir, folder, `${'a'.repeat(32)}.json`), '{}');
  }
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('library.checkUse', () => {
  it('accepts a library and says what it holds, changing nothing', async () => {
    const check = await service().checkUse(otherDir);
    expect(check).toEqual({
      target: otherDir,
      problem: null,
      holds: { songs: 1, skins: 0, replays: 1, projects: 1, layoutPresets: 1 },
    });
    expect(await readLibrarySetting(settingsFile)).toBeNull();
    expect(switched).toEqual([]);
  });

  it('reports the first problem, in the documented order', async () => {
    const file = path.join(root, 'a-file');
    await writeFile(file, 'x');
    const plain = path.join(root, 'plain');
    await mkdir(path.join(plain, 'songs'), { recursive: true });
    const problem = async (target: string, options: Partial<LibraryLocationOptions> = {}) =>
      (await service(options).checkUse(target)).problem;
    expect(await problem(otherDir, { fixed: true })).toBe('fixed');
    expect(await problem(defaultDir)).toBe('same');
    expect(await problem(file)).toBe('notFolder');
    expect(await problem(path.join(root, 'missing'))).toBe('notFolder');
    expect(await problem(plain)).toBe('notLibrary');
    expect(await problem(root)).toBe('notLibrary');
    // Never the other folders of the application, or an osu! folder.
    for (const [folder, expected] of [
      [osuDir, 'overlapsOsu'],
      [cacheDir, 'overlapsCache'],
    ] as const) {
      await mkdir(path.join(folder, 'lib'), { recursive: true });
      for (const name of ['songs', 'skins', 'replays']) {
        await mkdir(path.join(folder, 'lib', name), { recursive: true });
      }
      expect(await problem(path.join(folder, 'lib'))).toBe(expected);
    }
  });

  it.each(['songs', 'replays', 'assets', 'style-drafts'])(
    'refuses a library whose %s folder is a link into an osu! folder, there or not yet',
    async (name) => {
      const before = await readdir(osuDir, { recursive: true });
      for (const target of [osuDir, path.join(osuDir, 'not yet')]) {
        await rm(path.join(otherDir, name), { recursive: true, force: true });
        await symlink(target, path.join(otherDir, name), 'junction');
        const needed = name === 'songs' || name === 'replays';
        const expected = needed && target !== osuDir ? 'notLibrary' : 'overlapsOsu';
        expect((await service().checkUse(otherDir)).problem).toBe(expected);
        expect(await errorCode(service().use(otherDir))).toBe('BAD_REQUEST');
      }
      expect(await readdir(osuDir, { recursive: true })).toEqual(before);
      expect(library.dataDir()).toBe(defaultDir);
    },
  );

  it('accepts a library whose folder is a link to another disk', async () => {
    const disk = path.join(root, 'big disk');
    await moveFolder(path.join(otherDir, 'songs'), disk);
    await symlink(disk, path.join(otherDir, 'songs'), 'junction');
    expect(await service().checkUse(otherDir)).toMatchObject({
      problem: null,
      holds: { songs: 1 },
    });
  });

  it('refuses a folder that holds the library in use, or is inside it', async () => {
    const inside = path.join(defaultDir, 'nested');
    for (const name of ['songs', 'skins', 'replays']) {
      await mkdir(path.join(inside, name), { recursive: true });
    }
    expect((await service().checkUse(inside)).problem).toBe('overlapsLibrary');
    const parent = path.dirname(defaultDir);
    for (const name of ['songs', 'skins', 'replays']) {
      await mkdir(path.join(parent, name), { recursive: true });
    }
    expect((await service().checkUse(parent)).problem).toBe('overlapsLibrary');
  });

  it('refuses a relative path', async () => {
    expect(await errorCode(service().checkUse('relative/library'))).toBe('BAD_REQUEST');
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'cannot read a folder it is not allowed to',
    async () => {
      const locked = path.join(root, 'locked');
      await mkdir(locked);
      await chmod(locked, 0o000);
      try {
        expect((await service().checkUse(locked)).problem).toBe('unreadable');
      } finally {
        await chmod(locked, 0o755);
      }
    },
  );
});

describe('library.use', () => {
  it('opens the folder and remembers it, copying, moving and deleting nothing', async () => {
    const before = await readdir(defaultDir, { recursive: true });
    const location = await service().use(otherDir);
    expect(location).toMatchObject({ path: otherDir, isDefault: false });
    expect(switched.map((paths) => paths.root)).toEqual([otherDir]);
    // Another library that was there already, not the same one in another place.
    expect(switchKinds).toEqual(['use']);
    expect(await readLibrarySetting(settingsFile)).toBe(otherDir);
    expect(library.dataDir()).toBe(otherDir);
    expect((await library.listBeatmapSets()).length).toBe(1);
    expect((await library.listReplays()).length).toBe(1);
    // Neither folder lost or gained a file.
    expect(await readdir(defaultDir, { recursive: true })).toEqual(before);
    expect(existsSync(path.join(otherDir, 'projects', `${'a'.repeat(32)}.json`))).toBe(true);
  });

  it('names the default folder by the absence of a setting', async () => {
    await service().use(otherDir);
    await service().use(defaultDir);
    expect(await readLibrarySetting(settingsFile)).toBeNull();
    expect(library.dataDir()).toBe(defaultDir);
  });

  it('refuses a folder that is not a library, and changes nothing', async () => {
    const plain = path.join(root, 'plain');
    await mkdir(plain);
    expect(await errorCode(service().use(plain))).toBe('BAD_REQUEST');
    expect(await errorCode(service().use(path.join(root, 'missing')))).toBe('BAD_REQUEST');
    expect(await errorCode(service({ fixed: true }).use(otherDir))).toBe('BAD_REQUEST');
    expect(await readLibrarySetting(settingsFile)).toBeNull();
    expect(library.dataDir()).toBe(defaultDir);
    expect(switched).toEqual([]);
  });

  it('keeps the old setting and library when the folder cannot be opened', async () => {
    await mkdir(path.dirname(settingsFile), { recursive: true });
    // The index of replays cannot be written: opening the library fails after the check passed.
    const broken = service({
      library: {
        ...library,
        exclusively: (task) => library.exclusively(task),
        relocate: async () => {
          throw new Error('cannot open');
        },
        dataDir: () => defaultDir,
      } as LibraryService,
    });
    await expect(broken.use(otherDir)).rejects.toThrow('cannot open');
    expect(await readLibrarySetting(settingsFile)).toBeNull();
    expect(switched).toEqual([]);
    // Later uses work: the failure left the service idle.
    expect((await service().use(otherDir)).path).toBe(otherDir);
  });

  it('is refused while another change of the folder runs', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const busy = service({
      pauseBackground: async () => {
        await gate;
        return () => {};
      },
    });
    const first = busy.use(otherDir);
    await until(() => busy.moving, { what: 'the first change of the folder to start' });
    expect(busy.moving).toBe(true);
    expect(await errorCode(busy.use(otherDir))).toBe('LIBRARY_MOVING');
    release();
    await first;
    expect(busy.moving).toBe(false);
  });
});
