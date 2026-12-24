/**
 * The Theme section's shadow rows: the strength they show where the theme sets none, the rows the
 * arrow unfolds, when those are greyed, and what each reset puts back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_THEMES, THEME_ITEMS, withThemeItem } from '@ord/core';
import type { ComponentTheme, ThemeItemId } from '@ord/core';
import type { LetterFacts } from '@ord/core/edit';
import { THEME_FOLD_KEY } from '../src/studio/style/style-fold.ts';
import type { ThemeEdits } from '../src/ui/theme-edits.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';

vi.mock('../src/ui/select.ts', () => ({
  Select: class {
    readonly element: unknown = document.createElement('div');
  },
}));

const { themeSection } = await import('../src/studio/panel/theme-section.ts');

const ARC: ComponentTheme = BUILTIN_THEMES.arc;
const ALL: ReadonlySet<ThemeItemId> = new Set(THEME_ITEMS.map((item) => item.id as ThemeItemId));
const PARTS = ['shadowDistance', 'shadowBlur', 'shadowAngle', 'shadowColour'] as const;

/** A style whose own shadow has the strength `shadow`. */
const facts = (shadow = 0): LetterFacts => ({
  groups: new Set(),
  own: { all: null, groups: {} },
  drawn: {},
  shadow,
});

const set = (theme: ComponentTheme, ...items: [ThemeItemId, unknown][]): ComponentTheme =>
  items.reduce((now, [item, value]) => withThemeItem(now, item, value as number), theme);
const shaded = (strength: number, theme = ARC) => set(theme, ['textShadow', strength]);

interface Options {
  readonly open?: boolean;
  readonly shadows?: readonly number[];
}

function build(themes: ComponentTheme[], options: Options = {}) {
  const calls: unknown[][] = [];
  const edits: ThemeEdits = {
    set: (item, value) => void calls.push(['set', item.id, value]),
    preview: () => undefined,
    finish: () => undefined,
    cancel: () => undefined,
    setBase: () => undefined,
    reset: (target) => void calls.push(['reset', target]),
  };
  const folded = new Map<string, boolean>([
    [THEME_FOLD_KEY, true],
    ['textShadow', options.open === true],
  ]);
  const root = themeSection({
    themes,
    used: ALL,
    owner: 'clips',
    letters: themes.map((_, at) => facts(options.shadows?.[at] ?? 0)),
    folds: {
      isOpen: (key, fallback) => folded.get(key) ?? fallback,
      setOpen: (key, value) => void folded.set(key, value),
    },
    edits,
  }) as unknown as FakeElement;
  const at = (id: ThemeItemId): FakeElement => root.querySelector(`[data-prop="theme:${id}"]`)!;
  const field = (id: ThemeItemId): FakeElement =>
    at(id).querySelector(`[data-field="theme-${id}"]`)!;
  const value = (id: ThemeItemId): string | null => field(id).getAttribute('value');
  const arrow = (): FakeElement => root.querySelector('[data-studio="fold-textShadow"]')!;
  const back = (id: ThemeItemId) => at(id).querySelector('.studio-theme__back');
  const tip = (id: ThemeItemId) => at(id).getAttribute('data-tip');
  return { root, calls, folded, at, field, value, arrow, back, tip };
}

beforeEach(() => installFakeDom());
afterEach(() => vi.unstubAllGlobals());

describe('the Text shadow row', () => {
  it('shows the style’s own strength, with no edited label or reset', () => {
    for (const [own, shown] of [
      [0, '0'],
      [0.7, '70'],
    ] as const) {
      const { value, at, back, field } = build([ARC], { shadows: [own] });
      expect(value('textShadow')).toBe(shown);
      expect(field('textShadow').getAttribute('aria-label')).toBe('Text shadow');
      expect(at('textShadow').className).not.toContain('studio-row--edited');
      expect(back('textShadow')).toBeNull();
    }
    expect(build([ARC]).tip('textShadow')).toBe(
      'The shadow the letters cast; until you set it, each style’s own',
    );
  });

  it('shows a strength that was set, with a reset of all five', () => {
    const { value, at, back, calls } = build([shaded(0)], { shadows: [0.7] });
    expect(value('textShadow')).toBe('0');
    expect(at('textShadow').className).toContain('studio-row--edited');
    expect(back('textShadow')!.dataset.tip).toBe('Back to Arc’s');
    back('textShadow')!.click();
    expect(calls).toEqual([['reset', 'textShadow']]);
  });

  it('is edited by an old strength that is not the built-in one', () => {
    const old = { ...ARC, text: { ...ARC.text, shadow: 0.5 } };
    const { at, back } = build([old]);
    expect(at('textShadow').className).toContain('studio-row--edited');
    expect(back('textShadow')).not.toBeNull();
  });

  it('takes nothing away when emptied while no strength is set', () => {
    // The old strength, or a part of the shadow alone, marks the row but is nothing it stores.
    for (const theme of [
      { ...ARC, text: { ...ARC.text, shadow: 0.5 } },
      set(ARC, ['shadowDistance', 0.2]),
    ]) {
      const { root, field, calls } = build([theme]);
      FakeElement.body.append(root);
      const input = field('textShadow') as unknown as FakeElement & { value: string };
      input.value = '';
      input.dispatch('change');
      expect(calls).toEqual([]);
    }
  });

  it('says Mixed where the clips differ', () => {
    const { value, field, tip } = build([ARC, shaded(0.5)]);
    expect(value('textShadow')).toBe('');
    expect(field('textShadow').getAttribute('placeholder')).toBe('Mixed');
    expect(tip('textShadow')).toContain('The selected clips differ');
  });

  it('unfolds the four rows behind it, and keeps that apart from the outline’s', () => {
    const { root, arrow, folded, at } = build([ARC]);
    for (const id of PARTS) expect(at(id), id).toBeNull();
    expect(arrow().getAttribute('aria-expanded')).toBe('false');
    FakeElement.body.append(root);
    const before = arrow();
    before.focus();
    before.click();
    expect(arrow()).not.toBe(before);
    expect(document.activeElement).toBe(arrow());
    expect(folded.get('textShadow')).toBe(true);
    expect(folded.get('textOutline')).toBeUndefined();
    for (const id of PARTS) expect(at(id), id).not.toBeNull();
    expect(root.querySelector('[data-focus-key="theme:outline-muted"]')).toBeNull();
  });

  it('has the rows in the order they are read', () => {
    const { root } = build([ARC], { open: true });
    const props = root
      .querySelectorAll('[data-prop]')
      .map((row) => row.dataset.prop!.replace('theme:', ''))
      .filter((id) => /^(textOutline|textShadow|shadow|letterSpacing)/.test(id));
    expect(props).toEqual([
      'textOutline',
      'textOutlineColour',
      'textShadow',
      ...PARTS,
      'letterSpacing',
    ]);
  });
});

describe('the rows behind Text shadow', () => {
  it('show 8 %, 15 %, 45 degrees and black until they are set', () => {
    const { value, at, back } = build([shaded(0.5)], { open: true });
    expect(PARTS.map(value)).toEqual(['8', '15', '45', '#000000']);
    for (const id of PARTS) {
      expect(at(id).className, id).toContain('studio-row--theme-under');
      expect(back(id), id).toBeNull();
    }
  });

  it('are greyed until a strength above 0 is set, whatever the style casts itself', () => {
    for (const theme of [ARC, shaded(0)]) {
      const { at, tip, field } = build([theme], { open: true, shadows: [0.7] });
      for (const id of PARTS) {
        expect(at(id).className, id).toContain('studio-row--theme-off');
        expect(tip(id), id).toBe('Set Text shadow above first.');
        expect(field(id).disabled, id).toBe(true);
      }
    }
    for (const themes of [[shaded(0.01)], [ARC, shaded(0.5)]]) {
      const { at, field } = build(themes, { open: true });
      for (const id of PARTS) {
        expect(at(id).className, id).not.toContain('studio-row--theme-off');
        expect(field(id).disabled, id).toBe(false);
      }
    }
  });

  it('are edited and put back one by one, the arrow and the tip saying so while folded', () => {
    const theme = set(shaded(0.5), ['shadowDistance', 0.1], ['shadowAngle', 200]);
    const open = build([theme], { open: true });
    expect(open.value('shadowDistance')).toBe('10');
    expect(open.value('shadowAngle')).toBe('200');
    expect(open.at('shadowDistance').className).toContain('studio-row--edited');
    open.back('shadowDistance')!.click();
    expect(open.calls).toEqual([['reset', 'shadowDistance']]);
    const folded = build([theme]);
    expect(folded.arrow().className).toContain('is-inside');
    expect(folded.tip('textShadow')).toBe('Shadow distance 10 %, Shadow angle 200°');
    expect(folded.back('textShadow')!.dataset.tip).toBe(
      'Back to Arc’s, with the rows behind the arrow',
    );
    expect(build([shaded(0.5)]).arrow().className).not.toContain('is-inside');
    // A part kept without a strength is still there to put back.
    const part = build([set(ARC, ['shadowBlur', 0.3])]);
    expect(part.back('textShadow')).not.toBeNull();
    expect(part.at('textShadow').className).not.toContain('studio-row--edited');
  });
});
