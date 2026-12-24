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
  themeResetItems,
  withThemeItem,
  withThemeItemReset,
} from '../src/theme/theme-items.ts';
import { letterItemShown } from '../src/style-packs/outline-defaults.ts';
import { NO_OUTLINE_FACTS } from '../src/style-packs/outline-reads.ts';
import type { ElementClip } from '../src/edit/edit-timeline.ts';
import type { ThemeItemId } from '../src/theme/theme-items.ts';
import { BUILTIN_THEMES, BUILTIN_THEME_IDS, checkComponentTheme } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { element, timeline, videoTrack } from './edit-fixtures.ts';
import { ok } from './edit-ops-fixtures.ts';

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
    expect(() => withThemeItem(ARC, themeItemOf('accent')!, AUTO_ITEM)).toThrow();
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
      [...themeItemsUsedBy(clip, BUILTIN_STYLES)].filter((id) => /^textOutline(Colour)?$/.test(id));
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

  it('keeps a group some elements have out of the folder’s shared theme', () => {
    const preset = withTheme('combo', (theme) => theme);
    for (const track of preset.parts.tracks!.video) {
      if (!('clips' in track)) continue;
      for (const clip of track.clips) {
        if (clip.type !== 'combo') {
          clip.theme = withThemeItem(clip.theme!, 'textOutline.accent', 0.02);
        }
      }
    }
    const { layout, again } = roundTrip(preset);
    expect(layout.theme).not.toHaveProperty('text.outlineGroups');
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

describe('the outline of one group of letters', () => {
  const groupWidth = themeItemOf('textOutline.accent')!;
  const groupColour = themeItemOf('textOutlineColour.accent')!;

  it('is stored for what was set alone, and putting it back leaves no empty object', () => {
    for (const id of BUILTIN_THEME_IDS) {
      expect(BUILTIN_THEMES[id].text, id).not.toHaveProperty('outlineGroups');
    }
    const narrow = withThemeItem(ARC, groupWidth, 0.02);
    expect(narrow.text.outlineGroups).toEqual({ accent: { width: 0.02 } });
    expect(narrow.text).not.toHaveProperty('outline');
    const both = withThemeItem(narrow, groupColour, '#102030');
    expect(both.text.outlineGroups).toEqual({ accent: { width: 0.02, colour: '#102030' } });
    expect(editedThemeItems(both)).toEqual([groupWidth, groupColour]);
    expect(withThemeItemReset(both, groupColour)).toEqual(narrow);
    const back = withThemeItemReset(narrow, groupWidth);
    expect(back).toEqual(ARC);
    expect(Object.keys(back.text)).toEqual(Object.keys(ARC.text));
    expect(withThemeItem(ARC, groupWidth, AUTO_ITEM)).toEqual(ARC);
  });

  it('is what a reset of the outline rows takes along, each row its own field', () => {
    const ids = (target: Parameters<typeof themeResetItems>[0]) =>
      themeResetItems(target).items.map((item) => item.id);
    expect(ids('textOutline')).toEqual([
      'textOutline',
      'textOutline.text',
      'textOutline.accent',
      'textOutline.muted',
      'textOutline.others',
    ]);
    expect(ids('textOutlineColour')).toEqual([
      'textOutlineColour',
      'textOutlineColour.text',
      'textOutlineColour.accent',
      'textOutlineColour.muted',
      'textOutlineColour.others',
    ]);
    expect(ids('outlineGroup.accent')).toEqual(['textOutline.accent', 'textOutlineColour.accent']);
    expect(themeResetItems('outlineGroup.accent').label).toBe('Accent outline');
    expect(ids('judgements')).toHaveLength(4);
    expect(ids('accent')).toEqual(['accent']);
  });

  it('is checked with the ranges of the two fields of the whole outline', () => {
    const wrong = (outlineGroups: unknown) =>
      problem({ ...ARC, text: { ...ARC.text, outlineGroups } });
    expect(wrong({})).toBeNull();
    expect(wrong({ muted: {} })).toBeNull();
    expect(wrong({ text: { width: 0 }, others: { colour: '#000000' } })).toBeNull();
    expect(wrong({ text: { width: 0.2 } })).toContain('outlineGroups.text.width');
    expect(wrong({ text: { colour: 'red' } })).toContain('outlineGroups.text.colour');
    expect(wrong({ text: { share: 0.02 } })).toContain('outlineGroups.text');
    expect(wrong({ soft: { width: 0.02 } })).toContain('outlineGroups');
    expect(wrong(undefined)).toContain('outlineGroups');
  });

  it('comes back from a layout folder for the elements that have it and no other', () => {
    const set = (theme: ComponentTheme) =>
      withThemeItem(withThemeItem(theme, groupWidth, 0.02), groupColour, '#102030');
    const preset = withTheme('combo', set);
    const { layout, unheld } = presetToLookFolder(preset);
    expect(unheld).toEqual([]);
    expect(readLayoutFile(structuredClone(layout)).problems).toEqual([]);
    expect(layout.theme).not.toHaveProperty('text.outlineGroups');
    const again = themesOf(
      lookFolderToPreset(
        { layout, styles: new Map() },
        { appVersion: 'x', createdAt: 'y' },
      ) as never,
    );
    for (const [type, theme] of themesOf(preset)) expect(again.get(type), type).toEqual(theme);
  });
});

describe('writing what an outline item stands at anyway', () => {
  const clipOf = (styleId: string, theme = ARC) =>
    element('a', 'combo', 0, 1000, { styleId, theme: structuredClone(theme) });

  /** The theme of the clip of `styleId` after each of the writes. */
  function written(styleId: string, ...writes: [ThemeItemId, unknown][]): ComponentTheme {
    let now = timeline({ video: [videoTrack('t', [clipOf(styleId)])] });
    for (const [item, value] of writes) {
      now = ok(now, { op: 'setThemeItem', clips: ['a'], item, value } as never).timeline;
    }
    return (now.video[0]!.clips[0] as ElementClip).theme;
  }

  it('stores nothing where the picture stays: no width, the surface, and for a group the row above', () => {
    expect(written('builtin:combo.arc', ['textOutline', 0])).toEqual(ARC);
    expect(written('builtin:combo.arc', ['textOutlineColour', ARC.colours.surface])).toEqual(ARC);
    // The edge is 1 px on letters of 28 and of 20: neither 4 % nor the surface draws the same.
    expect(written('builtin:combo.visor', ['textOutline', 0.04]).text.outline).toBe(0.04);
    expect(written('builtin:combo.visor', ['textOutline', 0]).text.outline).toBe(0);
    expect(
      written('builtin:combo.visor', ['textOutlineColour', ARC.colours.surface]).text.outlineColour,
    ).toBe(ARC.colours.surface);
    const whole = written('builtin:combo.arc', ['textOutline', 0.08]);
    expect(written('builtin:combo.arc', ['textOutline', 0.08], ['textOutline.text', 0.08])).toEqual(
      whole,
    );
    expect(
      written(
        'builtin:combo.arc',
        ['textOutlineColour', '#102030'],
        ['textOutlineColour.muted', '#102030'],
      ).text,
    ).not.toHaveProperty('outlineGroups');
  });

  it('takes a group back to the row above by writing that value', () => {
    const theme = written(
      'builtin:combo.arc',
      ['textOutline', 0.08],
      ['textOutline.text', 0.02],
      ['textOutline.text', 0.08],
    );
    expect(theme.text).not.toHaveProperty('outlineGroups');
    expect(theme.text.outline).toBe(0.08);
  });

  it('keeps what a group has of its own when the row above changes', () => {
    const theme = written('builtin:combo.arc', ['textOutline.accent', 0.02], ['textOutline', 0.08]);
    expect(theme.text.outlineGroups).toEqual({ accent: { width: 0.02 } });
  });
});

describe('the automatic colour of the outline of a group', () => {
  const shown = (theme: ComponentTheme, id: ThemeItemId) =>
    letterItemShown(withThemeItem(theme, 'textOutline', 0.08), NO_OUTLINE_FACTS, themeItemOf(id)!);

  it('is the surface, or black or white where the group’s colour is too close to it', () => {
    expect(shown(ARC, 'textOutlineColour.text')).toBe(ARC.colours.surface);
    const dark = withThemeItem(ARC, 'accent', '#101418');
    expect(shown(dark, 'textOutlineColour.accent')).toBe('#ffffff');
    expect(shown(dark, 'textOutlineColour')).toBe(ARC.colours.surface);
    expect(shown(dark, 'textOutlineColour.others')).toBe(ARC.colours.surface);
    const chosen = withThemeItem(dark, 'textOutlineColour', '#102030');
    expect(shown(chosen, 'textOutlineColour.accent')).toBe('#102030');
  });
});

describe('an empty group in a file', () => {
  it('is read as absent', () => {
    for (const outlineGroups of [{}, { accent: {} }]) {
      const theme = { ...ARC, text: { ...ARC.text, outlineGroups } };
      expect(() => checkComponentTheme(theme, 'theme')).not.toThrow();
      expect(isThemeUnedited(theme)).toBe(true);
      expect(editedThemeItems(theme)).toEqual([]);
    }
  });
});
