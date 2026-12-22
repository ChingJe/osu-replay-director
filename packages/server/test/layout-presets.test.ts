import { createHash } from 'node:crypto';
import { mkdir, open, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  MAX_ASSETS,
  LAYOUT_PRESET_PARTS,
  checkLayoutPreset,
  classicThemeWithAccent,
  layoutPresetOfShape,
  layoutPresetWithParts,
} from '@ord/core';
import type { LayoutPreset, LayoutPresetPart, SkinInfo } from '@ord/core';
import { SVG_FILE, makePng } from '../../../test-support/images.ts';
import { makeMp4, mp4Head, mp4Sample } from '../../../test-support/videos.ts';
import { sha256Hex } from '../../../test-support/hashes.ts';
import { layoutPresetArchive } from '../../../test-support/layout-preset-archives.ts';
import {
  TINY_PNG,
  layoutPresetWithAsset,
  sampleLayoutPreset,
} from '../../../test-support/layout-presets.ts';
import {
  readLayoutPresetArchive,
  writeLayoutPresetArchive,
} from '../src/layout-presets/archive.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { LayoutPresetService } from '../src/layout-presets/service.ts';
import { discard, makeTempRoot, makeZip, removeTempRoot, testStylePacks } from './helpers.ts';

let root: string;
let library: string;
let changes: number;
let warnings: string[];
let skins: SkinInfo[];
/** The current format version. */
const LAYOUT_PRESET_FORMAT_VERSION = sampleLayoutPreset().version;

function service(): LayoutPresetService {
  return new LayoutPresetService({
    stylePacks: testStylePacks(root),
    libraryDir: () => library,
    skins: async () => skins,
    ffmpegReady: async () => false,
    onChange: () => changes++,
    warn: (message) => warnings.push(message),
  });
}

/** Every file below the library folder, relative to it. */
async function libraryFiles(): Promise<string[]> {
  return (await readdir(library, { recursive: true })).sort();
}

/** The SHA-256 of `file`, as a preview gives it. */
async function fileHash(file: string): Promise<string> {
  return sha256Hex(await readFile(file));
}

async function writeArchive(name: string, bytes: Uint8Array): Promise<string> {
  const file = path.join(root, name);
  await writeFile(file, bytes);
  return file;
}

beforeEach(async () => {
  root = await makeTempRoot();
  library = path.join(root, 'library');
  await mkdir(library);
  changes = 0;
  warnings = [];
  skins = [{ id: 'builtin:clean', name: 'Some Skin', author: '', builtin: true }];
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('the layout preset store', () => {
  it('saves, lists by name, renames, duplicates and deletes layout presets', async () => {
    const layoutPresets = service();
    const b = await layoutPresets.save(null, sampleLayoutPreset('beta'));
    const a = await layoutPresets.save(null, sampleLayoutPreset('Alpha'));
    expect(b.id).toMatch(/^[a-f0-9]{12}$/);
    expect((await layoutPresets.list()).map((entry) => entry.layoutPreset.manifest.name)).toEqual([
      'Alpha',
      'beta',
    ]);
    expect((await layoutPresets.get(a.id)).layoutPreset).toEqual(sampleLayoutPreset('Alpha'));
    const renamed = await layoutPresets.rename(a.id, '  Gamma ');
    expect(renamed.layoutPreset.manifest.name).toBe('Gamma');
    const copy = await layoutPresets.duplicate(b.id);
    expect(copy.id).not.toBe(b.id);
    expect(copy.layoutPreset.manifest.name).toBe('beta copy');
    expect(copy.layoutPreset.parts).toEqual(sampleLayoutPreset().parts);
    const trashed: string[] = [];
    await layoutPresets.delete(b.id, async (file) => {
      trashed.push(path.relative(library, file));
    });
    expect(trashed).toEqual([path.join('layout-presets', `${b.id}.json`)]);
    expect(changes).toBe(5);
    await expect(layoutPresets.get('missing')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('saves in place under the id given, and only valid layout presets with their files here', async () => {
    const layoutPresets = service();
    const first = await layoutPresets.save(null, sampleLayoutPreset('One'));
    const again = await layoutPresets.save(first.id, sampleLayoutPreset('One, again'));
    expect(again.id).toBe(first.id);
    expect(await layoutPresets.list()).toHaveLength(1);
    const broken = { ...sampleLayoutPreset(), extra: 1 } as unknown as LayoutPreset;
    await expect(layoutPresets.save(null, broken)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    // A layout preset that packs a file the library does not have.
    await expect(layoutPresets.save(null, layoutPresetWithAsset())).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('leaves out files that are not readable layout presets, and layout presets of other versions', async () => {
    const layoutPresets = service();
    const folder = path.join(library, 'layout-presets');
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'broken.json'), '{');
    await writeFile(path.join(folder, 'notes.txt'), 'x');
    await writeFile(path.join(folder, 'current.json'), JSON.stringify(sampleLayoutPreset()));
    await writeFile(
      path.join(folder, 'old.json'),
      JSON.stringify({ ...sampleLayoutPreset(), version: LAYOUT_PRESET_FORMAT_VERSION + 1 }),
    );
    const listed = await layoutPresets.list();
    expect(listed.map((entry) => entry.id)).toEqual(['current']);
    expect(warnings.some((message) => message.includes('broken'))).toBe(true);
    expect(
      warnings.some((message) => message.includes('old') && message.includes('newer version')),
    ).toBe(true);
  });
});

describe('a vertical layout preset', () => {
  it('stays vertical when it is saved, renamed, copied, exported and imported', async () => {
    const layoutPresets = service();
    const saved = await layoutPresets.save(null, {
      ...sampleLayoutPreset('Tall'),
      shape: 'vertical',
    });
    expect(saved.layoutPreset.shape).toBe('vertical');
    expect((await layoutPresets.list()).map((entry) => entry.layoutPreset.shape)).toEqual([
      'vertical',
    ]);
    expect((await layoutPresets.rename(saved.id, 'Taller')).layoutPreset.shape).toBe('vertical');
    expect((await layoutPresets.duplicate(saved.id)).layoutPreset.shape).toBe('vertical');
    const file = path.join(root, 'tall.ordlayout');
    await writeLayoutPresetArchive(file, saved.layoutPreset, () => '');
    expect((await layoutPresets.previewImport(file)).layoutPreset.shape).toBe('vertical');
    const imported = await layoutPresets.import(file, await fileHash(file), ['tracks'], 'Part');
    expect(imported.stored!.layoutPreset.shape).toBe('vertical');
  });
});

describe('an imported layout preset with the name of one of the other shape', () => {
  it.each([
    ['vertical', 'horizontal'],
    ['horizontal', 'vertical'],
  ] as const)('is a new one: %s next to %s', async (shape, other) => {
    const layoutPresets = service();
    const kept = await layoutPresets.save(
      null,
      layoutPresetOfShape(sampleLayoutPreset('Same'), other),
    );
    const file = path.join(root, 'same.ordlayout');
    await writeLayoutPresetArchive(
      file,
      layoutPresetOfShape(sampleLayoutPreset('Same'), shape),
      () => '',
    );
    const sha256 = await fileHash(file);
    const { stored } = await layoutPresets.import(file, sha256, ['tracks'], 'Same');
    expect(stored!.id).not.toBe(kept.id);
    expect((await layoutPresets.list()).find(({ id }) => id === kept.id)).toEqual(kept);
    await expect(layoutPresets.forCommandLine('Same')).rejects.toThrow(
      'Several layout presets are called "Same" (1 horizontal, 1 vertical); rename one, or give its .ordlayout file.',
    );
  });

  it.each(['horizontal', 'vertical'] as const)(
    'is not told apart by its shape on the command line when all are %s',
    async (shape) => {
      const layoutPresets = service();
      for (let made = 0; made < 2; made++) {
        await layoutPresets.save(null, layoutPresetOfShape(sampleLayoutPreset('Same'), shape));
      }
      await expect(layoutPresets.forCommandLine('Same')).rejects.toThrow(
        'Several layout presets are called "Same"; rename one, or give its .ordlayout file.',
      );
    },
  );
});

describe('.ordlayout files', () => {
  it('give back every part as written, and only the parts chosen', async () => {
    const layoutPresets = service();
    const layoutPreset = layoutPresetWithAsset();
    const logo = path.join(root, 'logo.png');
    await writeFile(logo, TINY_PNG);
    const file = path.join(root, 'out.ordlayout');
    await writeLayoutPresetArchive(file, layoutPreset, () => logo);
    expect(await readLayoutPresetArchive(file)).toEqual(layoutPreset);
    const unpacked = path.join(root, 'unpacked.png');
    await readLayoutPresetArchive(file, () => unpacked);
    expect(new Uint8Array(await readFile(unpacked))).toEqual(TINY_PNG);
    // The same layout preset gives the same bytes, and the temporary file is gone.
    const second = path.join(root, 'again.ordlayout');
    await writeLayoutPresetArchive(second, layoutPreset, () => logo);
    expect(await readFile(second)).toEqual(await readFile(file));
    expect((await readdir(root)).filter((name) => name.includes('.ord-tmp-'))).toEqual([]);
    // Each part on its own makes the trip unchanged.
    for (const part of LAYOUT_PRESET_PARTS) {
      const preview = await layoutPresets.previewImport(file);
      expect(preview.layoutPreset.parts[part]).toEqual(layoutPreset.parts[part]);
      const result = await layoutPresets.import(file, await fileHash(file), [part], `Only ${part}`);
      expect(result.stored!.layoutPreset.parts).toEqual({ [part]: layoutPreset.parts[part] });
      expect(checkLayoutPreset(result.stored!.layoutPreset)).toBeNull();
    }
  });

  it('leave out a file the layout preset only names, which is then missing where it is imported', async () => {
    const layoutPresets = service();
    const layoutPreset = layoutPresetWithAsset();
    layoutPreset.assets[0]!.packed = false;
    const source = () => {
      throw new Error('a named file is not read');
    };
    const file = path.join(root, 'named.ordlayout');
    await writeLayoutPresetArchive(file, layoutPreset, source);
    const asset = layoutPreset.assets[0]!;
    expect(
      (await readdir(root, { recursive: true })).some((name) => name.includes(asset.sha256)),
    ).toBe(false);
    const written: string[] = [];
    const take = (named: { sha256: string }): null => {
      written.push(named.sha256);
      return null;
    };
    expect(await readLayoutPresetArchive(file, take)).toEqual(layoutPreset);
    expect(written).toEqual([]);
    // Imported, the layout preset is kept without the file; saving it again does not need it.
    const result = await layoutPresets.import(file, await fileHash(file), ['tracks'], 'Named');
    expect(result.stored!.layoutPreset.assets).toEqual([asset]);
    expect(await libraryFiles()).not.toContain(path.join('assets', `${asset.sha256}.png`));
    const again = await layoutPresets.save(result.stored!.id, result.stored!.layoutPreset);
    expect(again.layoutPreset.assets).toEqual([asset]);
  });

  it('export only the chosen parts, by the author given, with the files they use', async () => {
    const layoutPresets = service();
    const layoutPreset = layoutPresetWithAsset();
    const source = await writeArchive(
      'in.ordlayout',
      layoutPresetArchive(layoutPreset, new Map([[layoutPreset.assets[0]!.sha256, TINY_PNG]])),
    );
    const { stored } = await layoutPresets.import(
      source,
      await fileHash(source),
      [...LAYOUT_PRESET_PARTS],
      'Mine',
    );
    const out = path.join(root, 'out.ordlayout');
    await layoutPresets.exportFile(stored!.id, ['scenes', 'skin'], ' Me ', out);
    const themeOnly = await readLayoutPresetArchive(out);
    expect(Object.keys(themeOnly.parts)).toEqual(['scenes', 'skin']);
    expect(themeOnly.assets).toEqual([]);
    expect(themeOnly.manifest.author).toBe('Me');
    await layoutPresets.exportFile(stored!.id, ['tracks'], '', out);
    const withLayout = await readLayoutPresetArchive(out);
    expect(withLayout.assets).toEqual(layoutPreset.assets);
    const unpacked = path.join(root, 'unpacked.png');
    await readLayoutPresetArchive(out, () => unpacked);
    expect(new Uint8Array(await readFile(unpacked))).toEqual(TINY_PNG);
    // A file the layout preset packs that the library lost: refused, and the target left as it was.
    const before = await readFile(out);
    await rm(path.join(library, 'assets'), { recursive: true });
    await expect(layoutPresets.exportFile(stored!.id, ['tracks'], '', out)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await readFile(out)).toEqual(before);
    expect((await readdir(root)).filter((name) => name.includes('.ord-tmp-'))).toEqual([]);
    // An author the layout preset check refuses: no file is written that could not be imported.
    const refused = path.join(root, 'refused.ordlayout');
    await expect(
      layoutPresets.exportFile(stored!.id, ['skin'], 'a\0b', refused),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: expect.stringMatching(/cannot be exported/),
    });
    expect((await readdir(root)).filter((name) => name.startsWith('refused'))).toEqual([]);
  });

  it('preview what a file holds without writing anything', async () => {
    const layoutPresets = service();
    skins = [];
    const layoutPreset = layoutPresetWithAsset();
    const file = await writeArchive(
      'Look.ordlayout',
      layoutPresetArchive(layoutPreset, new Map([[layoutPreset.assets[0]!.sha256, TINY_PNG]])),
    );
    const preview = await layoutPresets.previewImport(file);
    expect(preview).toMatchObject({
      fileName: 'Look.ordlayout',
      missingSkin: 'Some Skin',
      ffmpegReady: false,
      unknownStyles: ['builtin:image.logo'],
    });
    expect(preview.bytes).toBe((await readFile(file)).length);
    expect(preview.sha256).toBe(await fileHash(file));
    expect(preview.layoutPreset).toEqual(layoutPreset);
    expect(await libraryFiles()).toEqual([]);
    expect(changes).toBe(0);
  });

  it('import only the parts chosen, and leave the others out', async () => {
    const layoutPresets = service();
    const layoutPreset = layoutPresetWithAsset();
    const file = await writeArchive(
      'in.ordlayout',
      layoutPresetArchive(layoutPreset, new Map([[layoutPreset.assets[0]!.sha256, TINY_PNG]])),
    );
    const parts: LayoutPresetPart[] = ['skin', 'timeline', 'export'];
    const { stored } = await layoutPresets.import(file, await fileHash(file), parts, 'Some parts');
    expect(stored!.layoutPreset).toEqual({
      ...layoutPresetWithParts(layoutPreset, parts),
      manifest: { ...layoutPreset.manifest, name: 'Some parts' },
    });
    // Without the tracks, the file it packs is not copied.
    expect(await libraryFiles()).toEqual([
      'layout-presets',
      path.join('layout-presets', `${stored!.id}.json`),
    ]);
    // Applied only: the files the parts use are kept, no layout preset is written.
    const applied = await layoutPresets.import(file, await fileHash(file), ['tracks'], null);
    expect(applied.stored).toBeNull();
    expect(applied.layoutPreset.parts).toEqual({ tracks: layoutPreset.parts.tracks });
    expect(await libraryFiles()).toContain(
      path.join('assets', `${layoutPreset.assets[0]!.sha256}.png`),
    );
    expect(await layoutPresets.list()).toHaveLength(1);
  });

  it('never lose a file to a removal of unused files that runs while it is imported', async () => {
    let later = 60 * 60 * 1000;
    const assets: AssetLibrary = new AssetLibrary({
      folder: () => path.join(library, 'assets'),
      inUse: () => layoutPresets.assetHashes(),
      now: () => Date.now() + later,
    });
    const layoutPresets = new LayoutPresetService({
      stylePacks: testStylePacks(root),
      assets,
      libraryDir: () => library,
      skins: async () => skins,
      ffmpegReady: async () => false,
      onChange: () => changes++,
      warn: (message) => warnings.push(message),
    });
    const layoutPreset = layoutPresetWithAsset();
    const entry = path.join('assets', `${layoutPreset.assets[0]!.sha256}.png`);
    const file = await writeArchive(
      'in.ordlayout',
      layoutPresetArchive(layoutPreset, new Map([[layoutPreset.assets[0]!.sha256, TINY_PNG]])),
    );
    const sha256 = await fileHash(file);
    // Removals asked for at every moment of an import that writes a layout preset.
    const importing = layoutPresets.import(file, sha256, ['tracks'], 'Kept');
    const removals = [assets.removeUnused([], discard), assets.removeUnused([], discard)];
    const { stored } = await importing;
    expect(await Promise.all(removals)).toEqual([{ removed: 0 }, { removed: 0 }]);
    expect(await libraryFiles()).toContain(entry);
    // Applied only: the page refers to the file a moment later; it is kept meanwhile.
    await layoutPresets.delete(stored!.id, async (trashed) => rm(trashed));
    later = 0;
    await layoutPresets.import(file, sha256, ['tracks'], null);
    expect((await assets.removeUnused([], discard)).removed).toBe(0);
    expect(await libraryFiles()).toContain(entry);
    later = 60 * 60 * 1000;
    expect((await assets.removeUnused([], discard)).removed).toBe(1);
  });

  it('refuse a file that changed after its preview, writing nothing', async () => {
    const layoutPresets = service();
    const layoutPreset = layoutPresetWithAsset();
    const file = await writeArchive(
      'in.ordlayout',
      layoutPresetArchive(layoutPreset, new Map([[layoutPreset.assets[0]!.sha256, TINY_PNG]])),
    );
    const { sha256 } = await layoutPresets.previewImport(file);
    // Another valid layout preset in its place (with the same packed file): not the file previewed.
    const swapped = { ...layoutPreset, manifest: { ...layoutPreset.manifest, name: 'Swapped' } };
    await writeFile(
      file,
      layoutPresetArchive(swapped, new Map([[layoutPreset.assets[0]!.sha256, TINY_PNG]])),
    );
    await expect(
      layoutPresets.import(file, sha256, [...LAYOUT_PRESET_PARTS], 'Mine'),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: expect.stringMatching(/changed after it was previewed/),
    });
    expect(await libraryFiles()).toEqual([]);
    expect(changes).toBe(0);
  });

  it('keep the theme of a file of the earlier format, which is no part to choose', async () => {
    const layoutPresets = service();
    const theme = classicThemeWithAccent('#ff5fa2');
    // A version 1 file that holds only a theme: what it has is that theme.
    const old = {
      ...sampleLayoutPreset(),
      version: 1,
      parts: { theme },
      assets: [],
      stylePacks: [],
    } as unknown as LayoutPreset;
    const file = await writeArchive('v1.ordlayout', layoutPresetArchive(old));
    const { stored } = await layoutPresets.import(file, await fileHash(file), [], 'Colours');
    expect(stored!.layoutPreset.parts).toEqual({ theme });
    // It is written again with its theme, and read back so.
    const out = path.join(root, 'colours.ordlayout');
    await layoutPresets.exportFile(stored!.id, [], '', out);
    expect((await readLayoutPresetArchive(out)).parts).toEqual({ theme });
    // Applied only: the theme is in what comes back.
    const applied = await layoutPresets.import(file, await fileHash(file), [], null);
    expect(applied.layoutPreset.parts).toEqual({ theme });
    // A file with parts besides the theme keeps it only with a part that carries a theme.
    const more = {
      ...old,
      parts: {
        theme,
        skin: sampleLayoutPreset().parts.skin,
        tracks: sampleLayoutPreset().parts.tracks,
      },
    } as unknown as LayoutPreset;
    const moreFile = await writeArchive('v1-more.ordlayout', layoutPresetArchive(more));
    const hash = await fileHash(moreFile);
    const withTracks = await layoutPresets.import(moreFile, hash, ['tracks'], null);
    // (Reading the file wrote the theme into the saved clips as well.)
    expect(Object.keys(withTracks.layoutPreset.parts)).toEqual(['tracks', 'theme']);
    expect(withTracks.layoutPreset.parts.theme).toEqual(theme);
    const skinOnly = await layoutPresets.import(moreFile, hash, ['skin'], null);
    expect(skinOnly.layoutPreset.parts).toEqual({ skin: more.parts.skin });
    // No part chosen is refused: the theme alone would change nothing.
    await expect(layoutPresets.import(moreFile, hash, [], null)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Choose at least one part.',
    });
  });

  it('refuse a choice that leaves nothing of a file', async () => {
    const layoutPresets = service();
    const file = await writeArchive('in.ordlayout', layoutPresetArchive(sampleLayoutPreset()));
    await expect(
      layoutPresets.import(file, await fileHash(file), [], 'None'),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Choose at least one part.',
    });
    expect(await layoutPresets.list()).toEqual([]);
    const { stored } = await layoutPresets.import(
      file,
      await fileHash(file),
      [...LAYOUT_PRESET_PARTS],
      'Whole',
    );
    await expect(
      layoutPresets.exportFile(stored!.id, [], '', path.join(root, 'none.ordlayout')),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('refuse a file of a newer format version, saying so', async () => {
    const layoutPresets = service();
    for (const version of [LAYOUT_PRESET_FORMAT_VERSION + 1, LAYOUT_PRESET_FORMAT_VERSION + 2]) {
      const old = { ...sampleLayoutPreset(), version } as unknown as LayoutPreset;
      const file = await writeArchive(`v${version}.ordlayout`, layoutPresetArchive(old));
      await expect(layoutPresets.previewImport(file)).rejects.toMatchObject({
        code: 'INVALID_ARCHIVE',
        message:
          'This layout preset was made by a newer version of osu-replay-director. Update the app to open it.',
      });
    }
    expect(await libraryFiles()).toEqual([]);
  });
});

/** A valid layout preset with a packed file, as entries to break one way or another. */
function validParts() {
  const layoutPreset = layoutPresetWithAsset();
  const hash = layoutPreset.assets[0]!.sha256;
  return { layoutPreset, hash, entry: `assets/${hash}.png` };
}

describe('a malicious or broken .ordlayout', () => {
  const cases: [string, () => Uint8Array, RegExp][] = [
    [
      'a path out of the archive',
      () => {
        const { layoutPreset, hash } = validParts();
        return layoutPresetArchive(layoutPreset, new Map([[hash, TINY_PNG]]), [
          { name: '../evil.json', data: '{}' },
        ]);
      },
      /has no place in a layout preset/,
    ],
    [
      'an absolute path',
      () =>
        layoutPresetArchive(sampleLayoutPreset(), new Map(), [{ name: '/etc/passwd', data: 'x' }]),
      /has no place/,
    ],
    [
      'a backslash path',
      () =>
        layoutPresetArchive(sampleLayoutPreset(), new Map(), [
          { name: 'assets\\..\\..\\x.png', data: 'x' },
        ]),
      /has no place/,
    ],
    [
      'a symbolic link',
      () => {
        const { layoutPreset, entry } = validParts();
        return makeZip([
          { name: 'layout-preset.json', data: JSON.stringify(layoutPreset) },
          { name: entry, data: '/etc/passwd', externalAttributes: (0o120777 << 16) >>> 0 },
        ]);
      },
      /is not a plain file/,
    ],
    [
      'a folder',
      () => layoutPresetArchive(sampleLayoutPreset(), new Map(), [{ name: 'assets/', data: '' }]),
      /is not a plain file/,
    ],
    [
      'an extra file',
      () =>
        layoutPresetArchive(sampleLayoutPreset(), new Map(), [{ name: 'readme.txt', data: 'hi' }]),
      /has no place in a layout preset/,
    ],
    [
      'an extra packed file the layout preset does not list',
      () => {
        const other = new Uint8Array([...TINY_PNG, 1]);
        return layoutPresetArchive(sampleLayoutPreset(), new Map(), [
          { name: `assets/${sha256Hex(other)}.png`, data: other },
        ]);
      },
      /is not a file the layout preset lists/,
    ],
    [
      'a name listed twice',
      () =>
        makeZip([
          { name: 'layout-preset.json', data: JSON.stringify(sampleLayoutPreset()) },
          { name: 'layout-preset.json', data: JSON.stringify(sampleLayoutPreset()) },
        ]),
      /listed twice/,
    ],
    [
      'a file whose hash is not its name',
      () => {
        const { layoutPreset, entry } = validParts();
        const other = new Uint8Array([...TINY_PNG]);
        other[20] = 9;
        return makeZip([
          { name: 'layout-preset.json', data: JSON.stringify(layoutPreset) },
          { name: entry, data: other },
        ]);
      },
      /is not the file its name says/,
    ],
    [
      'a file that is not of its kind',
      () => {
        const fake = new TextEncoder().encode('GIF89a not a png at all.....');
        const layoutPreset = layoutPresetWithAsset(fake, sha256Hex(fake));
        return layoutPresetArchive(layoutPreset, new Map([[layoutPreset.assets[0]!.sha256, fake]]));
      },
      /is not a png file/,
    ],
    [
      'a picture whose pixels are damaged',
      () => {
        // A PNG of the right kind and hash whose pixels inflate to fewer rows than it has.
        const broken = makePng(4, 4, () => [0, 0, 0, 255], { raw: new Uint8Array(17) });
        const layoutPreset = layoutPresetWithAsset(broken, sha256Hex(broken));
        return layoutPresetArchive(
          layoutPreset,
          new Map([[layoutPreset.assets[0]!.sha256, broken]]),
        );
      },
      /logo\.png cannot be used \(The picture file is damaged \(pixels are missing\)\)/,
    ],
    [
      'a video whose container is damaged',
      () => {
        // An MP4 of the right kind and hash cut short in its movie box (which comes last).
        const video = makeMp4({ samples: [{ size: 30, duration: 40, key: true }], moovLast: true });
        const broken = video.subarray(0, video.length >> 1);
        const layoutPreset = layoutPresetWithAsset(broken, sha256Hex(broken));
        layoutPreset.assets[0]!.type = 'mp4';
        layoutPreset.assets[0]!.name = 'clip.mp4';
        return layoutPresetArchive(
          layoutPreset,
          new Map([[layoutPreset.assets[0]!.sha256, broken]]),
        );
      },
      /clip\.mp4 cannot be used/,
    ],
    [
      'a video of a codec not taken',
      () => {
        const video = makeMp4({ codec: 'hvc1', samples: [{ size: 30, duration: 40, key: true }] });
        const layoutPreset = layoutPresetWithAsset(video, sha256Hex(video));
        layoutPreset.assets[0]!.type = 'mp4';
        return layoutPresetArchive(
          layoutPreset,
          new Map([[layoutPreset.assets[0]!.sha256, video]]),
        );
      },
      /cannot be used \(.*converted/,
    ],
    [
      'an SVG named as a PNG',
      () => {
        const layoutPreset = layoutPresetWithAsset(SVG_FILE, sha256Hex(SVG_FILE));
        return layoutPresetArchive(
          layoutPreset,
          new Map([[layoutPreset.assets[0]!.sha256, SVG_FILE]]),
        );
      },
      /is not a png file/,
    ],
    [
      'a file larger than its header claims',
      () => {
        const { layoutPreset, entry } = validParts();
        return makeZip([
          { name: 'layout-preset.json', data: JSON.stringify(layoutPreset) },
          {
            name: entry,
            data: new Uint8Array([...TINY_PNG, ...TINY_PNG]),
            declaredSize: TINY_PNG.length,
            deflate: true,
          },
        ]);
      },
      // The zip reader's own size check finds it, before any byte is counted.
      /damaged/,
    ],
    [
      'a file smaller than its header claims',
      () => {
        // The layout preset and the header both say twice the data's size: the zip reader's size check
        // alone finds it.
        const file = new Uint8Array(TINY_PNG.length * 2);
        file.set(TINY_PNG);
        const layoutPreset = layoutPresetWithAsset(file, sha256Hex(file));
        return makeZip([
          { name: 'layout-preset.json', data: JSON.stringify(layoutPreset) },
          {
            name: `assets/${sha256Hex(file)}.png`,
            data: TINY_PNG,
            declaredSize: TINY_PNG.length * 2,
            deflate: true,
          },
        ]);
      },
      /damaged/,
    ],
    [
      'an encrypted entry',
      () =>
        makeZip([
          {
            name: 'layout-preset.json',
            data: JSON.stringify(sampleLayoutPreset()),
            deflate: true,
            flags: 1,
          },
        ]),
      /is encrypted/,
    ],
    [
      'a name that is not UTF-8',
      () =>
        layoutPresetArchive(sampleLayoutPreset(), new Map(), [
          { name: '', nameBytes: new Uint8Array([0x61, 0xff, 0xfe, 0x2e, 0x70]), data: 'x' },
        ]),
      /not UTF-8/,
    ],
    [
      'an unsupported compression method',
      () =>
        makeZip([
          { name: 'layout-preset.json', data: JSON.stringify(sampleLayoutPreset()), method: 12 },
        ]),
      /damaged/,
    ],
    [
      'layout-preset.json in another case',
      () => makeZip([{ name: 'LAYOUT-PRESET.JSON', data: JSON.stringify(sampleLayoutPreset()) }]),
      /LAYOUT-PRESET\.JSON has no place in a layout preset/,
    ],
    [
      'a name with control and direction characters',
      () =>
        layoutPresetArchive(sampleLayoutPreset(), new Map(), [
          { name: `evil\u202egnp.exe\u0007${'x'.repeat(200)}`, data: 'x' },
        ]),
      /^This is not a usable layout preset: evilgnp\.exex+… has no place in a layout preset\.$/,
    ],
    [
      'a layout-preset.json larger than its header claims (unpacked bytes are counted)',
      () =>
        makeZip([
          {
            name: 'layout-preset.json',
            data: JSON.stringify(sampleLayoutPreset()),
            deflate: true,
            declaredSize: 100,
          },
        ]),
      /damaged|larger/,
    ],
    [
      'a zip bomb',
      () =>
        makeZip([
          { name: 'layout-preset.json', data: JSON.stringify(sampleLayoutPreset()) },
          {
            name: `assets/${'c'.repeat(64)}.png`,
            data: new Uint8Array(5 * 1024 * 1024),
            deflate: true,
          },
        ]),
      /unpacks to more than/,
    ],
    [
      'more entries than a layout preset can have',
      () =>
        makeZip([
          { name: 'layout-preset.json', data: JSON.stringify(sampleLayoutPreset()) },
          ...Array.from({ length: MAX_ASSETS + 65 }, (_, index) => ({
            name: `assets/${index.toString(16).padStart(64, '0')}.png`,
            data: TINY_PNG,
          })),
        ]),
      /more than \d+ entries/,
    ],
    [
      'no layout-preset.json',
      () => makeZip([{ name: `assets/${'d'.repeat(64)}.png`, data: TINY_PNG }]),
      /has no place|no layout-preset\.json|is not a file the layout preset lists/,
    ],
    [
      'an extra JSON key',
      () => layoutPresetArchive({ ...sampleLayoutPreset(), extra: true }),
      /layoutPreset/,
    ],
    [
      'a number out of range',
      () => {
        const layoutPreset = sampleLayoutPreset();
        layoutPreset.parts.skin!.gameplay.cursorSize = 7;
        return layoutPresetArchive(layoutPreset);
      },
      /parts\.skin\.gameplay\.cursorSize/,
    ],
    [
      'a packed file no part uses',
      () => {
        const layoutPreset = sampleLayoutPreset();
        const hash = sha256Hex(TINY_PNG);
        layoutPreset.assets = [
          { sha256: hash, type: 'png', name: 'x.png', bytes: TINY_PNG.length, packed: true },
        ];
        return layoutPresetArchive(layoutPreset, new Map([[hash, TINY_PNG]]));
      },
      /assets\[0\]/,
    ],
    [
      'a newer format version',
      () =>
        layoutPresetArchive({ ...sampleLayoutPreset(), version: LAYOUT_PRESET_FORMAT_VERSION + 1 }),
      /made by a newer version of osu-replay-director/,
    ],
    [
      'not JSON',
      () => makeZip([{ name: 'layout-preset.json', data: '{"format":' }]),
      /not valid JSON/,
    ],
    ['not a zip', () => new TextEncoder().encode('just text'), /not a zip archive/],
  ];

  for (const [what, make, message] of cases) {
    it(`is refused, and nothing is written: ${what}`, async () => {
      const layoutPresets = service();
      const file = await writeArchive('bad.ordlayout', make());
      await expect(layoutPresets.previewImport(file)).rejects.toMatchObject({
        code: 'INVALID_ARCHIVE',
        message: expect.stringMatching(message),
      });
      await expect(
        layoutPresets.import(file, await fileHash(file), [...LAYOUT_PRESET_PARTS], 'Bad'),
      ).rejects.toMatchObject({
        code: 'INVALID_ARCHIVE',
      });
      expect(await libraryFiles()).toEqual([]);
      expect(changes).toBe(0);
    });
  }

  it('never names a path in its messages', async () => {
    const layoutPresets = service();
    const file = await writeArchive('bad.ordlayout', new TextEncoder().encode('x'));
    const error = await layoutPresets.previewImport(file).catch((caught: unknown) => caught);
    expect((error as Error).message).not.toContain(root);
  });
});

describe('a large .ordlayout', () => {
  it('is read, imported and written a part at a time', { timeout: 120_000 }, async () => {
    // A video's size (pictures are much smaller): an MP4 file of 128 frames of 1 MB.
    const FRAME = 1024 * 1024;
    const head = mp4Head({
      samples: Array.from({ length: 128 }, (_, index) => ({
        size: FRAME,
        duration: 40,
        key: index % 25 === 0,
      })),
    });
    const SIZE = head.length + 128 * FRAME;
    const big = path.join(root, 'big.mp4');
    const hash = createHash('sha256');
    const handle = await open(big, 'w');
    try {
      hash.update(head);
      await handle.write(head);
      for (let frame = 0; frame < 128; frame++) {
        const chunk = mp4Sample('avc1', { size: FRAME, duration: 40, key: frame % 25 === 0 }, 0x2a);
        hash.update(chunk);
        await handle.write(chunk);
      }
    } finally {
      await handle.close();
    }
    const sha256 = hash.digest('hex');
    const layoutPreset = layoutPresetWithAsset(TINY_PNG, sha256);
    layoutPreset.assets[0]!.bytes = SIZE;
    layoutPreset.assets[0]!.type = 'mp4';
    const file = path.join(root, 'big.ordlayout');

    // The memory outside the JavaScript heap (where file data is held), at its highest.
    let peak = 0;
    const sample = (): void => {
      peak = Math.max(peak, process.memoryUsage().arrayBuffers);
    };
    const measured = async (run: () => Promise<unknown>): Promise<number> => {
      const before = process.memoryUsage().arrayBuffers;
      peak = before;
      const timer = setInterval(sample, 5);
      try {
        await run();
      } finally {
        clearInterval(timer);
        sample();
      }
      return peak - before;
    };
    // Holding the file needs all of its size; chunks waiting for the collector stay below that, by
    // an amount that depends on when the collector runs (about 50 MB on Linux, up to 68 MB on
    // Windows, for a file of 134 MB).
    const bounded = (SIZE * 3) / 4;

    expect(
      await measured(() => writeLayoutPresetArchive(file, layoutPreset, () => big)),
    ).toBeLessThan(bounded);
    const layoutPresets = service();
    let previewed = '';
    expect(
      await measured(async () => {
        previewed = (await layoutPresets.previewImport(file)).sha256;
      }),
    ).toBeLessThan(bounded);
    expect(
      await measured(() => layoutPresets.import(file, previewed, [...LAYOUT_PRESET_PARTS], 'Big')),
    ).toBeLessThan(bounded);
    expect((await libraryFiles()).filter((name) => name.startsWith('assets'))).toEqual([
      'assets',
      path.join('assets', `${sha256}.mp4`),
      path.join('assets', 'names.json'),
    ]);
  });
});

describe('the command line', () => {
  it('finds a layout preset by name or by file, and adds the files a file packs', async () => {
    const layoutPresets = service();
    await layoutPresets.save(null, sampleLayoutPreset('Channel Look'));
    expect((await layoutPresets.forCommandLine('channel look')).manifest.name).toBe('Channel Look');
    await expect(layoutPresets.forCommandLine('Nothing')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await layoutPresets.save(null, sampleLayoutPreset('channel look'));
    expect((await layoutPresets.forCommandLine('channel look')).manifest.name).toBe('channel look');
    await layoutPresets.save(null, sampleLayoutPreset('Twice'));
    await layoutPresets.save(null, sampleLayoutPreset('Twice'));
    await expect(layoutPresets.forCommandLine('Twice')).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    const layoutPreset = layoutPresetWithAsset();
    const file = await writeArchive(
      'logo.ordlayout',
      layoutPresetArchive(layoutPreset, new Map([[layoutPreset.assets[0]!.sha256, TINY_PNG]])),
    );
    expect(await layoutPresets.forCommandLine(file)).toEqual(layoutPreset);
    expect(await libraryFiles()).toContain(
      path.join('assets', `${layoutPreset.assets[0]!.sha256}.png`),
    );
  });

  it("finds the built-in layout presets by name, the user's own of the same name first", async () => {
    const layoutPresets = service();
    for (const builtin of BUILTIN_LAYOUT_PRESETS) {
      const found = await layoutPresets.forCommandLine(builtin.name);
      expect(found.manifest.name).toBe(builtin.name);
      // The parts the app applies, as a layout preset that passes the same check as a saved one.
      expect(found.parts.tracks).toEqual(builtin.parts.tracks);
      expect(found.parts.scenes).toEqual(builtin.parts.scenes);
      expect(found.parts.thumb).toEqual(builtin.parts.thumb);
      expect(found.stylePacks).toEqual([]);
      expect(checkLayoutPreset(found)).toBeNull();
    }
    expect((await layoutPresets.forCommandLine('aRc')).manifest.name).toBe('Arc');
    // A built-in layout preset is not changed by what the caller does with the one it got.
    const first = await layoutPresets.forCommandLine('Arc');
    first.parts.tracks!.video.length = 0;
    expect((await layoutPresets.forCommandLine('Arc')).parts.tracks).toEqual(
      BUILTIN_LAYOUT_PRESETS.find((entry) => entry.name === 'Arc')!.parts.tracks,
    );
    // The user's own of the same name wins; another case of a built-in's name does not beat an
    // exact match of it.
    await layoutPresets.save(null, sampleLayoutPreset('Arc'));
    expect((await layoutPresets.forCommandLine('Arc')).manifest.description).toBeNull();
    await layoutPresets.save(null, sampleLayoutPreset('hairline'));
    expect((await layoutPresets.forCommandLine('Hairline')).manifest.name).toBe('Hairline');
    expect((await layoutPresets.forCommandLine('Hairline')).manifest.description).not.toBeNull();
    expect((await layoutPresets.forCommandLine('hairline')).manifest.name).toBe('hairline');
    // The caller can still refuse it.
    await expect(
      layoutPresets.forCommandLine('Block', () => {
        throw new Error('refused');
      }),
    ).rejects.toThrow('refused');
  });

  it('let the caller refuse a layout preset before any of its files is added', async () => {
    const layoutPresets = service();
    const layoutPreset = layoutPresetWithAsset();
    const file = await writeArchive(
      'logo.ordlayout',
      layoutPresetArchive(layoutPreset, new Map([[layoutPreset.assets[0]!.sha256, TINY_PNG]])),
    );
    const seen: LayoutPreset[] = [];
    await expect(
      layoutPresets.forCommandLine(file, (read) => {
        seen.push(read);
        throw new Error('no such skin');
      }),
    ).rejects.toThrow('no such skin');
    expect(seen).toEqual([layoutPreset]);
    expect(await libraryFiles()).toEqual([]);
    await expect(
      layoutPresets.forCommandLine(path.join(root, 'missing.ordlayout')),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', message: expect.stringMatching(/not found/) });
  });
});
