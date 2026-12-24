// The two items of the text outline: absent is Auto, a value is checked, putting one back takes the
// field away, and a layout folder carries them for the entries that have them and no other.
import { describe, expect, it } from 'vitest';
import { firstProblem } from '../src/field-checks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { builtinAsLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import { lookFolderToPreset, presetToLookFolder } from '../src/style-folders/layout-convert.ts';
import { readLayoutFile } from '../src/style-folders/layout-file.ts';
import { themeItemsUsedBy } from '../src/edit/clip-theme.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import {
  AUTO_ITEM,
  editedThemeItems,
  isThemeUnedited,
  themeItemOf,
  themeItemValue,
  withThemeItem,
  withThemeItemReset,
} from '../src/theme/theme-items.ts';
import { BUILTIN_THEMES, BUILTIN_THEME_IDS, checkComponentTheme } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { element } from './edit-fixtures.ts';

const ARC = BUILTIN_THEMES.arc;
const width = themeItemOf('textOutline')!;
const colour = themeItemOf('textOutlineColour')!;
const problem = (theme: unknown): string | null =>
  firstProblem(() => checkComponentTheme(theme, 'theme'));

describe('the outline of a theme’s text', () => {
  it('is in no built-in theme, where both items read Auto', () => {
    for (const id of BUILTIN_THEME_IDS) {
      const theme = BUILTIN_THEMES[id];
      expect(theme.text, id).not.toHaveProperty('outline');
      expect(theme.text, id).not.toHaveProperty('outlineColour');
      expect(themeItemValue(theme, width)).toBe(AUTO_ITEM);
      expect(themeItemValue(theme, colour)).toBe(AUTO_ITEM);
    }
  });

  it('takes a share of the letter height from 0 to 0.12, stored as a hundredth, and a colour', () => {
    expect(withThemeItem(ARC, width, 0.1 * 0.7).text.outline).toBe(0.07);
    expect(withThemeItem(ARC, width, 0).text.outline).toBe(0);
    expect(withThemeItem(ARC, width, 0.12).text.outline).toBe(0.12);
    expect(withThemeItem(ARC, colour, '#102030').text.outlineColour).toBe('#102030');
    for (const value of [-0.01, 0.13, 1, Number.NaN, '0.05', null]) {
      expect(() => withThemeItem(ARC, width, value), String(value)).toThrow();
    }
    for (const value of ['red', '#ABCDEF', 3]) {
      expect(() => withThemeItem(ARC, colour, value), String(value)).toThrow();
    }
    // Only an optional item takes Auto.
    expect(() => withThemeItem(ARC, themeItemOf('textShadow')!, AUTO_ITEM)).toThrow();
  });

  it('is checked where it is, and a theme without it passes as before', () => {
    const set = withThemeItem(withThemeItem(ARC, width, 0.08), colour, '#102030');
    expect(problem(set)).toBeNull();
    expect(problem(ARC)).toBeNull();
    const wrong = (text: Record<string, unknown>) =>
      problem({ ...ARC, text: { ...ARC.text, ...text } });
    expect(wrong({ outline: 0.2 })).toContain('theme.text.outline');
    expect(wrong({ outline: undefined })).toContain('theme.text.outline');
    expect(wrong({ outlineColour: 'red' })).toContain('theme.text.outlineColour');
    expect(wrong({ outlines: 1 })).toContain('theme.text');
  });

  it('counts as edited when it is there, 0 included, and Auto takes the field away', () => {
    for (const [item, value] of [
      [width, 0],
      [width, 0.08],
      [colour, '#102030'],
    ] as const) {
      const set = withThemeItem(ARC, item, value);
      expect(editedThemeItems(set)).toEqual([item]);
      expect(isThemeUnedited(set)).toBe(false);
      for (const back of [withThemeItemReset(set, item), withThemeItem(set, item, AUTO_ITEM)]) {
        expect(back).toEqual(ARC);
        expect(Object.keys(back.text)).toEqual(Object.keys(ARC.text));
        expect(isThemeUnedited(back)).toBe(true);
      }
    }
  });

  it('can be changed on a style of a pack and on Freeze, and on nothing else', () => {
    const items = (clip: Parameters<typeof themeItemsUsedBy>[0]) =>
      [...themeItemsUsedBy(clip, BUILTIN_STYLES)].filter((id) => id.startsWith('textOutline'));
    const both = ['textOutline', 'textOutlineColour'];
    expect(items(element('a', 'combo', 0, 1000, { styleId: 'builtin:combo.arc' }))).toEqual(both);
    // The skip button of the skin is drawn by no style pack.
    expect(items(element('b', 'skip', 0, 1000))).toEqual([]);
    const fail = { id: 'f', kind: 'fail', theme: ARC } as never;
    expect(items({ ...(fail as object), style: 'freeze' } as never)).toEqual(both);
    expect(items({ ...(fail as object), style: 'classic' } as never)).toEqual([]);
  });
});

/** The preset of Showcase with the theme of its clip of `type` changed. */
function withTheme(type: string, change: (theme: ComponentTheme) => ComponentTheme) {
  const preset = structuredClone(
    builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === 'builtin:showcase')!),
  );
  for (const track of preset.parts.tracks!.video) {
    if (!('clips' in track)) continue;
    for (const clip of track.clips) if (clip.type === type) clip.theme = change(clip.theme);
  }
  return preset;
}

const themesOf = (preset: ReturnType<typeof withTheme>): Map<string, ComponentTheme> =>
  new Map(
    preset.parts
      .tracks!.video.flatMap((track) => ('clips' in track ? track.clips : []))
      .map((clip) => [clip.type, clip.theme]),
  );

describe('the outline in a layout folder', () => {
  const outlined = (theme: ComponentTheme) =>
    withThemeItem(withThemeItem(theme, width, 0.08), colour, '#102030');

  const roundTrip = (preset: ReturnType<typeof withTheme>) => {
    const { layout, unheld } = presetToLookFolder(preset);
    expect(unheld).toEqual([]);
    expect(readLayoutFile(structuredClone(layout)).problems).toEqual([]);
    const again = lookFolderToPreset(
      { layout, styles: new Map() },
      { appVersion: 'x', createdAt: 'y' },
    );
    return { layout, again: themesOf(again as never) };
  };

  it('comes back for the one element that has it, and for no other', () => {
    const preset = withTheme('combo', outlined);
    const { layout, again } = roundTrip(preset);
    expect(layout.theme).not.toHaveProperty('text.outline');
    for (const [type, theme] of themesOf(preset)) expect(again.get(type), type).toEqual(theme);
  });

  it('comes back when every element but one has it', () => {
    let preset = withTheme('combo', (theme) => theme);
    for (const [type] of themesOf(preset)) {
      if (type === 'combo') continue;
      for (const track of preset.parts.tracks!.video) {
        if (!('clips' in track)) continue;
        for (const clip of track.clips) if (clip.type === type) clip.theme = outlined(clip.theme);
      }
    }
    preset = structuredClone(preset);
    const { again } = roundTrip(preset);
    for (const [type, theme] of themesOf(preset)) expect(again.get(type), type).toEqual(theme);
  });
});
