/**
 * The one-time writing of what a set's thumbnail drew with into the theme of an old thumbnail
 * (`thumbnailWithSetValues`, step 8 of the project upgrade): its text, muted and surface colours
 * and its three fonts become the set's own theme's, nothing else of the theme changes, and the
 * thumbnails that are not a set's, or have no theme that reads as one, are left as they are.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_STYLES,
  BUILTIN_THEME_IDS,
  BUILTIN_THEMES,
  CLASSIC_THEME,
  THEME_ITEMS,
  classicThemeWithAccent,
  editedThemeItems,
  isThemeUnedited,
  newThumbnailDesign,
  readLayoutPresetJson,
  thumbnailWithSetValues,
  upgradeStoredProject,
} from '../src/index.ts';
import { themeItemValue } from '../src/theme/theme-items.ts';
import { classicThemeForThumbnail } from '../src/thumbnail/set-values.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';

const SETS = ['arc', 'block', 'hairline', 'arcade'] as const;
const SETS_OF_PRESETS = SETS;

const thumbnail = (set: string, theme: ComponentTheme, accent = 'accent') => ({
  styleId: `builtin:thumbnail.${set}`,
  options: { accent, modsSize: 72 },
  theme,
});

/** The ids of the items of `a` and `b` that differ. */
const differing = (a: ComponentTheme, b: ComponentTheme): string[] =>
  THEME_ITEMS.filter((item) => themeItemValue(a, item) !== themeItemValue(b, item)).map(
    (item) => item.id,
  );

describe('writing the values of a set into the theme of an old thumbnail', () => {
  const OLD: [string, ComponentTheme][] = [
    ['classic', CLASSIC_THEME],
    ['classic in another accent', classicThemeWithAccent('#ff5fa2')],
    ...BUILTIN_THEME_IDS.map((id): [string, ComponentTheme] => [id, BUILTIN_THEMES[id]]),
  ];

  for (const set of SETS) {
    for (const [name, old] of OLD) {
      it(`${set} in a ${name} theme: its three colours and three fonts, and nothing else`, () => {
        const next = thumbnailWithSetValues(thumbnail(set, old)).theme;
        const own = BUILTIN_THEMES[set];
        expect(next.colours.text).toBe(own.colours.text);
        expect(next.colours.muted).toBe(own.colours.muted);
        expect(next.colours.surface).toBe(own.colours.surface);
        expect(next.fonts).toEqual(own.fonts);
        // Every other item is the old theme's.
        const moved = differing(old, next);
        expect(moved.every((id) => differing(old, own).includes(id))).toBe(true);
        expect(
          differing(old, next).filter((id) => !/^(text|muted|surface|fonts\.)/.test(id)),
        ).toEqual([]);
        expect(next.accent).toBe(old.accent);
        expect(next.card).toEqual(old.card);
        expect(next.motion).toEqual(old.motion);
        expect(next.colours.border).toBe(old.colours.border);
        expect(next.colours.judgement).toEqual(old.colours.judgement);
      });
    }
  }

  it('shows the six items as edited for the classic theme under Arc, and none for Arc under Arc', () => {
    const classic = thumbnailWithSetValues(thumbnail('arc', CLASSIC_THEME)).theme;
    expect(classic.baseId).toBe('classic');
    expect(
      editedThemeItems(classic)
        .map((item) => item.id)
        .sort(),
    ).toEqual(['fonts.body', 'fonts.display', 'fonts.numbers', 'muted', 'surface', 'text']);
    expect(editedThemeItems(classic)).toHaveLength(6);
    const arc = thumbnailWithSetValues(thumbnail('arc', BUILTIN_THEMES.arc)).theme;
    expect(isThemeUnedited(arc)).toBe(true);
    expect(arc.baseId).toBe('arc');
  });

  it('takes the id of the built-in theme the result comes to be, so a later style change carries that set’s theme', () => {
    // Hairline's own theme written into the Arc theme is Hairline's theme but for the accent, etc.
    const next = thumbnailWithSetValues(thumbnail('hairline', BUILTIN_THEMES.hairline)).theme;
    expect(next.baseId).toBe('hairline');
    expect(isThemeUnedited(next)).toBe(true);
    // A theme that is the set's own in every item is that set's, whatever it began as.
    const pasted = { ...BUILTIN_THEMES.block, baseId: 'classic' };
    expect(thumbnailWithSetValues(thumbnail('block', pasted)).theme.baseId).toBe('block');
  });

  it('keeps an Accent that names a colour of the old theme as that colour, and leaves the others', () => {
    const old = classicThemeWithAccent('#ff5fa2');
    for (const role of ['text', 'muted', 'surface'] as const) {
      const next = thumbnailWithSetValues(thumbnail('arc', old, role));
      // The surface was drawn with its opacity (0.62 of the classic theme is 9e of 255).
      expect(next.options.accent).toBe(
        role === 'surface' ? `${old.colours.surface}9e` : old.colours[role],
      );
    }
    for (const accent of ['accent', '#12ab34']) {
      expect(thumbnailWithSetValues(thumbnail('arc', old, accent)).options.accent).toBe(accent);
    }
    // A role whose colour is the set's own already needs no custom colour.
    const same = thumbnailWithSetValues(thumbnail('arc', BUILTIN_THEMES.arc, 'text'));
    expect(same.options.accent).toBe('text');
  });

  it('gives fresh objects, and does not change the thumbnail given', () => {
    const given = thumbnail('block', CLASSIC_THEME, 'text');
    const before = JSON.stringify(given);
    const next = thumbnailWithSetValues(given);
    expect(JSON.stringify(given)).toBe(before);
    expect(next.theme).not.toBe(given.theme);
    expect(next.theme.colours).not.toBe(given.theme.colours);
    expect(next.theme.fonts).not.toBe(given.theme.fonts);
  });

  it('leaves a thumbnail that is not a set’s, and a theme that is not one, as the very value given', () => {
    const own = { ...thumbnail('arc', CLASSIC_THEME), styleId: 'example:thumbnail.mine' };
    expect(thumbnailWithSetValues(own)).toBe(own);
    const other = { ...thumbnail('arc', CLASSIC_THEME), styleId: 'builtin:thumbnail.classic' };
    expect(thumbnailWithSetValues(other)).toBe(other);
    const broken = { ...thumbnail('arc', CLASSIC_THEME), theme: { baseId: 'classic' } };
    expect(thumbnailWithSetValues(broken)).toBe(broken);
    for (const value of [null, 3, 'text', [], undefined]) {
      expect(thumbnailWithSetValues(value)).toBe(value);
    }
  });

  it('is the classic theme with a set’s values for a classic theme that follows the accent', () => {
    for (const set of SETS) {
      const made = classicThemeForThumbnail('#ff5fa2', `builtin:thumbnail.${set}`);
      expect(made).toEqual(
        thumbnailWithSetValues(thumbnail(set, classicThemeWithAccent('#ff5fa2'))).theme,
      );
    }
    expect(classicThemeForThumbnail('#ff5fa2', 'example:thumbnail.mine')).toEqual(
      classicThemeWithAccent('#ff5fa2'),
    );
  });

  it('starts a new thumbnail from the Arc theme with a Mods size of 72, which is the Arc layout preset’s thumbnail', () => {
    const made = newThumbnailDesign();
    expect(made.styleId).toBe('builtin:thumbnail.arc');
    expect(made.theme).toEqual(BUILTIN_THEMES.arc);
    expect(isThemeUnedited(made.theme)).toBe(true);
    expect(made.options.modsSize).toBe(72);
    expect(made.theme).not.toBe(BUILTIN_THEMES.arc);
  });

  it('leaves the thumbnail of a built-in layout preset in the theme of its set, as its other looks have', () => {
    for (const tokens of SETS_OF_PRESETS) {
      const preset = BUILTIN_LAYOUT_PRESETS.find((one) => one.id === `builtin:${tokens}`)!;
      expect(preset.parts.thumb!.theme, tokens).toEqual(BUILTIN_THEMES[tokens]);
      expect(preset.parts.thumb!.styleId).toBe(`builtin:thumbnail.${tokens}`);
      expect(thumbnailWithSetValues(preset.parts.thumb)).toEqual(preset.parts.thumb);
    }
  });
});

describe('a file the development build stored in format 2', () => {
  const read = (name: string) =>
    JSON.parse(
      readFileSync(fileURLToPath(new URL(`./fixtures/format-2/${name}`, import.meta.url)), 'utf-8'),
    );

  it('is not written again: its project’s thumbnail keeps the theme it was stored with', () => {
    const file = read('project.json').project;
    const before = JSON.stringify(file.thumbnail);
    const after = upgradeStoredProject(file, 2, {
      styles: BUILTIN_STYLES,
      accent: '#ff5fa2',
      auto: null,
    });
    expect(after).toBe(file);
    expect(JSON.stringify((after as typeof file).thumbnail)).toBe(before);
    expect(file.thumbnail.styleId).toBe('builtin:thumbnail.arc');
    expect(file.thumbnail.theme.baseId).toBe('classic');
  });

  it('is not written again: its layout preset’s thumbnail keeps the theme it was stored with', () => {
    const file = read('layout-preset.json');
    const result = readLayoutPresetJson(JSON.stringify(file));
    if (!('layoutPreset' in result)) throw new Error(result.error);
    expect(result.layoutPreset.parts.thumb!.theme).toEqual(file.parts.thumb.theme);
  });
});
