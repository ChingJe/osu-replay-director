/**
 * What the Theme section of the Inspector is made of, built on a stand-in document: the heading
 * (an arrow that is a button with `aria-expanded`, the name of the theme it is based on, the accent's
 * swatch, the reset), the rows of the open section in their order and groups, a row the style does
 * not draw from, edited rows, and the way several clips that differ are shown.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_THEMES, THEME_ITEMS, withThemeItem } from '@ord/core';
import type { ComponentTheme, ThemeItemId } from '@ord/core';
import { NO_LETTER_FACTS } from '@ord/core/edit';
import { THEME_FOLD_KEY } from '../src/studio/style/style-fold.ts';
import type { ThemeEdits } from '../src/ui/theme-edits.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

/** The selects made, newest last: what each shows and what choosing an option does. */
const selects = vi.hoisted(
  () =>
    [] as {
      name: string;
      value: string | null;
      emptyLabel: string | undefined;
      options: { value: string; label: string }[];
      onChange(value: string): void;
    }[],
);
vi.mock('../src/ui/select.ts', () => ({
  Select: class {
    readonly element: unknown;
    constructor(config: {
      name: string;
      value: string | null;
      emptyLabel?: string;
      options: { value: string; label: string }[];
      onChange(value: string): void;
    }) {
      this.element = document.createElement('div');
      selects.push({
        name: config.name,
        value: config.value,
        emptyLabel: config.emptyLabel,
        options: config.options,
        onChange: config.onChange,
      });
    }
  },
}));

const { themeSection } = await import('../src/studio/panel/theme-section.ts');

const ARC: ComponentTheme = BUILTIN_THEMES.arc;
const BLOCK: ComponentTheme = BUILTIN_THEMES.block;
const ALL: ReadonlySet<ThemeItemId> = new Set(THEME_ITEMS.map((item) => item.id as ThemeItemId));

/** The folds as the user's settings keep them: open or not by key. */
function folds(open = false) {
  const state = new Map<string, boolean>([[THEME_FOLD_KEY, open]]);
  return {
    state,
    isOpen: (key: string, fallback: boolean) => state.get(key) ?? fallback,
    setOpen: (key: string, value: boolean) => void state.set(key, value),
  };
}

function edits(): ThemeEdits & { calls: unknown[][] } {
  const calls: unknown[][] = [];
  return {
    calls,
    set: (item, value) => void calls.push(['set', item.id, value]),
    preview: (item, value) => void calls.push(['preview', item.id, value]),
    finish: (item) => void calls.push(['finish', item.id]),
    cancel: () => void calls.push(['cancel']),
    setBase: (id) => void calls.push(['base', id]),
    reset: (target) => void calls.push(['reset', target]),
  };
}

function build(
  themes: ComponentTheme[],
  options: { open?: boolean; used?: ReadonlySet<ThemeItemId>; owner?: 'clips' | 'thumbnail' } = {},
) {
  const keep = folds(options.open);
  const handlers = edits();
  const root = themeSection({
    themes,
    used: options.used ?? ALL,
    owner: options.owner ?? 'clips',
    letters: themes.map(() => NO_LETTER_FACTS),
    folds: keep,
    edits: handlers,
  }) as unknown as FakeElement;
  return { root, keep, handlers };
}

/** The setting each control of the section is the row of, in order. */
const props = (root: FakeElement): string[] =>
  allOf(root, '[data-prop]').map((node) => node.getAttribute('data-prop')!);

beforeEach(() => {
  installFakeDom();
  selects.length = 0;
});
afterEach(() => vi.unstubAllGlobals());

describe('the heading of the Theme section', () => {
  it('is folded by default: an arrow button, the name of the theme, the accent swatch and the reset, and no row', () => {
    const { root } = build([ARC]);
    const fold = root.querySelector('[data-studio="fold-theme"]')!;
    expect(fold.tagName).toBe('BUTTON');
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(fold.getAttribute('aria-label')).toBe('Theme, based on Arc');
    expect(root.querySelector('[data-studio="theme-name"]')!.textContent).toBe('Arc');
    // Only the heading's swatch is a setting: no row.
    expect(props(root)).toEqual(['theme:accent']);
    // The heading's swatch is the row of the accent: it has its data-prop and a field named for it.
    const swatch = root.querySelector('[data-studio="theme-swatch"]')!;
    expect(swatch.getAttribute('data-prop')).toBe('theme:accent');
    expect(swatch.querySelector('input')!.getAttribute('aria-label')).toBe('Theme accent');
    expect(swatch.querySelector('input')!.getAttribute('type')).toBe('color');
    const reset = root.querySelector('[data-studio="theme-reset"]')!;
    expect(reset.getAttribute('aria-label')).toBe('Reset the theme');
    expect(reset.disabled).toBe(true);
  });

  it('is in the order the keyboard goes: the arrow, the swatch, the reset', () => {
    const { root } = build([withThemeItem(ARC, 'text', '#123456')]);
    const stops = allOf(root, 'button, input').map(
      (node) => node.getAttribute('data-studio') ?? node.getAttribute('type'),
    );
    expect(stops).toEqual(['fold-theme', 'color', 'theme-reset']);
    expect(root.querySelector('[data-studio="theme-reset"]')!.disabled).toBe(false);
  });

  it('is named for what it says, edited, mixed or other', () => {
    const name = (themes: ComponentTheme[]) =>
      build(themes).root.querySelector('[data-studio="fold-theme"]')!.getAttribute('aria-label');
    expect(name([withThemeItem(ARC, 'accent', '#ff00ff')])).toBe('Theme, based on Arc, edited');
    expect(name([ARC, BLOCK])).toBe('Theme, based on different themes');
    expect(name([{ ...ARC, baseId: 'mine' }])).toBe('Theme, based on another theme');
    const mixed = build([ARC, BLOCK]).root;
    expect(mixed.querySelector('[data-studio="theme-name"]')!.textContent).toBe('Mixed');
    expect(mixed.querySelector('[data-studio="theme-name"]')!.className).toContain('is-mixed');
    // The accents differ: the swatch is the empty, dashed one.
    expect(mixed.querySelector('[data-studio="theme-swatch"]')!.className).toContain(
      'studio-swatch--mixed',
    );
    const edited = build([withThemeItem(ARC, 'accent', '#ff00ff')]).root;
    expect(edited.querySelector('[data-studio="theme-name"]')!.className).toContain('is-edited');
  });

  it('turns the swatch off, with the reason, when the style draws no accent', () => {
    const { root } = build([ARC], { used: new Set<ThemeItemId>(['text']) });
    const swatch = root.querySelector('[data-studio="theme-swatch"]')!;
    expect(swatch.querySelector('input')!.disabled).toBe(true);
    expect(swatch.getAttribute('data-tip')).toBe(
      'Theme accent · This clip’s style does not use it.',
    );
  });

  it('opens and folds with the arrow, and keeps the choice with the folds', () => {
    const { root, keep } = build([ARC]);
    root.querySelector('[data-studio="fold-theme"]')!.click();
    expect(keep.state.get(THEME_FOLD_KEY)).toBe(true);
    const open = root.querySelector('[data-studio="fold-theme"]')!;
    expect(open.getAttribute('aria-expanded')).toBe('true');
    // Open, the name and the swatch are the rows `Based on` and `Theme accent`.
    expect(root.querySelector('[data-studio="theme-name"]')).toBeNull();
    expect(root.querySelector('[data-studio="theme-swatch"]')).toBeNull();
    open.click();
    expect(keep.state.get(THEME_FOLD_KEY)).toBe(false);
    expect(props(root)).toEqual(['theme:accent']);
  });
});

describe('the rows of the open Theme section', () => {
  it('are Based on, then every item in three groups that do not fold', () => {
    const { root } = build([ARC], { open: true });
    expect(props(root)).toEqual([
      'theme:base',
      'theme:accent',
      'theme:text',
      'theme:muted',
      'theme:surface',
      'theme:surfaceAlpha',
      'theme:border',
      'theme:borderAlpha',
      'theme:judgement.great',
      'theme:judgement.ok',
      'theme:judgement.meh',
      'theme:judgement.miss',
      'theme:fonts.display',
      'theme:fonts.body',
      'theme:fonts.numbers',
      'theme:textOutline',
      'theme:textOutlineColour',
      'theme:textShadow',
      'theme:letterSpacing',
      'theme:uppercaseLabels',
      'theme:plate',
      'theme:card.plate',
      'theme:card.radius',
    ]);
    expect(allOf(root, '.studio-sec--group').map((node) => node.textContent)).toEqual([
      'Colours',
      'Type',
      'Plates',
    ]);
    expect(allOf(root, '.studio-sec--group').some((node) => node.tagName === 'BUTTON')).toBe(false);
    // The four judgement colours are four controls, each its own item.
    const judgements = allOf(root, '[data-prop]').filter((node) =>
      node.getAttribute('data-prop')!.startsWith('theme:judgement.'),
    );
    expect(judgements.map((node) => node.getAttribute('data-prop'))).toEqual([
      'theme:judgement.great',
      'theme:judgement.ok',
      'theme:judgement.meh',
      'theme:judgement.miss',
    ]);
    expect(
      judgements.map((node) => node.querySelector('input')!.getAttribute('aria-label')),
    ).toEqual(['Great (300) colour', 'Ok (100) colour', 'Meh (50) colour', 'Miss colour']);
  });

  it('offer the ten built-in themes in Based on, and take the one chosen but not the one it is based on', () => {
    const { root, handlers } = build([ARC], { open: true });
    const select = selects.find((entry) => entry.name === 'theme-base')!;
    expect(select.options.map((option) => option.label)).toEqual([
      'Classic',
      'Showcase',
      'Arc',
      'Block',
      'Hairline',
      'Arcade',
      'Riso',
      'Riso cream',
      'Visor',
      'Facet',
    ]);
    expect(select.value).toBe('arc');
    select.onChange('arc');
    expect(handlers.calls).toEqual([]);
    select.onChange('block');
    expect(handlers.calls).toEqual([['base', 'block']]);
    expect(root.querySelector('[data-prop="theme:base"]')).not.toBeNull();
  });

  it('say Mixed in Based on for clips on different themes and Other for a theme that is not built in', () => {
    build([ARC, BLOCK], { open: true });
    expect(selects.find((entry) => entry.name === 'theme-base')).toMatchObject({
      value: null,
      emptyLabel: 'Mixed',
    });
    selects.length = 0;
    build([{ ...ARC, baseId: 'mine' }], { open: true });
    expect(selects.find((entry) => entry.name === 'theme-base')).toMatchObject({
      value: null,
      emptyLabel: 'Other',
    });
  });

  it('grey a row the style does not draw from: dimmed, controls off, the reason as its tip, value kept', () => {
    const used = new Set<ThemeItemId>(['text', 'judgement.miss']);
    const { root } = build([ARC], { open: true, used });
    const radius = root.querySelector('[data-prop="theme:card.radius"]')!;
    expect(radius.className).toContain('studio-row--theme-off');
    expect(radius.getAttribute('data-tip')).toBe('This clip’s style does not use it.');
    expect(allOf(radius, 'input').every((input) => input.disabled)).toBe(true);
    expect(allOf(radius, 'input')[0]!.getAttribute('value')).toBe(String(ARC.card.radius));
    const text = root.querySelector('[data-prop="theme:text"]')!;
    expect(text.className).not.toContain('studio-row--theme-off');
    expect(allOf(text, 'input').some((input) => input.disabled)).toBe(false);
    // Each judgement colour is greyed on its own.
    expect(root.querySelector('[data-prop="theme:judgement.miss"] input')!.disabled).toBe(false);
    expect(root.querySelector('[data-prop="theme:judgement.great"] input')!.disabled).toBe(true);
    expect(
      root.querySelector('[data-prop="theme:judgement.great"]')!.getAttribute('data-tip'),
    ).toContain('This clip’s style does not use it.');
    // The reason names several clips, and the thumbnail.
    const many = build([ARC, ARC], { open: true, used }).root;
    expect(many.querySelector('[data-prop="theme:card.radius"]')!.getAttribute('data-tip')).toBe(
      'No selected clip’s style uses it.',
    );
    const thumb = build([ARC], { open: true, used, owner: 'thumbnail' }).root;
    expect(thumb.querySelector('[data-prop="theme:card.radius"]')!.getAttribute('data-tip')).toBe(
      'This thumbnail’s style does not use it.',
    );
  });

  it('mark an edited row and give it a reset that goes back to the built-in value', () => {
    const { root, handlers } = build([withThemeItem(ARC, 'text', '#123456')], { open: true });
    const row = root.querySelector('[data-prop="theme:text"]')!;
    expect(row.className).toContain('studio-row--edited');
    const back = row.querySelector('.studio-theme__back')!;
    expect(back.getAttribute('data-tip')).toBe('Back to Arc’s');
    back.click();
    expect(handlers.calls).toEqual([['reset', 'text']]);
    // A row that is not edited has none.
    expect(root.querySelector('[data-prop="theme:muted"] .studio-theme__back')).toBeNull();
    // The reset of the whole theme is on.
    expect(root.querySelector('[data-studio="theme-reset"]')!.disabled).toBe(false);
    root.querySelector('[data-studio="theme-reset"]')!.click();
    expect(handlers.calls.at(-1)).toEqual(['reset', null]);
  });

  it('put the judgement colours back together from one reset on the row', () => {
    const { root, handlers } = build([withThemeItem(ARC, 'judgement.miss', '#010101')], {
      open: true,
    });
    const row = allOf(root, '.studio-row--theme').find((node) =>
      node.textContent.startsWith('Judgements'),
    )!;
    expect(row.className).toContain('studio-row--edited');
    row.querySelector('.studio-theme__back')!.click();
    expect(handlers.calls).toEqual([['reset', 'judgements']]);
  });

  it('show a value that differs between clips as an empty, dashed swatch and an empty field that says Mixed', () => {
    const { root } = build([ARC, withThemeItem(ARC, 'text', '#123456')], { open: true });
    const text = root.querySelector('[data-prop="theme:text"]')!;
    expect(text.querySelector('.studio-swatch')!.className).toContain('studio-swatch--mixed');
    const field = text.querySelector('[data-field="theme-text"]')!;
    expect(field.getAttribute('value')).toBe('');
    expect(field.getAttribute('placeholder')).toBe('Mixed');
    // A row where they agree shows the value.
    const muted = root.querySelector('[data-prop="theme:muted"] [data-field="theme-muted"]')!;
    expect(muted.getAttribute('value')).toBe(ARC.colours.muted);
    // Fonts, plates: no option is selected, and the button says Mixed.
    selects.length = 0;
    build([ARC, withThemeItem(ARC, 'fonts.numbers', 'inter')], { open: true });
    expect(selects.find((entry) => entry.name === 'theme-fonts.numbers')).toMatchObject({
      value: null,
      emptyLabel: 'Mixed',
    });
  });

  it('show a percentage as 0–100 and write a font as its id', () => {
    const { root, handlers } = build([ARC], { open: true });
    const field = root.querySelector('[data-prop="theme:surfaceAlpha"] input')!;
    expect(field.getAttribute('value')).toBe(String(Math.round(ARC.colours.surfaceAlpha * 100)));
    selects.find((entry) => entry.name === 'theme-fonts.display')!.onChange('newreader');
    expect(handlers.calls).toContainEqual(['set', 'fonts.display', 'newreader']);
  });
});
