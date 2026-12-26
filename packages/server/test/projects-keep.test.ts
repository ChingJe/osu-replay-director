/** The files the projects and the settings name are kept when unused files are removed. */
import { discard } from './helpers.ts';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TINY_PNG, TINY_PNG_SHA256 } from '../../../test-support/layout-presets.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { ProjectService } from '../src/projects/service.ts';
import { PORTABLE_SETTINGS_FILE, SettingsStore } from '../src/settings/store.ts';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-projects-keep-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const ID_A = 'aaaaaaaaaaaa';
const ID_B = 'bbbbbbbbbbbb';
const META = {
  name: 'T',
  plays: [{ kind: 'replay' as const, hash: 'a'.repeat(32) }],
  title: 'T',
  subtitle: 'S',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 1,
};

async function setup() {
  const projects = new ProjectService({
    assets: {} as never,
    websitePictures: {} as never,
    library: {} as never,
    resolveFile: async () => null,
    appVersion: '0.0.0-test',
    libraryDir: () => root,
    onChange: () => {},
    warn: () => {},
  });
  const settings = new SettingsStore({
    portableFile: () => path.join(root, PORTABLE_SETTINGS_FILE),
    machineFile: path.join(root, 'machine.json'),
    warn: () => {},
  });
  // An hour later than the file was added, so that it is no longer "just added".
  const assets = new AssetLibrary({
    folder: () => path.join(root, 'assets'),
    inUse: async () => [...(await projects.assetHashes()), ...(await settings.hashes())],
    now: () => Date.now() + 60 * 60 * 1000,
  });
  const picture = path.join(root, 'picture.png');
  await writeFile(picture, TINY_PNG);
  await assets.addFile(picture, ['png']);
  return { projects, settings, assets };
}

describe('removing the files nothing uses', () => {
  it('removes a file no project names, and keeps one that a project names', async () => {
    const { projects, assets } = await setup();
    expect((await assets.unusedFiles([])).files).toHaveLength(1);
    await projects.save(ID_A, META, { layout: { picture: TINY_PNG_SHA256 } }, true);
    expect((await assets.unusedFiles([])).files).toEqual([]);
    expect((await assets.removeUnused([], discard)).removed).toBe(0);
    // Whatever the shape that names it, and in any project.
    await projects.save(ID_A, META, { other: 1 }, false);
    await projects.save(
      ID_B,
      { ...META, name: 'Other' },
      { deep: [[{ x: `ord://asset/${TINY_PNG_SHA256}` }]] },
      true,
    );
    expect((await assets.removeUnused([], discard)).removed).toBe(0);
  });

  it('keeps a file a project file of an older form names, and leaves that file as it is', async () => {
    const { assets } = await setup();
    const folder = path.join(root, 'projects');
    await mkdir(folder, { recursive: true });
    // Named by a hash of 32 characters, as the files of projects were before they had ids.
    const old = path.join(folder, `${'0'.repeat(32)}.json`);
    const text = `{"format":"x","version":1,"key":"auto:${'b'.repeat(32)}","project":{"picture":"${TINY_PNG_SHA256}"}}\n`;
    await writeFile(old, text);
    expect((await assets.unusedFiles([])).files).toEqual([]);
    expect((await assets.removeUnused([], discard)).removed).toBe(0);
    expect(await readFile(old, 'utf-8')).toBe(text);
    // Without it the file would be unused.
    await rm(old);
    expect((await assets.removeUnused([], discard)).removed).toBe(1);
  });

  it('keeps a file the portable settings name', async () => {
    const { settings, assets } = await setup();
    await settings.write('portable', { picture: TINY_PNG_SHA256 });
    expect((await assets.removeUnused([], discard)).removed).toBe(0);
    await settings.write('portable', {});
    expect((await assets.removeUnused([], discard)).removed).toBe(1);
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'refuses to remove anything when a project file cannot be read',
    async () => {
      const { projects, assets } = await setup();
      await projects.save(ID_A, META, { a: 1 }, true);
      const [entry] = await projects.list();
      const { chmod } = await import('node:fs/promises');
      const file = path.join(root, 'projects', `${entry!.id}.json`);
      await chmod(file, 0o000);
      try {
        await expect(assets.removeUnused([], discard)).rejects.toThrow();
        await expect(assets.unusedFiles([])).rejects.toThrow();
      } finally {
        await chmod(file, 0o644);
      }
      expect((await assets.removeUnused([], discard)).removed).toBe(1);
    },
  );

  it('does not need the projects folder to exist', async () => {
    const { assets } = await setup();
    await mkdir(path.join(root, 'songs'), { recursive: true });
    expect((await assets.removeUnused([], discard)).removed).toBe(1);
  });
});
