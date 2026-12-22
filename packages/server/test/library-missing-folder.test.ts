/** A chosen library folder that is not there at the start: the default one opens meanwhile. */
import { mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { LibraryService } from '../src/index.ts';
import { overlapsAny } from '../src/installs/folder-overlap.ts';
import { LibraryLocationService } from '../src/library/library-location.ts';
import type { LibraryLocationOptions } from '../src/library/library-location.ts';
import { resolveLibraryDir } from '../src/library/library-setting.ts';
import {
  importBytes,
  makeTempRoot,
  makeZip,
  openTestLibrary,
  removeTempRoot,
  sampleOsuFile,
} from './helpers.ts';

let root: string;
let settingsFile: string;
let settingsText: string;
let defaultDir: string;
let chosen: string;
let library: LibraryService;
let switched: string[];

beforeEach(async () => {
  root = await makeTempRoot();
  defaultDir = path.join(root, 'library');
  chosen = path.join(root, 'drive', 'My library');
  settingsFile = path.join(root, 'app-settings.json');
  settingsText = JSON.stringify({ version: 1, libraryDir: chosen });
  await writeFile(settingsFile, settingsText);
  switched = [];
});
afterEach(() => removeTempRoot(root));

/** Starts as the application does: the folder resolved, and the library opened in it. */
async function start(more: Partial<LibraryLocationOptions> = {}): Promise<LibraryLocationService> {
  const base = { settingsFile, defaultDir, fixed: false, warn: () => {} };
  ({ library } = await openTestLibrary(await resolveLibraryDir(base)));
  return new LibraryLocationService({
    ...base,
    library,
    cacheDir: path.join(root, 'cache'),
    overlapsOsu: async () => false,
    onSwitch: (paths, kind) => switched.push(`${kind} ${path.dirname(paths.songs)}`),
    onProgress: () => {},
    ...more,
  });
}

/** The drive is connected: the chosen library, holding one set, is there. */
async function connectDrive(): Promise<void> {
  const { library: there } = await openTestLibrary(chosen);
  await importBytes(there, root, 'mine.osz', makeZip([{ name: 'a.osu', data: sampleOsuFile() }]));
}

const sets = async () => (await library.listBeatmapSets()).map((set) => set.id);

it('names the missing folder and keeps the choice, also after imports and tries', async () => {
  const location = await start();
  expect(location.path).toBe(defaultDir);
  expect(await location.missingDir()).toBe(chosen);
  await importBytes(library, root, 'new.osz', makeZip([{ name: 'a.osu', data: sampleOsuFile() }]));
  await expect(location.openChosen()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(location.resetLocation()).resolves.toMatchObject({ path: defaultDir });
  expect(await location.missingDir()).toBe(chosen);
  expect(await readFile(settingsFile, 'utf8')).toBe(settingsText);
  expect(await readdir(root)).not.toContain('drive');
  expect(switched).toEqual([]);
});

it('opens the chosen folder once it is there, without a restart and with nothing moved', async () => {
  const location = await start();
  await importBytes(library, root, 'new.osz', makeZip([{ name: 'a.osu', data: sampleOsuFile() }]));
  await connectDrive();
  expect(await location.openChosen()).toMatchObject({ path: chosen, isDefault: false });
  expect(switched).toEqual([`use ${chosen}`]);
  expect(await sets()).toEqual(['imported:mine']);
  expect(await location.missingDir()).toBeNull();
  expect(await readFile(settingsFile, 'utf8')).toBe(settingsText);
  expect(await readdir(path.join(defaultDir, 'songs'))).toEqual(['new']);
});

it('is not opened when a folder of it leads into osu!', async () => {
  const osu = path.join(root, 'osu');
  await mkdir(osu);
  const location = await start({ overlapsOsu: (folder) => overlapsAny([osu], folder) });
  await connectDrive();
  await rm(path.join(chosen, 'songs'), { recursive: true });
  await symlink(osu, path.join(chosen, 'songs'), 'junction');
  await expect(location.openChosen()).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  expect(location.path).toBe(defaultDir);
  expect(await readdir(osu)).toEqual([]);
});

it('is back by itself at the next start with the drive connected', async () => {
  await start();
  await connectDrive();
  const location = await start();
  expect(location.path).toBe(chosen);
  expect(await location.missingDir()).toBeNull();
  expect(await sets()).toEqual(['imported:mine']);
});

it('is not opened under a running import or export', async () => {
  const location = await start({ exportsUnfinished: () => true, exportsBusy: () => true });
  await connectDrive();
  await expect(location.openChosen()).rejects.toMatchObject({ code: 'EXPORT_RUNNING' });
  expect(location.path).toBe(defaultDir);
});

it('names nothing for the default folder or a fixed one', async () => {
  const fixed = await start({ fixed: true });
  expect(await fixed.missingDir()).toBeNull();
  await writeFile(settingsFile, JSON.stringify({ version: 1 }));
  const location = await start();
  expect(await location.missingDir()).toBeNull();
  await mkdir(chosen, { recursive: true });
  await expect(location.openChosen()).rejects.toMatchObject({ code: 'NOT_FOUND' });
});
