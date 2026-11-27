import { describe, expect, it } from 'vitest';
import {
  layoutPresetWithPack,
  layoutPresetWithScenePack,
  sampleLayoutPreset,
} from '../../../test-support/layout-presets.ts';
import {
  archiveAssetsProblem,
  archiveProblem,
  stylePackEntryName,
} from '../src/layout-presets/archive.ts';
import type { ArchiveEntry } from '../src/layout-presets/archive.ts';
import { checkLayoutPreset } from '../src/layout-presets/check-layout-preset.ts';
import { LAYOUT_PRESET_LIMITS } from '../src/layout-presets/layout-preset.ts';
import type { LayoutPreset } from '../src/layout-presets/layout-preset.ts';
import {
  layoutPresetWithParts,
  packStyleIds,
  partsAssetHashes,
} from '../src/layout-presets/layout-preset-parts.ts';
import { assetReferences } from '../src/style-packs/style-assets.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { minimalPack } from './style-pack-fixtures.ts';

const HASH = 'a'.repeat(64);
const PACK = { id: 'example:combo.pop', version: '1.0.0', sha256: HASH };

function edited(change: (preset: LayoutPreset) => void): LayoutPreset {
  const preset = layoutPresetWithPack(PACK);
  change(preset);
  return preset;
}

describe('the style packs of a layout preset', () => {
  it('accepts a list that matches the styles the parts use', () => {
    expect(checkLayoutPreset(layoutPresetWithPack(PACK))).toBeNull();
    expect(checkLayoutPreset(sampleLayoutPreset())).toBeNull();
  });

  it('finds the styles outside the application own namespace', () => {
    expect([...packStyleIds(layoutPresetWithPack(PACK).parts)]).toEqual(['example:combo.pop']);
    expect(packStyleIds(sampleLayoutPreset().parts).size).toBe(0);
  });

  it('refuses a pack the parts do not use, and allows a style whose pack is not listed', () => {
    expect(
      checkLayoutPreset(
        edited((p) =>
          p.stylePacks.push({ ...PACK, id: 'example:pp.other', sha256: 'b'.repeat(64) }),
        ),
      ),
    ).toBe('stylePacks[1] must be a style pack the parts use');
    // A style whose pack is not listed was not installed where the preset was made: allowed.
    expect(checkLayoutPreset(edited((p) => (p.stylePacks = [])))).toBeNull();
  });

  it('refuses a bad entry: id, version, hash, twice, the builtin namespace', () => {
    expect(checkLayoutPreset(edited((p) => (p.stylePacks[0]!.id = 'nope')))).toContain(
      'stylePacks[0].id must be',
    );
    expect(checkLayoutPreset(edited((p) => (p.stylePacks[0]!.version = '1')))).toContain(
      'stylePacks[0].version',
    );
    expect(checkLayoutPreset(edited((p) => (p.stylePacks[0]!.sha256 = 'zz')))).toContain(
      'stylePacks[0].sha256',
    );
    expect(
      checkLayoutPreset(edited((p) => p.stylePacks.push({ ...PACK, sha256: 'c'.repeat(64) }))),
    ).toBe('stylePacks[1].id must be a style not listed before');
    expect(
      checkLayoutPreset(edited((p) => p.stylePacks.push({ ...PACK, id: 'example:pp.x' }))),
    ).toBe('stylePacks[1].sha256 must be a file not listed before');
    const builtin = edited((p) => {
      savedElementClips(p.parts.tracks!).find((clip) => clip.id === 'pack-1')!.styleId =
        'builtin:combo.classic';
      p.stylePacks = [{ ...PACK, id: 'builtin:combo.classic' }];
    });
    expect(checkLayoutPreset(builtin)).toContain("outside the application's own");
    expect(checkLayoutPreset({ ...layoutPresetWithPack(PACK), stylePacks: undefined })).toContain(
      'stylePacks must be',
    );
  });

  it('keeps only the packs the chosen parts use when it is cut down to parts', () => {
    const preset = layoutPresetWithPack(PACK);
    expect(layoutPresetWithParts(preset, ['tracks']).stylePacks).toEqual([PACK]);
    expect(layoutPresetWithParts(preset, ['theme']).stylePacks).toEqual([]);
    expect(checkLayoutPreset(layoutPresetWithParts(preset, ['theme', 'cursor']))).toBeNull();
    const cut = layoutPresetWithParts(preset, ['tracks']);
    cut.stylePacks[0]!.version = '9.9.9';
    expect(preset.stylePacks[0]!.version).toBe('1.0.0');
  });
});

describe('the style packs of a layout preset’s scenes', () => {
  const SCENE_PACK = { id: 'example:results.plain', version: '1.0.0', sha256: 'c'.repeat(64) };
  const withScenePack = (change: (preset: LayoutPreset) => void = () => {}): LayoutPreset => {
    const preset = layoutPresetWithScenePack(SCENE_PACK, { bar: false });
    change(preset);
    return preset;
  };

  it('counts a pack a scene is in as used, so that every pack is listed and every listing used', () => {
    expect(checkLayoutPreset(withScenePack())).toBeNull();
    expect([...packStyleIds(withScenePack().parts)]).toEqual(['example:results.plain']);
    // The list must hold the pack the scene uses when the pack is listed at all.
    expect(
      checkLayoutPreset(
        withScenePack((p) =>
          p.stylePacks.push({ ...PACK, id: 'example:pp.other', sha256: 'b'.repeat(64) }),
        ),
      ),
    ).toBe('stylePacks[1] must be a style pack the parts use');
    // Not listed: the pack was not installed where the preset was made.
    expect(checkLayoutPreset(withScenePack((p) => (p.stylePacks = [])))).toBeNull();
    // Listed but no scene uses it any more.
    expect(
      checkLayoutPreset(
        withScenePack(
          (p) => (p.parts.scenes!.results = sampleLayoutPreset().parts.scenes!.results),
        ),
      ),
    ).toBe('stylePacks[0] must be a style pack the parts use');
  });

  it('keeps the pack of a scene only with the scenes part', () => {
    const preset = withScenePack();
    expect(layoutPresetWithParts(preset, ['scenes']).stylePacks).toEqual([SCENE_PACK]);
    expect(layoutPresetWithParts(preset, ['tracks', 'theme']).stylePacks).toEqual([]);
    expect(checkLayoutPreset(layoutPresetWithParts(preset, ['scenes']))).toBeNull();
    // Both a scene's pack and an element's are kept with both parts.
    const both = withScenePack((p) => {
      const combo = layoutPresetWithPack(PACK);
      p.parts.tracks = combo.parts.tracks!;
      p.stylePacks.push(PACK);
    });
    expect(
      layoutPresetWithParts(both, ['tracks', 'scenes']).stylePacks.map((pack) => pack.id),
    ).toEqual(['example:results.plain', 'example:combo.pop']);
  });

  it('checks the option values of a known scene style, and let those of an unknown one pass', () => {
    // The Arc results have switches; a value of another kind is wrong, whoever made the layout preset.
    const wrong = sampleLayoutPreset();
    Object.assign(wrong.parts.scenes!.results[0]!.options, { topPlays: 3 });
    expect(checkLayoutPreset(wrong)).toBe(
      'parts.scenes.results[0].options.topPlays must be a valid boolean option',
    );
    // A style this version does not have: its options are not known to check.
    expect(checkLayoutPreset(withScenePack())).toBeNull();
  });
});

describe('the .ordlayout archive and style packs', () => {
  const entry = (name: string, size = 100): ArchiveEntry => ({
    name,
    kind: 'file',
    size,
    packedSize: size,
  });
  const json = entry('layout-preset.json');
  const style = entry(stylePackEntryName(HASH));

  it('names a pack by its hash', () => {
    expect(stylePackEntryName(HASH)).toBe(`styles/${HASH}.ordstyle`);
  });

  it('accepts a pack file within its limit and refuses others by name and size', () => {
    expect(archiveProblem([json, style])).toBeNull();
    expect(archiveProblem([json, entry(`styles/${HASH}.zip`)])).toContain('has no place');
    expect(archiveProblem([json, entry('styles/short.ordstyle')])).toContain('has no place');
    expect(
      archiveProblem([
        json,
        entry(`styles/${HASH}.ordstyle`, LAYOUT_PRESET_LIMITS.stylePackBytes + 1),
      ]),
    ).toContain('is larger than');
    expect(archiveProblem([json, { ...style, kind: 'symlink' }])).toContain('is not a plain file');
  });

  it('matches the listed packs to the archive both ways', () => {
    const preset = layoutPresetWithPack(PACK);
    const none = { ...preset, assets: [] };
    expect(archiveAssetsProblem(none, [json, style])).toBeNull();
    expect(archiveAssetsProblem(none, [json])).toBe('the style pack example:combo.pop is missing');
    expect(archiveAssetsProblem({ ...none, stylePacks: [] }, [json, style])).toBe(
      `${style.name} is not a file the layout preset lists`,
    );
  });
});

describe('library pictures chosen for a pack asset parameter', () => {
  it('count as files the layout preset uses, as picture files only', () => {
    const manifest = {
      ...minimalPack(),
      type: 'combo',
      id: 'example:combo.pic',
      params: [
        {
          key: 'picture',
          kind: 'asset',
          label: 'Picture',
          default: '',
          types: ['png', 'jpeg', 'webp', 'gif'],
        },
      ],
      root: [{ type: 'image', src: 'var(--picture)', width: 10, height: 10 }],
    };
    const result = validateStylePack(manifest, ['style.json']);
    expect(result.ok, JSON.stringify(!result.ok && result.errors)).toBe(true);
    if (!result.ok) return;
    const registry = registryWithPacks(BUILTIN_STYLES, [
      packStyleDefinition(result.pack.manifest, result.pack.needs, HASH),
    ]);
    expect(registry.get('example:combo.pic')?.options[0]).toMatchObject({
      kind: 'asset',
      types: ['png', 'jpeg', 'webp', 'gif'],
    });
    const preset = layoutPresetWithPack(
      { ...PACK, id: 'example:combo.pic' },
      { picture: 'd'.repeat(64) },
    );
    const { known } = assetReferences({ clips: savedElementClips(preset.parts.tracks!) }, registry);
    expect(known.get('d'.repeat(64))).toEqual(['png', 'jpeg', 'webp', 'gif']);
  });
});

describe('library pictures chosen for a card pack asset parameter', () => {
  const PICTURE = 'd'.repeat(64);
  const SCENE_PACK = { id: 'example:results.plain', version: '1.0.0', sha256: HASH };
  const registry = (() => {
    const result = validateStylePack(scenePackManifest('results', { picture: true }), [
      'style.json',
    ]);
    if (!result.ok) throw new Error('the made-up pack of a card is not sound');
    return registryWithPacks(BUILTIN_STYLES, [
      packStyleDefinition(result.pack.manifest, result.pack.needs, HASH),
    ]);
  })();
  const options = { bar: true, colour: '#ff5050', size: 96, picture: PICTURE };
  const withPicture = (): LayoutPreset => layoutPresetWithScenePack(SCENE_PACK, options);
  const listed = [{ sha256: PICTURE, type: 'png', name: 'card.png', bytes: 3, packed: true }];

  it('count as files the layout preset uses and must list', () => {
    const preset = withPicture();
    expect(partsAssetHashes(preset.parts, registry).has(PICTURE)).toBe(true);
    expect(checkLayoutPreset(preset, registry)).toBe(
      `assets must be a list with every file the parts use (${PICTURE} is missing)`,
    );
    preset.assets = listed.map((asset) => ({ ...asset, type: 'png' as const }));
    expect(checkLayoutPreset(preset, registry)).toBeNull();
  });

  it('are refused as a kind the option does not take', () => {
    const preset = withPicture();
    preset.assets = [{ ...listed[0]!, type: 'mp4' }];
    expect(checkLayoutPreset(preset, registry)).toBe(
      'assets[0].type must be a kind of file its option takes',
    );
  });

  it('stay with the scenes part and go with it alone', () => {
    const preset = withPicture();
    preset.assets = listed.map((asset) => ({ ...asset, type: 'png' as const }));
    const scenes = layoutPresetWithParts(preset, ['scenes'], registry);
    expect(scenes.assets.map((asset) => asset.sha256)).toEqual([PICTURE]);
    expect(checkLayoutPreset(scenes, registry)).toBeNull();
    const theme = layoutPresetWithParts(preset, ['theme'], registry);
    expect(theme.assets).toEqual([]);
  });
});
