import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { layoutPresetArchive } from '../../../test-support/layout-preset-archives.ts';
import { layoutPresetWithPack } from '../../../test-support/layout-presets.ts';
import { exampleManifest, stylePackZip } from '../../../test-support/style-packs.ts';
import { LayoutPresetService, StylePackService } from '../src/index.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

/** A format version later than any this program reads. */
const NEWER_FORMAT_VERSION = 99;

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(() => removeTempRoot(root));

/** A user's installation: their own library and style packs under `home`. */
async function user(home: string) {
  const library = path.join(root, home, 'library');
  await mkdir(library, { recursive: true });
  const stylePacks = new StylePackService({
    folder: () => path.join(root, home, 'styles'),
    onChange: () => {},
    warn: () => {},
  });
  const layoutPresets = new LayoutPresetService({
    stylePacks,
    libraryDir: () => library,
    skins: async () => [{ id: 'builtin:clean', name: 'Some Skin', author: '', builtin: true }],
    ffmpegReady: async () => false,
    onChange: () => {},
    warn: () => {},
  });
  return { stylePacks, layoutPresets };
}

function sha(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function install(
  stylePacks: StylePackService,
  bytes: Uint8Array,
  name: string,
  replace = false,
) {
  const file = path.join(root, name);
  await writeFile(file, bytes);
  const preview = await stylePacks.preview(file);
  if (!preview.ok) throw new Error(preview.errors.join(', '));
  return stylePacks.install(file, preview.sha256, replace);
}

/** What `layoutPresets.exportFile` writes, from the user `from`, whose pack `version` is installed. */
async function exported(from: Awaited<ReturnType<typeof user>>, version: string) {
  const pack = stylePackZip(exampleManifest('combo-pop', version));
  const installed = await install(from.stylePacks, pack, `from-${version}.ordstyle`, true);
  const preset = layoutPresetWithPack({
    id: 'example:combo.pop',
    version,
    sha256: installed.sha256,
  });
  const stored = await from.layoutPresets.save(null, preset);
  const file = path.join(root, `look-${version}.ordlayout`);
  await from.layoutPresets.exportFile(stored.id, ['tracks', 'skin'], 'Author', file);
  return { file, pack, installed, preset };
}

describe('a layout preset that uses a style pack', () => {
  it('is saved without a pack that is not installed, and exports the pack file as it is', async () => {
    const author = await user('author');
    const preset = layoutPresetWithPack({
      id: 'example:combo.pop',
      version: '1.0.0',
      sha256: sha(Buffer.from('x')),
    });
    // A pack that is not installed is left out of the list (its element falls back to the default).
    const saved = await author.layoutPresets.save(null, preset);
    expect(saved.layoutPreset.stylePacks).toEqual([]);
    const { file, pack } = await exported(author, '1.0.0');
    const preview = await author.layoutPresets.previewImport(file);
    expect(preview.layoutPreset.stylePacks).toEqual([
      { id: 'example:combo.pop', version: '1.0.0', sha256: sha(pack) },
    ]);
    // The archive holds the .ordstyle file byte for byte.
    expect(await readFile(file)).toBeTruthy();
  });

  it('exports only the packs the chosen parts use', async () => {
    const author = await user('author');
    const { file } = await exported(author, '1.0.0');
    const stored = (await author.layoutPresets.list())[0]!;
    const themeOnly = path.join(root, 'theme.ordlayout');
    await author.layoutPresets.exportFile(stored.id, ['skin'], '', themeOnly);
    expect((await author.layoutPresets.previewImport(themeOnly)).layoutPreset.stylePacks).toEqual(
      [],
    );
    expect((await author.layoutPresets.previewImport(file)).layoutPreset.stylePacks).toHaveLength(
      1,
    );
  });

  it('is exported without a pack that was lost since', async () => {
    const author = await user('author');
    await exported(author, '1.0.0');
    const stored = (await author.layoutPresets.list())[0]!;
    const [archive] = (await readdir(path.join(root, 'author', 'styles'))).filter((name) =>
      name.endsWith('.ordstyle'),
    );
    await rm(path.join(root, 'author', 'styles', archive!));
    const out = path.join(root, 'out.ordlayout');
    await author.layoutPresets.exportFile(stored.id, ['tracks'], '', out);
    expect((await author.layoutPresets.previewImport(out)).layoutPreset.stylePacks).toEqual([]);
  });
});

describe('importing a layout preset with a style pack', () => {
  it('shows a pack the user does not have as new, and installs it with the import', async () => {
    const author = await user('author');
    const { file, installed } = await exported(author, '1.0.0');
    const reader = await user('reader');
    const preview = await reader.layoutPresets.previewImport(file);
    expect(preview.stylePacks).toEqual([
      {
        id: 'example:combo.pop',
        name: 'Pop counter',
        version: '1.0.0',
        sha256: installed.sha256,
        state: 'new',
        installedVersion: null,
      },
    ]);
    expect(preview.unknownStyles).toEqual([]);
    // Previewing installed nothing.
    expect(await reader.stylePacks.list()).toEqual([]);
    const result = await reader.layoutPresets.import(
      file,
      preview.sha256,
      ['tracks'],
      'Imported',
      {},
    );
    expect((await reader.stylePacks.list()).map((pack) => pack.sha256)).toEqual([installed.sha256]);
    expect(result.stored!.layoutPreset.stylePacks).toEqual([
      { id: 'example:combo.pop', version: '1.0.0', sha256: installed.sha256 },
    ]);
    // The imported preset can be exported again.
    await reader.layoutPresets.exportFile(
      result.stored!.id,
      ['tracks'],
      '',
      path.join(root, 'again.ordlayout'),
    );
  });

  it('shows the same pack as the same and installs nothing again', async () => {
    const author = await user('author');
    const { file } = await exported(author, '1.0.0');
    const preview = await author.layoutPresets.previewImport(file);
    expect(preview.stylePacks[0]).toMatchObject({ state: 'same', installedVersion: '1.0.0' });
    await author.layoutPresets.import(file, preview.sha256, ['tracks'], null, {});
    expect(await author.stylePacks.list()).toHaveLength(1);
  });

  it('asks which version to use when another is installed, and honours the choice', async () => {
    const author = await user('author');
    const { file, installed } = await exported(author, '2.0.0');
    const reader = await user('reader');
    const mine = await install(
      reader.stylePacks,
      stylePackZip(exampleManifest('combo-pop', '1.1.0')),
      'mine.ordstyle',
    );
    const preview = await reader.layoutPresets.previewImport(file);
    expect(preview.stylePacks[0]).toMatchObject({
      state: 'conflict',
      version: '2.0.0',
      installedVersion: '1.1.0',
    });
    // No choice: refused, nothing changed.
    await expect(
      reader.layoutPresets.import(file, preview.sha256, ['tracks'], 'A', {}),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: expect.stringContaining('Choose which version'),
    });
    expect((await reader.stylePacks.list())[0]!.sha256).toBe(mine.sha256);
    expect(await reader.layoutPresets.list()).toEqual([]);
    // Keep mine: the pack stays and the layout preset names it.
    const kept = await reader.layoutPresets.import(file, preview.sha256, ['tracks'], 'Kept', {
      'example:combo.pop': 'mine',
    });
    expect((await reader.stylePacks.list())[0]!.manifest.version).toBe('1.1.0');
    expect(kept.stored!.layoutPreset.stylePacks).toEqual([
      { id: 'example:combo.pop', version: '1.1.0', sha256: mine.sha256 },
    ]);
    // Use the preset's: the pack is replaced.
    const used = await reader.layoutPresets.import(file, preview.sha256, ['tracks'], 'Used', {
      'example:combo.pop': 'preset',
    });
    expect((await reader.stylePacks.list())[0]!.sha256).toBe(installed.sha256);
    expect(used.stored!.layoutPreset.stylePacks[0]!.sha256).toBe(installed.sha256);
  });

  it('needs no pack for parts that do not use one', async () => {
    const author = await user('author');
    const { file } = await exported(author, '1.0.0');
    const reader = await user('reader');
    const preview = await reader.layoutPresets.previewImport(file);
    await reader.layoutPresets.import(file, preview.sha256, ['skin'], 'Only the skin', {});
    expect(await reader.stylePacks.list()).toEqual([]);
  });

  it('refuses a file whose pack is not a usable pack, or not the file its hash says', async () => {
    const author = await user('author');
    const { preset, pack } = await exported(author, '1.0.0');
    const reader = await user('reader');
    const broken = Buffer.from('not a zip');
    const wrongHash = {
      ...preset,
      stylePacks: [{ ...preset.stylePacks[0]!, sha256: sha(broken) }],
    };
    const bad = path.join(root, 'bad.ordlayout');
    await writeFile(
      bad,
      layoutPresetArchive(wrongHash, new Map(), [], new Map([[sha(broken), broken]])),
    );
    await expect(reader.layoutPresets.previewImport(bad)).rejects.toMatchObject({
      code: 'INVALID_ARCHIVE',
      message: expect.stringContaining('not usable'),
    });
    // A pack under the wrong hash.
    const swapped = path.join(root, 'swapped.ordlayout');
    await writeFile(
      swapped,
      layoutPresetArchive(
        preset,
        new Map(),
        [],
        new Map([[preset.stylePacks[0]!.sha256, Buffer.concat([pack, Buffer.from(' ')])]]),
      ),
    );
    await expect(reader.layoutPresets.previewImport(swapped)).rejects.toMatchObject({
      code: 'INVALID_ARCHIVE',
      message: expect.stringContaining('not the file its hash says'),
    });
    // The pack's own id is not the one the list gives.
    const other = stylePackZip(exampleManifest('combo-pop', '1.0.0'), [
      { name: 'LICENSE.txt', data: 'x' },
    ]);
    const mismatched = {
      ...preset,
      stylePacks: [{ id: 'example:combo.pop', version: '9.9.9', sha256: sha(other) }],
    };
    const file = path.join(root, 'mismatch.ordlayout');
    await writeFile(
      file,
      layoutPresetArchive(mismatched, new Map(), [], new Map([[sha(other), other]])),
    );
    await expect(reader.layoutPresets.previewImport(file)).rejects.toMatchObject({
      message: expect.stringContaining('not the one its list says'),
    });
    expect(await reader.stylePacks.list()).toEqual([]);
  });

  it('says that a pack newer than this version needs an update, not what else it holds that this version does not know', async () => {
    const author = await user('author');
    const { preset } = await exported(author, '1.0.0');
    const reader = await user('reader');
    // A pack of a later format: it also has a property this version has not heard of.
    const newer = stylePackZip({
      ...exampleManifest('combo-pop', '1.0.0'),
      formatVersion: NEWER_FORMAT_VERSION,
      motion: { speed: 2 },
    });
    const file = path.join(root, 'newer.ordlayout');
    await writeFile(
      file,
      layoutPresetArchive(
        { ...preset, stylePacks: [{ ...preset.stylePacks[0]!, sha256: sha(newer) }] },
        new Map(),
        [],
        new Map([[sha(newer), newer]]),
      ),
    );
    await expect(reader.layoutPresets.previewImport(file)).rejects.toMatchObject({
      code: 'INVALID_ARCHIVE',
      message:
        'This is not a usable layout preset: the style pack example:combo.pop in it is not usable (formatVersion: This style pack needs a newer version of osu-replay-director).',
    });
    expect(await reader.stylePacks.list()).toEqual([]);
  });

  it('refuses a file that lists a pack the archive lacks, and one with a pack it does not list', async () => {
    const author = await user('author');
    const { preset, pack } = await exported(author, '1.0.0');
    const reader = await user('reader');
    const lacking = path.join(root, 'lacking.ordlayout');
    await writeFile(lacking, layoutPresetArchive(preset));
    await expect(reader.layoutPresets.previewImport(lacking)).rejects.toMatchObject({
      message: expect.stringContaining('is missing'),
    });
    const extra = path.join(root, 'extra.ordlayout');
    const unlisted = { ...preset, parts: { theme: preset.parts.theme }, stylePacks: [] };
    await writeFile(
      extra,
      layoutPresetArchive(unlisted, new Map(), [
        { name: `styles/${sha(pack)}.ordstyle`, data: pack },
      ]),
    );
    await expect(reader.layoutPresets.previewImport(extra)).rejects.toMatchObject({
      code: 'INVALID_ARCHIVE',
    });
  });

  it('applies a command-line layout preset file by installing the packs it carries', async () => {
    const author = await user('author');
    const { file, installed } = await exported(author, '1.0.0');
    const reader = await user('reader');
    const read = await reader.layoutPresets.forCommandLine(file);
    expect(read.stylePacks[0]!.sha256).toBe(installed.sha256);
    expect(await reader.stylePacks.list()).toHaveLength(1);
  });

  it('puts the packs back when the import cannot be finished', async () => {
    const author = await user('author');
    const { file } = await exported(author, '2.0.0');
    const reader = await user('reader');
    const mine = await install(
      reader.stylePacks,
      stylePackZip(exampleManifest('combo-pop', '1.1.0')),
      'mine.ordstyle',
    );
    const preview = await reader.layoutPresets.previewImport(file);
    // The layout presets folder cannot be made: saving fails after the pack was installed.
    await writeFile(path.join(root, 'reader', 'library', 'layout-presets'), 'in the way');
    await expect(
      reader.layoutPresets.import(file, preview.sha256, ['tracks'], 'Used', {
        'example:combo.pop': 'preset',
      }),
    ).rejects.toBeTruthy();
    expect((await reader.stylePacks.list()).map((pack) => pack.sha256)).toEqual([mine.sha256]);
  });
});
