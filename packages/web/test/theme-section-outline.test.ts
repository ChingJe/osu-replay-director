/**
 * The Theme section's two outline rows: what they show where the theme says nothing (Auto), where a
 * step starts from, and when the colour row can be changed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_THEMES, THEME_ITEMS, withThemeItem } from '@ord/core';
import type { ComponentTheme, ThemeItemId } from '@ord/core';
import type { ThemeEdits } from '../src/ui/theme-edits.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

vi.mock('../src/ui/select.ts', () => ({
  Select: class {
    readonly element: unknown = document.createElement('div');
  },
}));

const { themeSection } = await import('../src/studio/panel/theme-section.ts');

const ARC: ComponentTheme = BUILTIN_THEMES.arc;
const ALL: ReadonlySet<ThemeItemId> = new Set(THEME_ITEMS.map((item) => item.id as ThemeItemId));
const wide = (width: number, theme = ARC): ComponentTheme =>
  withThemeItem(theme, 'textOutline', width);

function build(themes: ComponentTheme[], used: ReadonlySet<ThemeItemId> = ALL) {
  const calls: unknown[][] = [];
  const edits: ThemeEdits = {
    set: (item, value) => void calls.push(['set', item.id, value]),
    preview: () => undefined,
    finish: () => undefined,
    cancel: () => undefined,
    setBase: () => undefined,
    reset: (target) =>
      void calls.push(['reset', target === null || target === 'judgements' ? target : target.id]),
  };
  const root = themeSection({
    themes,
    used,
    owner: 'clips',
    folds: { isOpen: () => true, setOpen: () => undefined },
    edits,
  }) as unknown as FakeElement;
  const row = (id: ThemeItemId): FakeElement => root.querySelector(`[data-prop="theme:${id}"]`)!;
  const field = (id: ThemeItemId): FakeElement =>
    row(id).querySelector(`[data-field="theme-${id}"]`)!;
  return { calls, row, field };
}

beforeEach(() => installFakeDom());
afterEach(() => vi.unstubAllGlobals());

describe('the Text outline row', () => {
  it('shows an empty field that says Auto, and no edited label or reset', () => {
    const { row, field } = build([ARC]);
    expect(field('textOutline').getAttribute('value')).toBe('');
    expect(field('textOutline').getAttribute('placeholder')).toBe('Auto');
    expect(row('textOutline').className).not.toContain('studio-row--edited');
    expect(row('textOutline').querySelector('.studio-theme__back')).toBeNull();
  });

  it('steps from 8 percent with the arrow keys where it says Auto', () => {
    const { field, calls } = build([ARC]);
    field('textOutline').dispatch('keydown', { key: 'ArrowUp' });
    field('textOutline').dispatch('keydown', { key: 'ArrowDown' });
    expect(calls).toEqual([
      ['set', 'textOutline', 0.09],
      ['set', 'textOutline', 0.07],
    ]);
  });

  it('shows a width in percent, 0 included, with a reset', () => {
    const { row, field, calls } = build([wide(0)]);
    expect(field('textOutline').getAttribute('value')).toBe('0');
    expect(row('textOutline').className).toContain('studio-row--edited');
    row('textOutline').querySelector('.studio-theme__back')!.click();
    expect(calls).toEqual([['reset', 'textOutline']]);
    expect(
      build([wide(0.05)])
        .field('textOutline')
        .getAttribute('value'),
    ).toBe('5');
  });

  it('says Mixed where the clips differ, one of them having none', () => {
    const { field } = build([ARC, wide(0.05)]);
    expect(field('textOutline').getAttribute('value')).toBe('');
    expect(field('textOutline').getAttribute('placeholder')).toBe('Mixed');
  });
});

describe('the Outline colour row', () => {
  it('says Auto over a swatch of the surface, under the width row', () => {
    const { row, field } = build([wide(0.08)]);
    expect(row('textOutlineColour').className).toContain('studio-row--theme-under');
    expect(field('textOutlineColour').getAttribute('value')).toBe('');
    expect(field('textOutlineColour').getAttribute('placeholder')).toBe('Auto');
    const swatch = row('textOutlineColour').querySelector('.studio-swatch')!;
    expect(swatch.className).not.toContain('studio-swatch--mixed');
    expect(swatch.querySelector('input')!.getAttribute('value')).toBe(ARC.colours.surface);
  });

  it('is greyed until a width above 0 is set on one of the clips, with the reason', () => {
    for (const themes of [[ARC], [wide(0)]]) {
      const { row, field } = build(themes);
      expect(row('textOutlineColour').className).toContain('studio-row--theme-off');
      expect(row('textOutlineColour').getAttribute('data-tip')).toBe(
        'Set Text outline above first.',
      );
      expect(field('textOutlineColour').disabled).toBe(true);
    }
    const some = build([ARC, wide(0.05)]);
    expect(some.row('textOutlineColour').className).not.toContain('studio-row--theme-off');
    expect(some.field('textOutlineColour').disabled).toBe(false);
  });

  it('gives the style’s reason where the style cannot be outlined at all', () => {
    const { row } = build([wide(0.08)], new Set<ThemeItemId>(['text']));
    for (const id of ['textOutline', 'textOutlineColour'] as const) {
      expect(row(id).getAttribute('data-tip')).toBe('This clip’s style does not use it.');
    }
  });
});
