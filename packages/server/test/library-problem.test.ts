import { mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { LibraryService } from '../src/index.ts';
import { sameFolder } from '../src/installs/folder-overlap.ts';
import { LibraryLocationService } from '../src/library/library-location.ts';
import type { LibraryLocationOptions } from '../src/library/library-location.ts';
import { resolveLibraryDir } from '../src/library/library-entry.ts';
import { confirmPlaces } from '../src/library/library-setting.ts';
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

async function start(more: Partial<LibraryLocationOptions> = {}): Promise<LibraryLocationService> {
  const base = {
    settingsFile,
    defaultDir,
    fixed: false,
    memory: { confirmed: [], passedOver: null },
    warn: () => {},
  };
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

async function connectDrive(): Promise<void> {
  const { library: there } = await openTestLibrary(chosen);
  await importBytes(there, root, 'mine.osz', makeZip([{ name: 'a.osu', data: sampleOsuFile() }]));
}

const sets = async () => (await library.listBeatmapSets()).map((set) => set.id);

it('names the missing folder and keeps the choice, also after imports and tries', async () => {
  const location = await start();
  expect(location.path).toBe(defaultDir);
  expect(await location.problem()).toEqual({ kind: 'missing', folder: chosen });
  expect((await location.location()).problem).toEqual({ kind: 'missing', folder: chosen });
  await importBytes(library, root, 'new.osz', makeZip([{ name: 'a.osu', data: sampleOsuFile() }]));
  await expect(location.openChosen()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await location.problem()).toEqual({ kind: 'missing', folder: chosen });
  expect(await readFile(settingsFile, 'utf8')).toBe(settingsText);
  expect(await readdir(root)).not.toContain('drive');
  expect(switched).toEqual([]);
});

it('is given up for the default folder by a reset, also with exports waiting', async () => {
  const location = await start({ exportsUnfinished: () => true });
  await importBytes(library, root, 'new.osz', makeZip([{ name: 'a.osu', data: sampleOsuFile() }]));
  expect(await location.resetLocation()).toMatchObject({ path: defaultDir, problem: null });
  expect(await location.problem()).toBeNull();
  expect(JSON.parse(await readFile(settingsFile, 'utf8'))).toEqual({ version: 1 });
  expect(await sets()).toEqual(['imported:new']);
  expect(switched).toEqual([]);
  await connectDrive();
  expect((await start()).path).toBe(defaultDir);
});

it.each(['', '{"version":1,"libr'])(
  'is asked for again when the file that names it is damaged (%j)',
  async (text) => {
    await writeFile(settingsFile, text);
    const kept = `${settingsFile}.damaged`;
    for (let i = 0; i < 2; i++) {
      const location = await start();
      expect(location.path).toBe(defaultDir);
      expect(await location.problem()).toEqual({ kind: 'damaged', file: kept });
      expect(await readFile(kept, 'utf8')).toBe(text);
    }
    await connectDrive();
    const location = await start();
    expect(await location.use(chosen)).toMatchObject({ path: chosen, problem: null });
    const names = (await readdir(root)).filter((name) => name.startsWith('app-settings.json'));
    expect(names.sort()).toEqual(['app-settings.json', 'app-settings.json.damaged']);
  },
);

it('is given up by a reset after damage too', async () => {
  await writeFile(settingsFile, '');
  const location = await start();
  expect(await location.resetLocation()).toMatchObject({ path: defaultDir, problem: null });
  expect(await (await start()).problem()).toBeNull();
});

it('is opened by trying again when the file that names it could not be read', async () => {
  await connectDrive();
  // A folder in the file's place stands for a file that cannot be read.
  await rm(settingsFile);
  await mkdir(settingsFile);
  const location = await start();
  expect(location.path).toBe(defaultDir);
  expect(await location.problem()).toEqual({ kind: 'unreadable', file: settingsFile });
  await expect(location.openChosen()).rejects.not.toMatchObject({ code: 'NOT_FOUND' });
  await rm(settingsFile, { recursive: true });
  await writeFile(settingsFile, settingsText);
  expect(await location.openChosen()).toMatchObject({ path: chosen, problem: null });
});

it('opens the chosen folder once it is there, without a restart and with nothing moved', async () => {
  const location = await start();
  await importBytes(library, root, 'new.osz', makeZip([{ name: 'a.osu', data: sampleOsuFile() }]));
  await connectDrive();
  expect(await location.openChosen()).toMatchObject({ path: chosen, isDefault: false });
  expect(switched).toEqual([`use ${chosen}`]);
  expect(await sets()).toEqual(['imported:mine']);
  expect(await location.problem()).toBeNull();
  expect(await readFile(settingsFile, 'utf8')).toBe(settingsText);
  expect(await readdir(path.join(defaultDir, 'songs'))).toEqual(['new']);
});

it('is not opened when it came back with a folder that leads into osu!', async () => {
  const osu = path.join(root, 'osu');
  await mkdir(osu);
  const folder = path.join(chosen, 'songs');
  const location = await start({
    lookForOsu: async ([library]) => {
      const leads =
        library!.folder === chosen && (await sameFolder(osu, folder).catch(() => false));
      return { own: leads ? { folder, places: ['songs'] } : null, inside: false, outward: [] };
    },
  });
  expect((await location.problem())?.kind).toBe('missing');
  await connectDrive();
  await rm(path.join(chosen, 'songs'), { recursive: true });
  await symlink(osu, path.join(chosen, 'songs'), 'junction');
  await expect(location.openChosen()).rejects.toMatchObject({
    code: 'WRITE_FAILED',
    message: expect.stringContaining(folder),
  });
  expect(location.path).toBe(defaultDir);
  expect(await readdir(osu)).toEqual([]);
});

it('is back by itself at the next start with the drive connected', async () => {
  await start();
  await connectDrive();
  const location = await start();
  expect(location.path).toBe(chosen);
  expect(await location.problem()).toBeNull();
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
  expect(await fixed.problem()).toBeNull();
  await writeFile(settingsFile, JSON.stringify({ version: 1 }));
  const location = await start();
  expect(await location.problem()).toBeNull();
  await mkdir(chosen, { recursive: true });
  expect(await location.openChosen()).toMatchObject({ path: defaultDir, problem: null });
});

const byNewer = {
  code: 'NEWER_VERSION',
  message:
    'The file that names your library folder was made by a newer version of osu-replay-director. Update the app to open it.',
};

it('stays as it is when a newer version wrote the file that names it, whatever is tried', async () => {
  const newer = JSON.stringify({ version: 2, library: { folder: chosen }, linkedFolders: {} });
  await writeFile(settingsFile, newer);
  await connectDrive();
  const other = path.join(root, 'other');
  await openTestLibrary(other);
  const location = await start({ askLinks: async () => true });
  expect(location.path).toBe(defaultDir);
  const problem = { kind: 'newer', file: settingsFile };
  expect(await location.problem()).toEqual(problem);
  await importBytes(library, root, 'new.osz', makeZip([{ name: 'a.osu', data: sampleOsuFile() }]));
  await expect(location.openChosen()).rejects.toMatchObject(byNewer);
  await expect(location.resetLocation()).rejects.toMatchObject(byNewer);
  await expect(location.use(other)).rejects.toMatchObject(byNewer);
  await expect(location.move(path.join(root, 'moved'))).rejects.toMatchObject(byNewer);
  await expect(confirmPlaces(settingsFile, [other])).rejects.toMatchObject(byNewer);
  expect((await start()).path).toBe(defaultDir);
  expect(await location.problem()).toEqual(problem);
  expect(await sets()).toEqual(['imported:new']);
  expect(switched).toEqual([]);
  expect(await readFile(settingsFile, 'utf8')).toBe(newer);
  expect((await readdir(root)).filter((name) => name.startsWith('app-settings'))).toEqual([
    'app-settings.json',
  ]);
  expect(await readdir(root)).not.toContain('moved');
});

it.each([
  ['no version', {}],
  ['a version that is not whole', { version: 1.5 }],
  ['a version in words', { version: '2' }],
  ['version 0', { version: 0 }],
  ['a version below 0', { version: -1 }],
])('is damaged, not newer, with %s', async (_name, version) => {
  const text = JSON.stringify({ ...version, libraryDir: chosen });
  await writeFile(settingsFile, text);
  const location = await start();
  const kept = `${settingsFile}.damaged`;
  expect(await location.problem()).toEqual({ kind: 'damaged', file: kept });
  expect(await readFile(kept, 'utf8')).toBe(text);
  expect(await location.resetLocation()).toMatchObject({ problem: null });
  expect(JSON.parse(await readFile(settingsFile, 'utf8'))).toEqual({ version: 1 });
});
