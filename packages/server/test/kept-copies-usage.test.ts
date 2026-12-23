/** The files that copies kept of projects and of the library's settings name count as used. */
import { mkdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TINY_PNG, TINY_PNG_SHA256 } from '../../../test-support/layout-presets.ts';
import type { AppServices } from '../src/app-services.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';
import { LibraryRig } from './library-rig.ts';

const PICTURE = TINY_PNG_SHA256;
const LINK = `link-${'c'.repeat(32)}`;
const FREE = 'f'.repeat(64);
const ID = 'aaaaaaaaaaaa';
const META = {
  name: 'Cut',
  plays: [{ kind: 'replay' as const, hash: 'a'.repeat(32) }],
  title: 'Song [Hard]',
  subtitle: 'Auto',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 1,
};

let root: string;
let rig: LibraryRig;
let services: AppServices;

beforeEach(async () => {
  root = await makeTempRoot();
  rig = new LibraryRig(root);
  await mkdir(rig.defaultDir);
  services = await rig.start();
  const file = path.join(root, 'logo.png');
  await writeFile(file, TINY_PNG);
  await services.assets.addFile(file, ['png']);
});
afterEach(async () => {
  await services.close();
  vi.unstubAllEnvs();
  await removeTempRoot(root);
});

const inLibrary = (name: string): string => path.join(rig.defaultDir, name);

async function put(name: string, text: string): Promise<void> {
  await mkdir(path.dirname(inLibrary(name)), { recursive: true });
  await writeFile(inLibrary(name), text);
}

/** Why the picture stays: `used`, or `recent` as it was added only now. */
async function whyKept(): Promise<string | undefined> {
  const { kept } = await services.assets.unusedFiles([]);
  return kept.find((file) => file.sha256 === PICTURE)?.reason;
}

const usageOf = async (sha256: string) => (await services.assetUsage([sha256], false))[0]!;

describe.each([
  ['projects', 'projects', 'projects/', `${ID}.json`],
  ['settings', 'settings', '', 'settings.json'],
] as const)('a copy kept of the %s', (_what, kind, folder, base) => {
  const suffixes = ['.damaged', '.damaged-2', '.newer', '.unreadable'];
  it.each(kind === 'projects' ? [...suffixes, '.v1-backup'] : suffixes)(
    'counts as a use when it ends in %s, until it is moved away',
    async (suffix) => {
      expect(await whyKept()).toBe('recent');
      const name = `${base}${suffix}`;
      await put(`${folder}${name}`, `cut "${PICTURE}" and "${LINK}" off`);
      expect(await whyKept()).toBe('used');
      for (const key of [PICTURE, LINK]) {
        expect(await usageOf(key)).toMatchObject({ keptIn: { [kind]: [name] }, unreadable: 0 });
      }
      expect(await usageOf(FREE)).not.toHaveProperty('keptIn');
      const every = await services.assetUsage(null, false);
      expect(every.map((usage) => usage.sha256).sort()).toEqual([PICTURE, LINK].sort());

      await rename(inLibrary(`${folder}${name}`), path.join(root, name));
      expect(await whyKept()).toBe('recent');
      expect(await usageOf(PICTURE)).not.toHaveProperty('keptIn');
    },
  );

  it('stops the cleaning while it cannot be read', async () => {
    const copy = `${folder}${base}.damaged`;
    await put(copy, '');
    await rm(inLibrary(copy));
    await symlink(path.join(root, 'unplugged', 'copy'), inLibrary(copy), 'junction');
    await expect(services.assets.unusedFiles([])).rejects.toMatchObject({
      code: 'FOLDER_UNREACHABLE',
    });
    await expect(usageOf(PICTURE)).rejects.toMatchObject({ code: 'FOLDER_UNREACHABLE' });
  });

  it('is only what the application itself names so', async () => {
    await put(`${folder}${base}.bak`, `"${PICTURE}"`);
    await put(`${folder}notes.txt.damaged`, `"${PICTURE}"`);
    expect(await whyKept()).toBe('recent');
    expect(await usageOf(PICTURE)).not.toHaveProperty('keptIn');
  });
});

it('keeps the files of a project that was set aside when it could not be read', async () => {
  await services.projects.save(ID, META, { media: [PICTURE] }, true);
  expect(await services.projects.setAside(ID)).toBe(`${ID}.json.damaged`);
  expect(await whyKept()).toBe('used');
  expect(await usageOf(PICTURE)).toMatchObject({
    projects: [],
    keptIn: { projects: [`${ID}.json.damaged`] },
  });
});

it('names the copies of the queue, the projects and the settings that need one file', async () => {
  await writeFile(rig.settingsFile('export-queue.json.damaged'), `cut "${PICTURE}" off`);
  await put('projects/bbbbbbbbbbbb.json.damaged', `cut "${PICTURE}" off`);
  await put(`projects/${ID}.json.damaged`, `cut "${PICTURE}" off`);
  await put('settings.json.damaged', `cut "${PICTURE}" off`);
  expect((await usageOf(PICTURE)).keptIn).toEqual({
    exports: ['export-queue.json.damaged'],
    projects: [`${ID}.json.damaged`, 'bbbbbbbbbbbb.json.damaged'],
    settings: ['settings.json.damaged'],
  });
});
