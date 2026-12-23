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

/** The error that reading a file of each of these names fails with. */
const failing = vi.hoisted(() => new Map<string, string>());

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();
  const createReadStream = (...args: Parameters<typeof actual.createReadStream>) => {
    const code = failing.get(String(args[0]).split(/[\\/]/).pop() ?? '');
    if (code === undefined) return actual.createReadStream(...args);
    throw Object.assign(new Error(`${code}: injected`), { code });
  };
  return { ...actual, createReadStream };
});

let root: string;
let rig: LibraryRig;
let services: AppServices;

beforeEach(async () => {
  failing.clear();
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
  ['layout presets', 'layoutPresets', 'layout-presets/', 'look.json'],
  ['settings', 'settings', '', 'settings.json'],
] as const)('a copy kept of the %s', (_what, kind, folder, base) => {
  const suffixes = ['.damaged', '.damaged-2', '.newer', '.unreadable'];
  it.each(kind === 'settings' ? suffixes : [...suffixes, '.v1-backup'])(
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

  it.each([
    ['EACCES', 'could not be read (permission denied'],
    ['EPERM', 'could not be read (permission denied'],
    ['EBUSY', 'is open in another program'],
    ['EISDIR', 'could not be read'],
  ])('stops the cleaning and is named when reading it fails with %s', async (code, why) => {
    const name = `${base}.damaged`;
    await put(`${folder}${name}`, `cut "${PICTURE}" off`);
    failing.set(name, code);
    const told = {
      code: code === 'EBUSY' || code === 'EISDIR' ? 'IN_USE' : 'WRITE_FAILED',
      message: expect.stringMatching(
        new RegExp(`^The file ${name} in the .*folder.* ${why.replace('(', '\\(')}.*try again\\.$`),
      ),
    };
    await expect(services.assets.unusedFiles([])).rejects.toMatchObject(told);
    await expect(usageOf(PICTURE)).rejects.toMatchObject(told);
  });

  it('is only what the application itself names so', async () => {
    await put(`${folder}${base}.bak`, `"${PICTURE}"`);
    await put(`${folder}${base}.damaged.txt`, `"${PICTURE}"`);
    await put(`${folder}${base}.old.damaged`, `"${PICTURE}"`);
    await put(`${folder}notes.txt.damaged`, `"${PICTURE}"`);
    await put(`${folder}notes.txt.v1-backup`, `"${PICTURE}"`);
    if (kind === 'settings') await put('settings.json.v1-backup', `"${PICTURE}"`);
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

it('says what to do when a folder has the name of a copy', async () => {
  await mkdir(inLibrary('projects/abc.json.damaged'), { recursive: true });
  await expect(services.assets.unusedFiles([])).rejects.toMatchObject({
    message:
      'The file abc.json.damaged in the projects folder of the library could not be read; which media files are in use is not known. Allow the app to read it, or move it to another folder if you no longer need it, then try again.',
  });
});

it('offers to move only a copy that cannot be read, not the file in use', async () => {
  await put('settings.json', '{}');
  failing.set('settings.json', 'EACCES');
  await expect(services.assets.unusedFiles([])).rejects.toMatchObject({
    message: expect.not.stringContaining('another folder'),
  });
});
