/**
 * Installed style packs in the page: the registry they join, picking one for an element, what
 * an element in a pack's style is drawn as, the fallback when the pack is removed, and the
 * packs a layout preset lists.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  builtinSceneChoices,
  defaultOptions,
  newThumbnailDesign,
  resolveLayout,
} from '@ord/core';
import type { InstalledStylePack, OptionSpec, VideoLayout } from '@ord/core';
import { setStyle, elementOf } from '../src/project/layout-edit.ts';
import { installedPacksUsedBy } from '../src/layout-presets/layout-preset-look.ts';
import { boxOnStyleChange, drawnStylesOf, resolveHudStyle } from '../src/render/hud/hud-styles.ts';
import {
  currentStyles,
  installedPacks,
  setInstalledPacks,
} from '../src/render/pack/installed-packs.ts';
import { defaultLayout } from '@ord/core';
import { optionGroups } from '../src/studio/panel/style-section.ts';
import { packUse, removalWarning } from '../src/studio/style-packs.ts';
import { rowEnabled } from '../src/ui/options-form.ts';

const HASH = 'e'.repeat(64);

/** A combo pack (the size and place of the format's example counter, one option). */
function pack(version = '1.0.0'): InstalledStylePack {
  return {
    sha256: HASH,
    manifest: {
      format: 'osu-replay-director/style',
      formatVersion: 1,
      id: 'example:combo.pop',
      type: 'combo',
      name: 'Pop counter',
      version,
      author: 'example',
      license: 'CC0-1.0',
      box: { width: 260, height: 100, resize: 'scale' },
      place: { x: 24, y: 960 },
      params: [
        { key: 'size', kind: 'number', label: 'Text size', default: 64, min: 32, max: 90, step: 1 },
      ],
      root: [{ type: 'text', text: '{combo}', x: 0, y: 88, size: 'var(--size)' }],
    },
    needs: ['hits'],
  };
}

function layoutWithCombo(): VideoLayout {
  return defaultLayout();
}

afterEach(() => setInstalledPacks([]));

describe('the registry with packs', () => {
  it('is the built-in styles until a pack is installed', () => {
    expect(currentStyles()).toBe(BUILTIN_STYLES);
    expect(installedPacks()).toEqual([]);
  });

  it('adds the styles of installed packs after the built-in ones, and takes them away', () => {
    setInstalledPacks([pack()]);
    const style = currentStyles().get('example:combo.pop')!;
    expect(style.pack).toMatchObject({ sha256: HASH, version: '1.0.0' });
    expect(currentStyles().stylesOf('combo').at(-1)).toBe(style);
    setInstalledPacks([]);
    expect(currentStyles().get('example:combo.pop')).toBeUndefined();
  });
});

describe('an element in a pack style', () => {
  it('can be chosen, with the pack options at their defaults', () => {
    setInstalledPacks([pack()]);
    const layout = layoutWithCombo();
    const combo = layout.elements.find((element) => element.type === 'combo')!;
    const next = setStyle(layout, combo.id, 'example:combo.pop', 'own');
    const element = elementOf(next, combo.id);
    expect(element.styleId).toBe('example:combo.pop');
    expect(element.options).toEqual(
      defaultOptions(currentStyles().get('example:combo.pop')!.options),
    );
    expect(element.rect).toBeNull();
  });

  it('is drawn as a box of the pack natural size at its place, until packs are drawn', () => {
    setInstalledPacks([pack()]);
    expect(drawnStylesOf('combo').map((style) => style.id)).toContain('example:combo.pop');
    const combo = layoutWithCombo().elements.find((element) => element.type === 'combo')!;
    const resolved = resolveHudStyle({ ...combo, styleId: 'example:combo.pop', options: {} });
    expect('style' in resolved && resolved.style).toMatchObject({
      placement: 'box',
      defaultBox: { x: 24, y: 960, width: 260, height: 100 },
    });
    expect('style' in resolved && resolved.warning).toBeNull();
    expect(boxOnStyleChange('builtin:combo.classic', 'example:combo.pop')).toEqual({
      width: 260,
      height: 100,
    });
  });

  it('falls back to the default style, with a warning, when the pack is removed', () => {
    setInstalledPacks([pack()]);
    const combo = layoutWithCombo().elements.find((element) => element.type === 'combo')!;
    const element = { ...combo, styleId: 'example:combo.pop', options: {} };
    setInstalledPacks([]);
    expect(drawnStylesOf('combo').map((style) => style.id)).not.toContain('example:combo.pop');
    const resolved = resolveHudStyle(element);
    expect(resolved.warning).toMatchObject({ problem: 'unknown', styleId: 'example:combo.pop' });
    expect('id' in resolved && resolved.id).toBe('builtin:combo.classic');
  });

  it('is kept when a layout is read while the pack is installed, and falls back when it is not', () => {
    const layout = layoutWithCombo();
    const combo = layout.elements.find((element) => element.type === 'combo')!;
    setInstalledPacks([pack()]);
    const chosen = setStyle(layout, combo.id, 'example:combo.pop', 'own');
    expect(elementOf(resolveLayout(chosen, currentStyles()).layout, combo.id).styleId).toBe(
      'example:combo.pop',
    );
    setInstalledPacks([]);
    const resolved = resolveLayout(chosen, currentStyles());
    expect(elementOf(resolved.layout, combo.id).styleId).toBe('builtin:combo.classic');
    expect(resolved.warnings.length).toBeGreaterThan(0);
  });
});

describe('the packs a layout preset lists', () => {
  it('are the installed packs the parts use, with the version and file', () => {
    setInstalledPacks([pack('2.1.0')]);
    const layout = layoutWithCombo();
    const combo = layout.elements.find((element) => element.type === 'combo')!;
    expect(installedPacksUsedBy({ layout })).toEqual([]);
    const chosen = setStyle(layout, combo.id, 'example:combo.pop', 'own');
    expect(installedPacksUsedBy({ layout: chosen })).toEqual([
      { id: 'example:combo.pop', version: '2.1.0', sha256: HASH },
    ]);
  });
});

describe('the inspector of a pack', () => {
  const schema: OptionSpec[] = [
    { key: 'avatar', kind: 'boolean', label: 'Avatar', default: false, group: 'Avatar' },
    {
      key: 'size',
      kind: 'number',
      label: 'Size',
      default: 72,
      min: 40,
      max: 100,
      step: 2,
      group: 'Avatar',
      enabledIf: 'var(--avatar)',
    },
    { key: 'colour', kind: 'colour', label: 'Colour', default: 'accent' },
  ];

  it('puts the options in sections, those without a group under the style name first', () => {
    expect(
      optionGroups(schema, 'Pop options').map(([title, specs]) => [
        title,
        specs.map((spec) => spec.key),
      ]),
    ).toEqual([
      ['Avatar', ['avatar', 'size']],
      ['Pop options', ['colour']],
    ]);
  });

  it('greys a row by its enabledIf with the options the style has, a missing one at its default', () => {
    const size = schema[1]!;
    expect(rowEnabled(size, schema, { avatar: true })).toBe(true);
    expect(rowEnabled(size, schema, { avatar: false })).toBe(false);
    // The element stored no value for it: its default (false) decides.
    expect(rowEnabled(size, schema, {})).toBe(false);
    expect(rowEnabled(schema[0]!, schema, {})).toBe(true);
  });
});

describe('removing a pack', () => {
  const layout = (): VideoLayout => {
    const base = layoutWithCombo();
    return {
      ...base,
      elements: base.elements.map((element) =>
        element.type === 'combo' ? { ...element, styleId: 'example:combo.pop' } : element,
      ),
    };
  };
  const project = () => ({
    layout: layout(),
    scenes: builtinSceneChoices(),
    thumbnail: newThumbnailDesign(),
  });
  const preset = (name: string, ids: string[]) =>
    ({
      layoutPreset: {
        manifest: { name },
        stylePacks: ids.map((id) => ({ id, version: '1.0.0', sha256: HASH })),
      },
    }) as never;

  it('finds the elements and saved layout presets that use the pack', () => {
    const use = packUse('example:combo.pop', project(), [
      preset('Mine', ['example:combo.pop']),
      preset('Other', []),
    ]);
    expect(use.layoutPresets).toEqual(['Mine']);
    expect(use.elements).toHaveLength(2);
    expect(packUse('example:combo.none', project(), [])).toEqual({
      elements: [],
      layoutPresets: [],
    });
  });

  it('finds the cards drawn in the pack, after the elements', () => {
    const scenes = {
      ...project().scenes,
      beatmapCard: { styleId: 'example:beatmapCard.plain', options: {} },
      results: { styleId: 'example:beatmapCard.plain', options: {} },
    };
    expect(packUse('example:beatmapCard.plain', { ...project(), scenes }, []).elements).toEqual([
      'Beatmap card',
      'Results',
    ]);
  });

  it('finds the thumbnail drawn in the pack, after the cards', () => {
    const thumbnail = { ...newThumbnailDesign(), styleId: 'example:thumbnail.line' };
    expect(packUse('example:thumbnail.line', { ...project(), thumbnail }, []).elements).toEqual([
      'Thumbnail',
    ]);
    expect(packUse('example:thumbnail.line', project(), []).elements).toEqual([]);
  });

  it('says what falls back, and nothing for an unused pack', () => {
    expect(removalWarning({ elements: [], layoutPresets: [] })).toBeNull();
    expect(removalWarning({ elements: ['Combo'], layoutPresets: ['Mine'] })).toBe(
      'Combo is drawn in it and will fall back to the default style; Mine carries it, and will have no pack file to export.',
    );
    expect(removalWarning({ elements: ['A', 'B'], layoutPresets: [] })).toContain(
      'are drawn in it',
    );
  });
});
