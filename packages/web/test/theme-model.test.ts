/**
 * What the Inspector's Theme section shows for the themes it is made from, without any DOM: the value
 * each row shares (null where the themes differ), which rows are edited, which are greyed out and
 * why, and what the heading says (the name of the theme it is based on, its tips, the accent).
 */
import { describe, expect, it } from 'vitest';
import {
  baseModel,
  backTip,
  baseNameOf,
  headModel,
  sharedValue,
  themeRows,
  unusedTip,
} from '../src/studio/panel/theme-model.ts';
import { BUILTIN_THEMES, THEME_ITEMS, themeItemOf, withThemeItem } from '@ord/core';
import type { ComponentTheme, ThemeItemId } from '@ord/core';
import { NO_OUTLINE_FACTS } from '@ord/core/edit';

const ARC: ComponentTheme = BUILTIN_THEMES.arc;
const BLOCK: ComponentTheme = BUILTIN_THEMES.block;
/** `value` as a theme (a copy: the tests change fields). */
const theme = (value: ComponentTheme): ComponentTheme => structuredClone(value);

const ALL: ReadonlySet<ThemeItemId> = new Set(THEME_ITEMS.map((item) => item.id as ThemeItemId));
const view = (themes: Parameters<typeof themeRows>[0]['themes'], used = ALL) => ({
  themes,
  used,
  owner: 'clips' as const,
  outlines: themes.map(() => NO_OUTLINE_FACTS),
});

describe('the rows of the Theme section', () => {
  it('have one row for every item of the list, each with the value of the theme', () => {
    const rows = themeRows(view([ARC]));
    expect([...rows.keys()]).toEqual(THEME_ITEMS.map((item) => item.id));
    expect(rows.get('text')!.value).toBe(ARC.colours.text);
    expect(rows.get('card.radius')!.value).toBe(ARC.card.radius);
    expect(rows.get('uppercaseLabels')!.value).toBe(ARC.text.uppercaseLabels);
    expect([...rows.values()].some((row) => row.edited)).toBe(false);
  });

  it('read null where the themes of several clips differ, and the value where they agree', () => {
    const edited = withThemeItem(ARC, 'text', '#123456');
    const rows = themeRows(view([ARC, edited]));
    expect(rows.get('text')!.value).toBeNull();
    expect(rows.get('accent')!.value).toBe(ARC.accent);
    expect(sharedValue([ARC, BLOCK], themeItemOf('muted')!)).toBeNull();
  });

  it('are edited where a theme differs from the built-in theme it started from, in any of the clips', () => {
    const edited = withThemeItem(ARC, 'card.radius', 33);
    const rows = themeRows(view([ARC, edited]));
    expect([...rows.values()].filter((row) => row.edited).map((row) => row.item.id)).toEqual([
      'card.radius',
    ]);
    // A theme that is not based on a built-in theme has nothing to differ from.
    const other = theme({ ...ARC, baseId: 'mine' });
    expect([...themeRows(view([other])).values()].some((row) => row.edited)).toBe(false);
  });

  it('are greyed out where no clip’s style draws from them, and kept in the model', () => {
    const rows = themeRows(view([ARC], new Set<ThemeItemId>(['text', 'judgement.miss'])));
    expect([...rows.values()].filter((row) => row.used).map((row) => row.item.id)).toEqual([
      'text',
      'judgement.miss',
    ]);
    expect(rows.get('card.radius')!.value).toBe(ARC.card.radius);
  });
});

describe('the reasons a row is greyed out', () => {
  it('name one clip, several clips and the thumbnail', () => {
    expect(unusedTip({ themes: [ARC], owner: 'clips' })).toBe('This clip’s style does not use it.');
    expect(unusedTip({ themes: [ARC, BLOCK], owner: 'clips' })).toBe(
      'No selected clip’s style uses it.',
    );
    expect(unusedTip({ themes: [ARC], owner: 'thumbnail' })).toBe(
      'This thumbnail’s style does not use it.',
    );
  });
});

describe('the heading of the section', () => {
  it('names the built-in theme the theme is based on', () => {
    expect(baseModel([ARC])).toEqual({ kind: 'builtin', id: 'arc', label: 'Arc' });
    expect(baseModel([theme({ ...ARC, baseId: 'director' })])).toMatchObject({ label: 'Showcase' });
    const model = headModel(view([ARC]));
    expect(model.ariaLabel).toBe('Theme, based on Arc');
    expect(model.nameTip).toBe('Based on Arc');
    expect(model.edited).toBe(false);
    expect(model.resetDisabled).toBe(true);
    expect(model.resetTip).toBe('Same as Arc');
  });

  it('says edited when any item differs, and turns the reset on', () => {
    const model = headModel(view([withThemeItem(ARC, 'accent', '#ff00ff')]));
    expect(model.edited).toBe(true);
    expect(model.ariaLabel).toBe('Theme, based on Arc, edited');
    expect(model.nameTip).toBe('Based on Arc, edited');
    expect(model.resetDisabled).toBe(false);
    expect(model.resetTip).toBe('Reset the theme to Arc');
    expect(model.accent).toBe('#ff00ff');
  });

  it('says Mixed for clips based on different themes, and Other for a theme that is not built in', () => {
    const mixed = headModel(view([ARC, BLOCK]));
    expect(mixed.base).toEqual({ kind: 'mixed', label: 'Mixed' });
    expect(mixed.ariaLabel).toBe('Theme, based on different themes');
    expect(mixed.nameTip).toBe('The selected clips are based on different themes');
    expect(mixed.accent).toBeNull();
    expect(mixed.accentTip).toBe(`Theme accent · Mixed`);
    expect(mixed.resetTip).toBe('Same as the theme it is based on');
    const other = headModel(view([theme({ ...ARC, baseId: 'mine' })]));
    expect(other.base).toEqual({ kind: 'other', label: 'Other' });
    expect(other.ariaLabel).toBe('Theme, based on another theme');
    // Nothing to put back: the reset is off and the theme does not count as edited.
    expect(other.resetDisabled).toBe(true);
    expect(other.edited).toBe(false);
    expect(baseNameOf([theme({ ...ARC, baseId: 'mine' })])).toBe('the theme it is based on');
    // A row's reset reads naturally for one base and for several.
    expect(backTip([theme(ARC)])).toBe('Back to Arc’s');
    expect(backTip([theme(ARC), theme({ ...ARC, baseId: 'block' })])).toBe(
      'Back to each clip’s built-in value',
    );
    expect(backTip([theme({ ...ARC, baseId: 'mine' })])).toBe('Back to each clip’s built-in value');
  });

  it('turns the swatch off, with the reason, when no style draws from the accent', () => {
    const none = headModel(view([ARC], new Set<ThemeItemId>(['text'])));
    expect(none.accentUsed).toBe(false);
    expect(none.accentTip).toBe(`Theme accent · This clip’s style does not use it.`);
    const used = headModel(view([ARC]));
    expect(used.accentTip).toBe(`Theme accent · ${ARC.accent}`);
  });

  it('counts a part of the theme no row shows as an edit of the whole', () => {
    const motion = theme({ ...ARC, motion: { ...ARC.motion, enterMs: ARC.motion.enterMs + 1 } });
    expect(headModel(view([motion])).edited).toBe(true);
    expect([...themeRows(view([motion])).values()].some((row) => row.edited)).toBe(false);
  });
});
