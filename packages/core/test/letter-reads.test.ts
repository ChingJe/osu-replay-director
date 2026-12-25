// What the outline rows know of a style: the groups its letters fall into and the edge it draws
// itself, read from the pack.
import { describe, expect, it } from 'vitest';
import { letterFactsOfClip } from '../src/edit/index.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { letterFactsOf } from '../src/style-packs/letter-reads.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { withThemeItem } from '../src/theme/theme-items.ts';
import { element, fail } from './edit-fixtures.ts';
import { packWith } from './style-pack-run-fixtures.ts';

const ARC = BUILTIN_THEMES.arc;

/** The facts of a third party's pack of the nodes `root`. */
function facts(root: unknown[], params: unknown[] = [], theme = ARC) {
  const manifest = packWith({ formatVersion: 5, root, params });
  const style = packStyleDefinition(manifest, [], 'f'.repeat(64));
  const found = letterFactsOf(style, {}, theme);
  return { ...found, groups: [...found.groups].sort() };
}

const text = (more: Record<string, unknown> = {}) => ({ type: 'text', text: 'x', ...more });

describe('the groups of the letters of a pack', () => {
  it('are by the colour each text writes, inherits or is drawn in without one', () => {
    expect(facts([text()]).groups).toEqual(['text']);
    expect(facts([{ type: 'group', colour: 'theme.accent', children: [text()] }]).groups).toEqual([
      'accent',
    ]);
    expect(
      facts([
        text({ colour: 'alpha(theme.muted, 0.5)' }),
        text({ colour: 'mix(theme.text, theme.muted, 0.5)' }),
        text({ colour: '#ff0000' }),
      ]).groups,
    ).toEqual(['muted', 'others']);
    expect(
      facts([text({ colour: 'linear-gradient(90deg, theme.accent, theme.text)' })]).groups,
    ).toEqual(['others']);
  });

  it('are those an option can come to, and only those', () => {
    const root = [text({ colour: 'var(--lit) ? var(--ink) : theme.muted' })];
    const params = (lit: boolean, ink: string) => [
      { key: 'lit', kind: 'boolean', label: 'Lit', default: lit },
      { key: 'ink', kind: 'colour', label: 'Ink', default: ink },
    ];
    expect(facts(root, params(true, 'accent')).groups).toEqual(['accent']);
    expect(facts(root, params(false, 'accent')).groups).toEqual(['muted']);
    expect(facts(root, params(true, '#4aa3df')).groups).toEqual(['others']);
  });

  it('counts every branch that depends on the play', () => {
    const root = [text({ colour: 'score > 0 ? theme.accent : theme.text' })];
    expect(facts(root).groups).toEqual(['accent', 'text']);
    const tinted = [text({ colour: '#ffffff', tint: 'score > 0 ? #ffffff : theme.accent' })];
    expect(facts(tinted).groups).toEqual(['accent', 'others']);
  });

  it('counts the colour around a text whose own may be none', () => {
    const child = text({ colour: 'score > 0 ? theme.accent : null' });
    const root = [{ type: 'group', colour: 'theme.muted', children: [child] }];
    expect(facts(root).groups).toEqual(['accent', 'muted']);
  });

  it('leaves out a text on a chip or a plate of its own, and one that is never shown', () => {
    const root = [
      text({ onChip: true, colour: 'theme.accent' }),
      text({ plate: { fill: '#101010' }, colour: 'theme.muted' }),
      text({ visible: 'false', colour: '#ff0000' }),
      text(),
    ];
    expect(facts(root).groups).toEqual(['text']);
  });
});

describe('the edge a pack draws itself', () => {
  it('is the share of the largest outlined letters, a whole percent and never under 1', () => {
    const outline = (width: number | string) => ({ width, colour: '#000000' });
    const share = (...of: Parameters<typeof facts>) => facts(...of).own.all?.share ?? 0;
    expect(share([text({ size: 25, outline: outline(1) })])).toBe(0.04);
    expect(
      share([text({ size: 9, outline: outline(1) }), text({ size: 19, outline: outline(1) })]),
    ).toBe(0.05);
    expect(share([text({ size: 400, outline: outline(1) })])).toBe(0.01);
    expect(share([text({ size: 20, outline: outline(10) })])).toBe(0.12);
    expect(share([text({ size: 20 })])).toBe(0);
    const unseen = text({ size: 100, outline: { width: 1, colour: '#00000000' } });
    expect(share([unseen, text({ size: 25, outline: outline(1) })])).toBe(0.04);
    const played = outline('combo * 0 + 2');
    expect(share([text({ size: 25, outline: played })])).toBe(0.08);
    const off = [{ key: 'edge', kind: 'boolean', label: 'Edge', default: false }];
    expect(share([text({ size: 50, outline: outline('var(--edge) ? 3 : 0') })], off)).toBe(0);
  });
});

describe('the made-up play a pack is drawn in', () => {
  const edged = (more: Record<string, unknown>) =>
    text({ size: 25, outline: { width: 1, colour: '#000000' }, ...more });

  it('has its start, where alone some text may show', () => {
    expect(facts([edged({ visible: 'time < 5000' })]).own.all?.share).toBe(0.04);
  });

  it('is drawn anew for other option values of the same style', () => {
    const manifest = packWith({
      formatVersion: 5,
      root: [edged({ size: 'var(--big) ? 50 : 25' })],
      params: [{ key: 'big', kind: 'boolean', label: 'Big', default: false }],
    });
    const style = packStyleDefinition(manifest, [], 'f'.repeat(64));
    const share = (big: boolean) => letterFactsOf(style, { big }, ARC).own.all?.share;
    expect([share(false), share(true), share(false)]).toEqual([0.04, 0.02, 0.04]);
  });

  it('gives the edges under lines their colour for the options set, after the start too', () => {
    const line = { type: 'rect', width: 40, height: 4, outlineEdge: { auto: true } };
    const fill = 'var(--warm) ? #aa0000 : #0000aa';
    const manifest = packWith({
      formatVersion: 5,
      root: [{ ...line, fill, visible: 'time > 0' }],
      params: [{ key: 'warm', kind: 'boolean', label: 'Warm', default: false }],
    });
    const style = packStyleDefinition(manifest, [], 'f'.repeat(64));
    const ink = (warm: boolean) => letterFactsOf(style, { warm }, ARC).lineColour;
    expect([ink(false), ink(true)]).toEqual(['#0000aa', '#aa0000']);
  });
});

describe('the built-in styles', () => {
  const own = (id: string): number =>
    letterFactsOf(BUILTIN_STYLES.get(id)!, {}, ARC).own.all?.share ?? 0;

  it('have an edge of their own where they are drawn with one', () => {
    expect(own('builtin:score.arc')).toBe(0);
    expect(own('builtin:results.hairline')).toBe(0);
    expect(own('builtin:score.visor')).toBe(0.05);
    expect(own('builtin:combo.visor')).toBe(0.04);
  });

  it('give a results card all four groups, and the stamp of Freeze two', () => {
    const card = letterFactsOf(BUILTIN_STYLES.get('builtin:results.arc')!, {}, ARC);
    expect([...card.groups].sort()).toEqual(['accent', 'muted', 'others', 'text']);
    const freeze = fail('f', 0);
    expect([...letterFactsOfClip(freeze, BUILTIN_STYLES).groups]).toEqual(['text', 'others']);
    expect(letterFactsOfClip({ ...freeze, style: 'classic' }, BUILTIN_STYLES).groups.size).toBe(0);
    const skip = element('k', 'skip', 0, 1000);
    expect(letterFactsOfClip(skip, BUILTIN_STYLES).groups.size).toBe(0);
    const set = withThemeItem(ARC, 'textOutline.muted', 0.02);
    expect(letterFactsOf(BUILTIN_STYLES.get('builtin:results.arc')!, {}, set).groups.size).toBe(4);
  });
});
