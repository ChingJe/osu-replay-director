/**
 * Files a newer version of the application made: each is refused with one sentence that says so,
 * and none is written over, moved or deleted because this version cannot read it.
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { layoutPresetArchive } from '../../../test-support/layout-preset-archives.ts';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import {
  projectArchiveBytes,
  sampleProjectArchive,
} from '../../../test-support/project-archives.ts';
import { exampleManifest, stylePackZip } from '../../../test-support/style-packs.ts';
import { StylePackService } from '../src/index.ts';
import { readLayoutPresetArchive } from '../src/layout-presets/archive.ts';
import { LayoutPresetStore } from '../src/layout-presets/store.ts';
import { readProjectArchive } from '../src/projects/archive.ts';
import { ProjectStore } from '../src/projects/store.ts';
import { SettingsStore } from '../src/settings/store.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const byNewer = (what: string): string =>
  `${what} was made by a newer version of osu-replay-director. Update the app to open it.`;

/** A file a newer format may add to an archive. */
const ADDED = [{ name: 'notes/new.txt', data: 'new' }];

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});
afterEach(() => removeTempRoot(root));

/** Writes `text` as `file` of the test's folder; gives its path and whether it is still the same. */
async function put(name: string, text: string | Uint8Array) {
  const file = path.join(root, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
  const untouched = async () => {
    expect(await readFile(file)).toEqual(Buffer.from(text));
    expect(await readdir(path.dirname(file))).toEqual([path.basename(file)]);
  };
  return { file, untouched };
}

describe('a file to import that a newer version made', () => {
  it.each([[[]], [ADDED]])('is told as such for a project, with %o more', async (extra) => {
    const newer = { ...sampleProjectArchive(`auto:${'b'.repeat(32)}`), version: 4, look: {} };
    const { file } = await put('a.ordproject', projectArchiveBytes(newer, {}, extra));
    await expect(readProjectArchive(file)).rejects.toMatchObject({
      code: 'INVALID_ARCHIVE',
      message: byNewer('This project'),
    });
  });

  it.each([[[]], [ADDED]])('is told as such for a layout preset, with %o more', async (extra) => {
    const newer = { ...sampleLayoutPreset(), version: 4, more: 1 };
    const { file } = await put('a.ordlayout', layoutPresetArchive(newer, new Map(), extra));
    await expect(readLayoutPresetArchive(file)).rejects.toMatchObject({
      code: 'INVALID_ARCHIVE',
      message: byNewer('This layout preset'),
    });
  });

  it('is told as such for a style, whatever else is new in it', async () => {
    const newer = { ...exampleManifest('combo-pop'), formatVersion: 99, more: 1 };
    const { file } = await put('a.ordstyle', stylePackZip(newer, ADDED));
    const packs = new StylePackService({
      folder: () => path.join(root, 'styles'),
      onChange: () => {},
      warn: () => {},
    });
    const preview = await packs.preview(file);
    expect(preview).toMatchObject({
      ok: false,
      errors: ['formatVersion: This style pack needs a newer version of osu-replay-director'],
    });
  });

  it('is told as such for settings', async () => {
    const { file } = await put(
      'mine.json',
      JSON.stringify({ format: 'osu-replay-director/settings', version: 2, all: {} }),
    );
    await expect(settingsIn('s').importFrom(file)).rejects.toMatchObject({
      code: 'INVALID_ARCHIVE',
      message: byNewer('The settings file'),
    });
  });
});

const settingsIn = (folder: string): SettingsStore =>
  new SettingsStore({
    portableFile: () => path.join(root, folder, 'settings.json'),
    machineFile: path.join(root, 'machine', 'machine.json'),
    warn: () => {},
  });

describe('the settings a newer version wrote', () => {
  it('are neither read, set aside nor written over', async () => {
    const { untouched } = await put(
      's/settings.json',
      JSON.stringify({ format: 'osu-replay-director/settings', version: 2, kind: 'portable' }),
    );
    const settings = settingsIn('s');
    const message = byNewer('The settings file');
    await expect(settings.read()).rejects.toMatchObject({ message });
    expect(await settings.read(true)).toEqual({
      portable: null,
      machine: null,
      notices: [message],
    });
    await expect(settings.write('portable', { a: 1 })).rejects.toMatchObject({ message });
    await untouched();
  });
});

describe('a project of the library that a newer version wrote', () => {
  const ID = 'abcdefghijkl';
  const META = { ...sampleProjectArchive(`auto:${'b'.repeat(32)}`).meta };
  const store = () =>
    new ProjectStore(
      () => path.join(root, 'projects'),
      () => {},
    );

  it.each([
    [
      'the same first line',
      `${JSON.stringify({
        format: 'osu-replay-director/project',
        version: 4,
        id: ID,
        meta: { ...META, more: 1, plays: [...META.plays, { kind: 'mania' }] },
      }).slice(0, -1)},"project":\n{}}\n`,
      META.plays,
    ],
    ['another shape', '{"format":"osu-replay-director/project","version":14,"packed":"…', []],
  ])('is told as such and stays as it is (%s)', async (_name, text, plays) => {
    const { untouched } = await put(`projects/${ID}.json`, text);
    const projects = store();
    const message = byNewer('This project');
    expect(await projects.list()).toMatchObject([
      { id: ID, meta: null, damaged: true, newer: { plays } },
    ]);
    expect(await projects.get(ID)).toEqual({ status: 'newer' });
    expect(await projects.get(ID, true)).toEqual({ status: 'newer' });
    // A save is refused as of a file changed elsewhere: the page keeps its project as a new version.
    await expect(projects.save(ID, META, {}, false)).rejects.toMatchObject({
      code: 'CHANGED_ELSEWHERE',
      message,
    });
    await expect(projects.setAside(ID)).rejects.toMatchObject({ message });
    await expect(projects.rename(ID, 'Other')).rejects.toMatchObject({ message });
    await expect(projects.duplicate(ID, 'Other', 'cccccccccccc')).rejects.toMatchObject({
      message,
    });
    await untouched();
  });

  it('is not what a damaged file is taken for', async () => {
    await put(`projects/${ID}.json`, '{"format":"osu-replay-director/project","version":2,"id"');
    const projects = store();
    expect((await projects.list())[0]).not.toHaveProperty('newer');
    expect(await projects.get(ID)).toEqual({ status: 'damaged' });
    expect(await readdir(path.join(root, 'projects'))).toEqual([`${ID}.json.damaged`]);
  });
});

describe('a layout preset of the library that a newer version wrote', () => {
  it('is told as such and not written over', async () => {
    const newer = { ...sampleLayoutPreset(), version: 4 };
    const { untouched } = await put('presets/mine.json', JSON.stringify(newer));
    const presets = new LayoutPresetStore(
      () => path.join(root, 'presets'),
      () => {},
    );
    const message = byNewer('This layout preset');
    expect(await presets.list()).toEqual([]);
    const { name } = newer.manifest;
    expect(await presets.listNewer()).toEqual([{ id: 'mine', name }]);
    await expect(presets.get('mine')).rejects.toMatchObject({ message });
    await expect(presets.modify('mine', (preset) => preset)).rejects.toMatchObject({ message });
    await expect(presets.save('mine', sampleLayoutPreset())).rejects.toMatchObject({ message });
    await expect(presets.modify('mine', (preset) => preset, true)).rejects.toMatchObject({
      message,
    });
    expect(await presets.writeUpgraded('mine', sampleLayoutPreset())).toBe(false);
    expect(await presets.pendingUpgrades()).toEqual([]);
    await untouched();
  });

  it.each([
    ['in another place', { manifest: { title: 'x' } }],
    ['not text', { manifest: { name: { en: 'x' } } }],
    ['blank', { manifest: { name: '  ' } }],
    ['nowhere', {}],
  ])('is listed without a name that is %s', async (_name, rest) => {
    const format = sampleLayoutPreset().format;
    await put('presets/mine.json', JSON.stringify({ format, version: 9, ...rest }));
    const presets = new LayoutPresetStore(
      () => path.join(root, 'presets'),
      () => {},
    );
    expect(await presets.listNewer()).toEqual([{ id: 'mine', name: null }]);
  });

  it.each([undefined, 1.5, '3', 0, -1])(
    'is not what a file of version %j is taken for',
    async (version) => {
      const { untouched } = await put(
        'presets/mine.json',
        JSON.stringify({ ...sampleLayoutPreset(), version }),
      );
      const presets = new LayoutPresetStore(
        () => path.join(root, 'presets'),
        () => {},
      );
      expect(await presets.list()).toEqual([]);
      expect(await presets.listNewer()).toEqual([]);
      await expect(presets.get('mine')).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await untouched();
    },
  );
});

describe('the list of installed styles a newer version wrote', () => {
  it('is read as the folder has the styles, and never written over', async () => {
    const folder = path.join(root, 'styles');
    const packs = new StylePackService({
      folder: () => folder,
      onChange: () => {},
      warn: () => {},
    });
    const { file } = await put('in/combo.ordstyle', stylePackZip(exampleManifest('combo-pop')));
    const preview = await packs.preview(file);
    if (!preview.ok) throw new Error(preview.errors.join('; '));
    await packs.install(file, preview.sha256, false);
    const index = path.join(folder, 'index.json');
    const newer = JSON.stringify({ version: 2, packs: [] });
    await writeFile(index, newer);
    const names = await readdir(folder);

    expect((await packs.list()).map((pack) => pack.manifest.id)).toEqual(['example:combo.pop']);
    await expect(packs.remove('example:combo.pop')).rejects.toMatchObject({
      message: byNewer('The list of installed styles'),
    });
    const other = await put('two/hit.ordstyle', stylePackZip(exampleManifest('hit-error-game')));
    const second = await packs.preview(other.file);
    if (!second.ok) throw new Error(second.errors.join('; '));
    await expect(packs.install(other.file, second.sha256, false)).rejects.toMatchObject({
      message: byNewer('The list of installed styles'),
    });
    expect(await readFile(index, 'utf8')).toBe(newer);
    expect(await readdir(folder)).toEqual(names);
  });
});
