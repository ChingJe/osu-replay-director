/** The library folder, or the folder of the layout presets, is out of reach while the presets are read. */
import { renameSync, rmSync } from 'node:fs';
import { mkdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  TINY_PNG,
  TINY_PNG_SHA256,
  layoutPresetWithAsset,
  sampleLayoutPreset,
} from '../../../test-support/layout-presets.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { LayoutPresetService } from '../src/layout-presets/service.ts';
import { SettingsStore } from '../src/settings/store.ts';
import { makeTempRoot, removeTempRoot, testStylePacks } from './helpers.ts';

const injected = vi.hoisted(() => ({
  /** Runs once, just before a file is read for the files it names. */
  beforeScan: null as null | (() => void),
  /** Runs once, just before the next look at a layout preset's file. */
  beforeStat: null as null | (() => void),
}));

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  return {
    ...actual,
    stat: async (file: string) => {
      const run = injected.beforeStat;
      if (run !== null && file.endsWith('.json')) {
        injected.beforeStat = null;
        run();
      }
      return actual.stat(file);
    },
  };
});

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();
  return {
    ...actual,
    createReadStream: (...args: Parameters<typeof actual.createReadStream>) => {
      const run = injected.beforeScan;
      if (run !== null && String(args[0]).endsWith('.json')) {
        injected.beforeScan = null;
        run();
      }
      return actual.createReadStream(...args);
    },
  };
});

let root: string;
let library: string;
let away: string;
let presets: LayoutPresetService;
let assets: AssetLibrary;

beforeEach(async () => {
  root = await makeTempRoot();
  library = path.join(root, 'drive', 'library');
  away = path.join(root, 'away');
  await mkdir(library, { recursive: true });
  // Outside the library, so that the files are still listed when it goes.
  assets = new AssetLibrary({
    folder: () => path.join(root, 'assets'),
    inUse: () => presets.assetHashes(),
    // An hour later than the file was added, so that it is no longer "just added".
    now: () => Date.now() + 60 * 60 * 1000,
  });
  presets = new LayoutPresetService({
    stylePacks: testStylePacks(root),
    assets,
    libraryDir: () => library,
    skins: async () => [],
    ffmpegReady: async () => false,
    onChange: () => {},
    warn: () => {},
  });
});

afterEach(async () => {
  injected.beforeScan = null;
  injected.beforeStat = null;
  await removeTempRoot(root);
});

/** Saves a layout preset that uses a picture of the library; its id. */
async function presetWithPicture(): Promise<string> {
  const picture = path.join(root, 'picture.png');
  await writeFile(picture, TINY_PNG);
  await assets.addFile(picture, ['png']);
  return (await presets.save(null, layoutPresetWithAsset())).id;
}

it('does not take the files of the presets for unused when the library goes after the listing', async () => {
  const id = await presetWithPicture();
  for (const ask of [() => assets.unusedFiles([]), () => presets.fileUses()]) {
    injected.beforeScan = () => renameSync(library, away);
    await expect(ask()).rejects.toMatchObject({ code: 'FOLDER_UNREACHABLE' });
    await rename(away, library);
  }
  expect((await assets.unusedFiles([])).files).toEqual([]);
  // A layout preset deleted at that moment uses nothing.
  injected.beforeScan = () => rmSync(path.join(library, 'layout-presets', `${id}.json`));
  expect((await assets.unusedFiles([])).files.map((file) => file.sha256)).toEqual([
    TINY_PNG_SHA256,
  ]);
});

it('does not take them for unused while the library is not there at all', async () => {
  await presetWithPicture();
  await rename(library, away);
  const unreachable = { code: 'FOLDER_UNREACHABLE' };
  await expect(assets.unusedFiles([])).rejects.toMatchObject(unreachable);
  await expect(presets.fileUses()).rejects.toMatchObject(unreachable);
  await expect(presets.unreadableUses()).rejects.toMatchObject(unreachable);
  await expect(presets.save(null, sampleLayoutPreset())).rejects.toMatchObject(unreachable);
  await rename(away, library);
  expect(await presets.list()).toHaveLength(1);
});

it('does not take them for unused while their folder is a link to a drive that is not there', async () => {
  await presetWithPicture();
  const folder = path.join(library, 'layout-presets');
  await rename(folder, away);
  await symlink(away, folder, 'junction');
  expect((await assets.unusedFiles([])).files).toEqual([]);
  await rename(away, path.join(root, 'unplugged'));
  await expect(assets.unusedFiles([])).rejects.toMatchObject({ code: 'FOLDER_UNREACHABLE' });
});

it.each([
  ['listing', () => presets.list()],
  ['reading one', (id: string) => presets.get(id)],
])('is told as out of reach, not as deleted, when it goes during %s', async (_, ask) => {
  const { id } = await presets.save(null, sampleLayoutPreset());
  injected.beforeStat = () => renameSync(library, away);
  await expect(ask(id)).rejects.toMatchObject({ code: 'FOLDER_UNREACHABLE' });
  await rename(away, library);
  injected.beforeStat = () => rmSync(path.join(library, 'layout-presets', `${id}.json`));
  expect(await presets.list()).toEqual([]);
});

it('does not take the files of one preset for unused whose file is a link to a drive that is not there', async () => {
  const id = await presetWithPicture();
  const kept = await presets.save(null, sampleLayoutPreset('Kept'));
  const file = path.join(library, 'layout-presets', `${id}.json`);
  await rm(file);
  await symlink(path.join(root, 'unplugged', 'preset.json'), file, 'junction');
  const unreachable = {
    code: 'FOLDER_UNREACHABLE',
    message: expect.stringContaining(`${id}.json`) as string,
  };
  await expect(assets.unusedFiles([])).rejects.toMatchObject(unreachable);
  await expect(presets.unreadableUses()).rejects.toMatchObject(unreachable);
  expect((await presets.list()).map((entry) => entry.id)).toEqual([kept.id]);
});

it('has no presets, and nothing used, in a library that never had any', async () => {
  expect(await presets.list()).toEqual([]);
  expect(await presets.assetHashes()).toEqual(new Set());
});

it('does not take the files the settings name for unused while the library is not there', async () => {
  const file = path.join(library, 'settings.json');
  const settings = new SettingsStore({
    portableFile: () => file,
    machineFile: path.join(root, 'machine.json'),
    warn: () => {},
  });
  expect(await settings.hashes()).toEqual(new Set());
  await writeFile(file, JSON.stringify({ picture: TINY_PNG_SHA256 }));
  expect(await settings.hashes()).toEqual(new Set([TINY_PNG_SHA256]));
  await rename(library, away);
  await expect(settings.hashes()).rejects.toMatchObject({ code: 'FOLDER_UNREACHABLE' });
  await rm(path.join(away, 'settings.json'));
  await rename(away, library);
  expect(await settings.hashes()).toEqual(new Set());
});
