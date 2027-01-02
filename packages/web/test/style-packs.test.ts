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
  CLASSIC_THEME,
} from '@ord/core';
import type { InstalledStylePack, OptionSpec } from '@ord/core';
import {
  applyEdit,
  cardClipsOf,
  elementClipsOf,
  layoutPresetTracksOf,
  resolveClipLooks,
} from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { installedPacksUsedBy } from '../src/layout-presets/layout-preset-look.ts';
import {
  boxOnStyleChange,
  drawnStylesOf,
  resolveHudStyle,
  sizeKeepsAspect,
} from '../src/render/hud/hud-styles.ts';
import {
  currentStyles,
  installedPacks,
  setInstalledPacks,
} from '../src/render/pack/installed-packs.ts';
import { optionGroups } from '../src/studio/panel/style-section.ts';
import { packUse, removalWarning } from '../src/studio/style/style-packs.ts';
import { rowEnabled } from '../src/ui/options-form.ts';
import { editContext, newTimeline } from './project-fixtures.ts';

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

/** The default time line with its combo clip stored as drawn in the pack's style `example:combo.pop`. */
function timelineWithPopCombo(): EditTimeline {
  const timeline = newTimeline();
  const combo = elementClipsOf(timeline).find((clip) => clip.type === 'combo')!;
  combo.styleId = 'example:combo.pop';
  combo.options = {};
  return timeline;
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

describe('an element clip in a pack style', () => {
  it('can be chosen, with the pack options at their defaults and the style’s own box', () => {
    setInstalledPacks([pack()]);
    const timeline = newTimeline();
    const combo = elementClipsOf(timeline).find((entry) => entry.type === 'combo')!;
    const result = applyEdit(
      timeline,
      { op: 'setLook', clips: [combo.id], styleId: 'example:combo.pop' },
      { ...editContext(), styles: currentStyles(), boxOnStyleChange, keepsAspect: sizeKeepsAspect },
    );
    if (!result.ok) throw new Error(result.reason);
    const clip = elementClipsOf(result.timeline).find((entry) => entry.id === combo.id)!;
    expect(clip.styleId).toBe('example:combo.pop');
    expect(clip.options).toEqual(defaultOptions(currentStyles().get('example:combo.pop')!.options));
    expect(clip.transform.rect).toBeNull();
  });

  it('is drawn as a box of the pack natural size at its place, until packs are drawn', () => {
    setInstalledPacks([pack()]);
    expect(drawnStylesOf('combo').map((style) => style.id)).toContain('example:combo.pop');
    const resolved = resolveHudStyle(
      { type: 'combo', styleId: 'example:combo.pop', options: {} },
      'horizontal',
    );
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
    const look = { type: 'combo', styleId: 'example:combo.pop', options: {} } as const;
    setInstalledPacks([]);
    expect(drawnStylesOf('combo').map((style) => style.id)).not.toContain('example:combo.pop');
    const resolved = resolveHudStyle(look, 'horizontal');
    expect(resolved.warning).toMatchObject({ problem: 'unknown', styleId: 'example:combo.pop' });
    expect('id' in resolved && resolved.id).toBe('builtin:combo.classic');
  });

  it('is kept when a time line is read while the pack is installed, and falls back when it is not', () => {
    setInstalledPacks([pack()]);
    const chosen = timelineWithPopCombo();
    const styleOf = (timeline: EditTimeline) =>
      elementClipsOf(timeline).find((clip) => clip.type === 'combo')!.styleId;
    expect(styleOf(resolveClipLooks(chosen, currentStyles()).timeline)).toBe('example:combo.pop');
    setInstalledPacks([]);
    const resolved = resolveClipLooks(chosen, currentStyles());
    expect(styleOf(resolved.timeline)).toBe('builtin:combo.classic');
    expect(resolved.warnings.length).toBeGreaterThan(0);
  });
});

describe('the packs a layout preset lists', () => {
  it('are the installed packs the parts use, with the version and file', () => {
    setInstalledPacks([pack('2.1.0')]);
    const tracksOf = (timeline: EditTimeline) =>
      layoutPresetTracksOf(timeline, editContext().frameMs);
    expect(installedPacksUsedBy({ tracks: tracksOf(newTimeline()) })).toEqual([]);
    expect(installedPacksUsedBy({ tracks: tracksOf(timelineWithPopCombo()) })).toEqual([
      { id: 'example:combo.pop', version: '2.1.0', sha256: HASH },
    ]);
    // A pack that is not installed is left out.
    setInstalledPacks([]);
    expect(installedPacksUsedBy({ tracks: tracksOf(timelineWithPopCombo()) })).toEqual([]);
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
  const project = () => ({
    timeline: timelineWithPopCombo(),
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
    expect(use.elements).toEqual(['Combo']);
    expect(packUse('example:combo.none', project(), [])).toEqual({
      elements: [],
      layoutPresets: [],
    });
  });

  it('finds the card clips drawn in the pack, after the elements', () => {
    const base = project();
    const cards = cardClipsOf(base.timeline);
    const beatmap = cards.find((card) => card.scene === 'beatmapCard')!;
    const results = cards.find((card) => card.scene === 'results')!;
    beatmap.styleId = 'example:beatmapCard.plain';
    // A card's own name is shown instead of its kind's.
    results.styleId = 'example:beatmapCard.plain';
    results.name = 'Outro';
    expect(packUse('example:beatmapCard.plain', base, []).elements).toEqual([
      'Beatmap card',
      'Outro',
    ]);
  });

  it('does not count the look kept for new cards, which is not in the video', () => {
    const base = project();
    base.scenes.results = { styleId: 'example:results.plain', options: {}, theme: CLASSIC_THEME };
    expect(packUse('example:results.plain', base, []).elements).toEqual([]);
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
      'Combo is drawn in it and will fall back to the default style; Mine carries it and is not affected: the pack file stays with it.',
    );
    expect(removalWarning({ elements: ['A', 'B'], layoutPresets: [] })).toContain(
      'are drawn in it',
    );
    expect(removalWarning({ elements: [], layoutPresets: ['A', 'B'] })).toBe(
      'A, B carry it and are not affected: the pack file stays with them.',
    );
  });
});
