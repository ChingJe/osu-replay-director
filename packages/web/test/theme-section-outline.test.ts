/**
 * The Theme section's outline rows: the number and colour they show where the theme says nothing,
 * the groups of letters they unfold into, what each reset puts back, and which rows are greyed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_THEMES, OUTLINE_GROUPS, THEME_ITEMS, withThemeItem } from '@ord/core';
import type { ComponentTheme, OutlineGroup, ThemeItemId } from '@ord/core';
import type { OutlineFacts } from '@ord/core/edit';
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
const SURFACE = ARC.colours.surface;
const ALL: ReadonlySet<ThemeItemId> = new Set(THEME_ITEMS.map((item) => item.id as ThemeItemId));

type Edges = OutlineFacts['own'];
const NONE: Edges = { all: null, groups: {} };

/** Every group of `groups` with an edge `share` high of the colour `colour`. */
const edges = (
  share: number,
  colour = '#000000',
  groups: readonly OutlineGroup[] = OUTLINE_GROUPS,
): Edges => ({
  all: { share, colour },
  groups: Object.fromEntries(groups.map((group) => [group, { share, colour }])),
});

/** A style with letters of every group, an edge of its own `own` high, drawn as `drawn` says. */
const facts = (own = 0, drawn: Edges = NONE): OutlineFacts => ({
  groups: new Set(OUTLINE_GROUPS),
  own: own === 0 ? NONE : edges(own),
  drawn: drawn.groups,
});

const set = (theme: ComponentTheme, ...items: [ThemeItemId, unknown][]): ComponentTheme =>
  items.reduce((now, [item, value]) => withThemeItem(now, item, value), theme);
const wide = (width: number, theme = ARC): ComponentTheme => set(theme, ['textOutline', width]);

interface Options {
  readonly open?: boolean;
  readonly used?: ReadonlySet<ThemeItemId>;
  readonly outlines?: readonly OutlineFacts[];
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
    ['textOutline', options.open === true],
  ]);
  const root = themeSection({
    themes,
    used: options.used ?? ALL,
    owner: 'clips',
    outlines: options.outlines ?? themes.map(() => facts()),
    folds: {
      isOpen: (key, fallback) => folded.get(key) ?? fallback,
      setOpen: (key, value) => void folded.set(key, value),
    },
    edits,
  }) as unknown as FakeElement;
  const at = (id: ThemeItemId): FakeElement => root.querySelector(`[data-prop="theme:${id}"]`)!;
  /** The row of a group: what holds its two settings. */
  const group = (name: OutlineGroup): FakeElement =>
    root.querySelector(`[data-focus-key="theme:outline-${name}"]`)!;
  const number = (id: ThemeItemId): FakeElement =>
    at(id).querySelector(`[data-field="theme-${id}"]`)!;
  const value = (id: ThemeItemId): string | null => number(id).getAttribute('value');
  const hex = (id: ThemeItemId): string | null => number(id).getAttribute('value');
  const swatch = (id: ThemeItemId): FakeElement =>
    at(id).querySelector('input[type="color"]') ?? at(id).querySelector('input')!;
  const back = (row: FakeElement) => row.querySelector('.studio-theme__back');
  return { root, calls, folded, at, group, number, value, hex, swatch, back };
}

beforeEach(() => installFakeDom());
afterEach(() => vi.unstubAllGlobals());

describe('the Text outline row', () => {
  it('shows the width that is drawn: 0, or the style’s own, with no edited label or reset', () => {
    const plain = build([ARC]);
    expect(plain.value('textOutline')).toBe('0');
    expect(plain.number('textOutline').getAttribute('aria-label')).toBe('Text outline');
    expect(plain.at('textOutline').className).not.toContain('studio-row--edited');
    expect(plain.back(plain.at('textOutline'))).toBeNull();
    const own = build([ARC], { outlines: [facts(0.04)] });
    expect(own.value('textOutline')).toBe('4');
    expect(own.at('textOutline').getAttribute('data-tip')).toBe(
      'The edge around the letters, as a share of their height',
    );
  });

  it('shows a width that was set, with a reset that names what comes back', () => {
    const { at, value, back, calls } = build([wide(0)], { outlines: [facts(0.04)] });
    expect(value('textOutline')).toBe('0');
    expect(at('textOutline').className).toContain('studio-row--edited');
    const reset = back(at('textOutline'))!;
    expect(reset.dataset.tip).toBe('Back to 4 %, with every colour of letters');
    reset.click();
    expect(calls).toEqual([['reset', 'textOutline']]);
  });

  it('says Mixed where what the clips draw differs, and not where it is the same', () => {
    const differ = build([ARC, wide(0.05)]);
    expect(differ.value('textOutline')).toBe('');
    expect(differ.number('textOutline').getAttribute('placeholder')).toBe('Mixed');
    const same = build([ARC, wide(0.05)], { outlines: [facts(0.05), facts()] });
    expect(same.value('textOutline')).toBe('5');
    expect(same.at('textOutline').className).toContain('studio-row--edited');
  });

  it('says on its arrow and in its tip which groups were changed, while they are folded', () => {
    const theme = set(ARC, ['textOutline.accent', 0.02]);
    const { root, at, back, group, calls } = build([theme]);
    const arrow = root.querySelector('[data-studio="fold-textOutline"]')!;
    expect(arrow.getAttribute('aria-expanded')).toBe('false');
    expect(arrow.className).toContain('is-inside');
    expect(group('accent')).toBeNull();
    expect(at('textOutline').getAttribute('data-tip')).toBe('Accent 2 %');
    // The name of the row says only what the row itself has changed; its reset takes the group too.
    expect(at('textOutline').className).not.toContain('studio-row--edited');
    back(at('textOutline'))!.click();
    expect(calls).toEqual([['reset', 'textOutline']]);
    expect(
      build([ARC]).root.querySelector('[data-studio="fold-textOutline"]')!.className,
    ).not.toContain('is-inside');
  });

  it('keeps the focus on the arrow when the rows are drawn again', () => {
    const { root } = build([ARC]);
    FakeElement.body.append(root);
    const arrow = (): FakeElement => root.querySelector('[data-studio="fold-textOutline"]')!;
    const before = arrow();
    before.focus();
    before.click();
    expect(arrow()).not.toBe(before);
    expect(document.activeElement).toBe(arrow());
  });

  it('keeps whether the groups are unfolded', () => {
    const { root, folded } = build([ARC]);
    root.querySelector('[data-studio="fold-textOutline"]')!.click();
    expect(folded.get('textOutline')).toBe(true);
    expect(
      root.querySelector('[data-studio="fold-textOutline"]')!.getAttribute('aria-expanded'),
    ).toBe('true');
    expect(root.querySelector('[data-focus-key="theme:outline-muted"]')).not.toBeNull();
  });
});

describe('the Outline colour row', () => {
  it('shows the colour of the style’s own edge until a width is set, then the surface', () => {
    const outlines = [facts(0.04, edges(0.08, '#ffffff'))];
    expect(build([ARC], { outlines }).hex('textOutlineColour')).toBe('#000000');
    expect(build([wide(0.08)], { outlines }).hex('textOutlineColour')).toBe(SURFACE);
    const group = build([wide(0.08)], { open: true, outlines }).swatch('textOutlineColour.accent');
    expect(group.getAttribute('value')).toBe('#ffffff');
  });

  it('shows the surface where nothing is drawn and no colour is chosen', () => {
    const { at, hex } = build([wide(0.08)]);
    expect(hex('textOutlineColour')).toBe(SURFACE);
    expect(at('textOutlineColour').className).not.toContain('studio-row--edited');
    expect(at('textOutlineColour').className).not.toContain('studio-row--theme-off');
  });

  it('is greyed until some letters are drawn with a width above 0, with the reason', () => {
    for (const theme of [ARC, wide(0)]) {
      const { at, number } = build([theme]);
      expect(at('textOutlineColour').className).toContain('studio-row--theme-off');
      expect(at('textOutlineColour').getAttribute('data-tip')).toBe(
        'Set Text outline above first.',
      );
      expect(number('textOutlineColour').disabled).toBe(true);
    }
    for (const options of [{ outlines: [facts(0.04)] }, {}]) {
      const theme = 'outlines' in options ? ARC : set(wide(0), ['textOutline.muted', 0.02]);
      const some = build([theme], options);
      expect(some.number('textOutlineColour').disabled).toBe(false);
    }
  });

  it('names the letters that take black or white for a colour nobody chose', () => {
    const dark = set(wide(0.08), ['accent', '#101418']);
    const white = (group: OutlineGroup) => [facts(0, edges(0.08, '#ffffff', [group]))];
    expect(
      build([dark], { outlines: white('accent') })
        .at('textOutlineColour')
        .getAttribute('data-tip'),
    ).toBe('Accent letters take white');
    expect(
      build([wide(0.08)], { outlines: white('others') })
        .at('textOutlineColour')
        .getAttribute('data-tip'),
    ).toBe('some other letters take white');
    const chosen = set(dark, ['textOutlineColour', '#336699']);
    expect(
      build([chosen], { outlines: white('accent') })
        .at('textOutlineColour')
        .getAttribute('data-tip'),
    ).toBeNull();
  });

  it('lets Theme surface be changed where an edge takes its colour from it', () => {
    const used = new Set<ThemeItemId>(['text', 'textOutline', 'textOutlineColour']);
    const off = (theme: ComponentTheme) =>
      build([theme], { used }).at('surface').className.includes('studio-row--theme-off');
    expect(off(ARC)).toBe(true);
    expect(off(wide(0.08))).toBe(false);
    expect(off(set(ARC, ['textOutline.text', 0.02]))).toBe(false);
    expect(off(set(wide(0.08), ['textOutlineColour', '#336699']))).toBe(true);
  });

  it('gives the style’s reason where the style cannot be outlined at all', () => {
    const { at } = build([wide(0.08)], { used: new Set<ThemeItemId>(['text']) });
    for (const id of ['textOutline', 'textOutlineColour'] as const) {
      expect(at(id).getAttribute('data-tip')).toBe('This clip’s style does not use it.');
    }
  });
});

describe('the rows of the groups', () => {
  it('show what each group is drawn with, under both rows, and are named for a screen reader', () => {
    const theme = set(
      wide(0.08),
      ['textOutline.accent', 0.02],
      ['textOutlineColour.muted', '#112233'],
    );
    const { root, value, number, swatch } = build([theme], { open: true });
    const order = [...root.querySelectorAll('[data-prop]')]
      .map((node) => node.getAttribute('data-prop')!.slice('theme:'.length))
      .filter((id) => id.startsWith('textOutline') || id === 'letterSpacing');
    expect(order).toEqual([
      'textOutline',
      'textOutlineColour',
      ...OUTLINE_GROUPS.flatMap((g) => [`textOutline.${g}`, `textOutlineColour.${g}`]),
      'letterSpacing',
    ]);
    expect(OUTLINE_GROUPS.map((g) => value(`textOutline.${g}`))).toEqual(['8', '2', '8', '8']);
    expect(number('textOutline.accent').getAttribute('aria-label')).toBe('Outline of Accent');
    expect(swatch('textOutlineColour.muted')).toBeDefined();
  });

  it('turns the reset of one group into that group’s two values', () => {
    const theme = set(wide(0.08), ['textOutline.accent', 0.02]);
    const { group, back, calls } = build([theme], { open: true });
    expect(group('accent').className).toContain('studio-row--edited');
    expect(group('text').className).not.toContain('studio-row--edited');
    expect(back(group('text'))).toBeNull();
    const reset = back(group('accent'))!;
    expect(reset.dataset.tip).toBe('Back to 8 % and the colour above');
    reset.click();
    expect(calls).toEqual([['reset', 'outlineGroup.accent']]);
  });

  it('greys a group the style has no letters in, and the swatch of one without an edge', () => {
    const used = new Set<ThemeItemId>([
      'textOutline',
      'textOutline.text',
      'textOutlineColour.text',
    ]);
    const { group, number } = build([ARC], { open: true, used });
    expect(group('accent').className).toContain('studio-row--theme-off');
    expect(group('accent').getAttribute('data-tip')).toBe('This clip’s style does not use it.');
    expect(number('textOutline.accent').disabled).toBe(true);
    expect(group('text').getAttribute('data-tip')).toBe('Letters in Theme text');
    expect(number('textOutline.text').disabled).toBe(false);
    expect(group('text').querySelector('.studio-swatch')!.className).toContain(
      'studio-swatch--off',
    );
  });
});

describe('the outline of a theme that started from no built-in one', () => {
  const theme = {
    ...set(wide(0.08), ['textOutlineColour', '#336699'], ['textOutline.accent', 0.02]),
    baseId: 'hand-made',
  };

  it('offers no reset on either row or on a group', () => {
    const { at, group, back } = build([theme], { open: true });
    for (const row of [at('textOutline'), at('textOutlineColour'), group('accent')]) {
      expect(back(row)).toBeNull();
    }
  });
});

describe('emptying a field of the outline', () => {
  const edited = set(wide(0.08), ['textOutlineColour', '#336699']);
  const emptied = (theme: ComponentTheme): unknown[][] => {
    const { root, at, calls } = build([theme]);
    // A field that is off the page commits nothing.
    FakeElement.body.append(root);
    for (const id of ['textOutline', 'textOutlineColour'] as const) {
      const type = id === 'textOutline' ? 'number' : 'text';
      const field = at(id).querySelector(`input[type="${type}"]`)!;
      (field as unknown as { value: string }).value = '';
      field.dispatch('change');
    }
    return calls;
  };

  it('takes back what was set', () => {
    expect(emptied(edited)).toEqual([
      ['set', 'textOutline', 'auto'],
      ['set', 'textOutlineColour', 'auto'],
    ]);
  });

  it('does nothing in a theme that started from no built-in one', () => {
    expect(emptied({ ...edited, baseId: 'hand-made' })).toEqual([]);
  });
});

describe('the outline of clips that differ', () => {
  const MIXED = 'The selected clips differ: setting a value sets it for all of them';
  const differ = [
    set(ARC, ['textOutline.accent', 0.02], ['textOutline', 0.05]),
    set(ARC, ['textOutline', 0.08], ['textOutlineColour', '#336699']),
  ];

  it('is said by both rows, with the groups that were changed', () => {
    const { at } = build(differ);
    expect(at('textOutline').getAttribute('data-tip')).toBe(`${MIXED}. Accent Mixed`);
    expect(at('textOutlineColour').getAttribute('data-tip')).toBe(MIXED);
  });

  it('is said by the rows of the groups', () => {
    const { group } = build(differ, { open: true });
    expect(group('text').getAttribute('data-tip')).toBe(MIXED);
    const same = build([ARC, ARC], { open: true });
    expect(same.group('text').getAttribute('data-tip')).toBe('Letters in Theme text');
  });
});
