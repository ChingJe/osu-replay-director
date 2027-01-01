/** What every comparison draws of two scores. */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { packIdOf, TWO_PLAY_LOOKS } from '../../../test-support/two-play-looks.ts';
import type { TwoPlayLook } from '../../../test-support/two-play-looks.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { themeValues } from './builtin-pack-fixtures.ts';
import { placed } from './card-fixtures.ts';
import { paramsOf } from './set-pack-states.ts';
import { framesOf } from './style-pack-run-fixtures.ts';

function frameOfScores(look: TwoPlayLook, left: number, right: number): readonly FrameNode[] {
  const theme = BUILTIN_THEMES[themeIdOfLook(look.look)];
  const id = packIdOf('comparison', look.look, look.shape);
  const pack = BUILTIN_PACKS.find(({ manifest }) => manifest.id === id)!.manifest;
  const params = paramsOf(pack, theme, { name: 'score', values: {}, params: { compare: 'score' } });
  return framesOf(pack, [
    {
      values: { 'left.score': left, 'right.score': right },
      theme: themeValues(theme),
      params,
      measurer: fontMeasurer(theme.fonts),
    },
  ])[0]!;
}

interface Written {
  readonly node: TextFrame;
  /** The scale of the groups it is in and its own, across and down. */
  readonly across: number;
  readonly down: number;
}

function written(nodes: readonly FrameNode[], across = 1, down = 1): Written[] {
  return nodes.flatMap((node): Written[] => {
    if (node.opacity === 0) return [];
    const here = { across: across * node.scaleX, down: down * node.scaleY };
    if (node.type === 'group') return written(node.children, here.across, here.down);
    return node.type === 'text' ? [{ node, ...here }] : [];
  });
}

const textOf = (all: readonly Written[], ...ids: string[]): string | null =>
  all.find(({ node }) => ids.includes(node.id!))?.node.text ?? null;

function drawn(look: TwoPlayLook, left: number, right: number) {
  const nodes = frameOfScores(look, left, right);
  const all = written(nodes);
  const accent = BUILTIN_THEMES[themeIdOfLook(look.look)].accent;
  return {
    all,
    figures: [textOf(all, 'left-pp'), textOf(all, 'right-pp')],
    gap: textOf(all, 'gap', 'left-gap', 'right-gap'),
    sides: [
      look.read(placed(nodes), 'left', accent),
      look.read(placed(nodes), 'right', accent),
    ] as const,
  };
}

/** Facet gives a score a wider stone than two pp. */
function sizesOfScores({ look, shape, sizes }: TwoPlayLook, lead: number) {
  if (look !== 'facet') return sizes(lead);
  return shape === 'horizontal'
    ? [377 + 90 * Math.min(1, 8 * lead) + 18 * lead, 377]
    : [440 + 220 * lead, 440];
}

const CASES = TWO_PLAY_LOOKS.map(
  (look) => [packIdOf('comparison', look.look, look.shape), look] as const,
);

describe.each(CASES)('%s, of scores', (_id, look) => {
  const [even] = sizesOfScores(look, 0);

  it('writes the two and their difference without a unit', () => {
    const { all, figures, gap } = drawn(look, 985_463, 349_083);
    expect(figures).toEqual(['985,463', '349,083']);
    expect(gap).toBe('+636,380');
    expect(all.map(({ node }) => node.text).filter((text) => /pp/u.test(text))).toEqual([]);
  });

  it('is level below a difference of 1,000', () => {
    const level = drawn(look, 500_000, 500_999);
    expect(level.gap).toBeNull();
    expect(level.sides.map(({ size, lit }) => [size, lit])).toEqual([
      [even, false],
      [even, false],
    ]);
    const ahead = drawn(look, 500_000, 501_000);
    expect(ahead.gap).toBe('+1,000');
    const [more] = sizesOfScores(look, 1000 / 100_200);
    expect(ahead.sides[1].size).toBeCloseTo(more!, 6);
  });

  it('is a whole lead apart at a fifth of the higher score, 100,000 at least', () => {
    for (const [left, right, lead] of [
      [1_000_000, 900_000, 0.5],
      [400_000, 350_000, 0.5],
      [500_000, 100_000, 1],
      [50_000, 0, 0.5],
    ] as const) {
      const [ahead, behind] = drawn(look, left, right).sides;
      const [more, less] = sizesOfScores(look, lead);
      expect(ahead.size, `${left} to ${right}`).toBeCloseTo(more!, 6);
      expect(behind.size, `${left} to ${right}`).toBeCloseTo(less!, 6);
    }
  });

  it.each([
    [636_380, 0],
    [0, 1_234_567],
    [998_214, 1_000_000],
    [1_000_000, 999_000],
    [1_234_567, 500_000],
  ])('squeezes no number of %i and %i', (left, right) => {
    const numbers = drawn(look, left, right).all.filter(({ node }) => /\d,\d/u.test(node.text));
    expect(numbers.length).toBeGreaterThanOrEqual(2);
    for (const { node, across, down } of numbers) {
      expect(node.shrink === 1 || node.shrinkBoth === true, node.id!).toBe(true);
      expect(across, node.id!).toBeCloseTo(down, 9);
    }
  });
});

describe('the ring of Arcade', () => {
  const ring = TWO_PLAY_LOOKS.find((one) => one.look === 'arcade' && one.shape === 'horizontal')!;
  /** To the inner ends of its notches. */
  const radius = 104 * 0.76;
  const gapOf = (difference: number): TextFrame =>
    drawn(ring, difference, 0).all.find((one) => one.node.id === 'gap')!.node;

  it.each([636_380, 888_888, 999_999])('leaves 5 px free on each side of %i', (difference) => {
    const node = gapOf(difference);
    // The words are centred a little above the middle, where the disc is narrower: at the top of
    // the digits, 0.36 of the size above their middle.
    const size = node.size * node.shrink;
    const top = 8.3 + 0.36 * size;
    expect(node.textWidth / 2 + 5).toBeLessThanOrEqual(Math.sqrt(radius ** 2 - top ** 2));
    expect(size).toBeGreaterThanOrEqual(28);
  });

  it('holds a difference over a million at 28 px or more', () => {
    const node = gapOf(1_234_567);
    expect(node.textWidth).toBeLessThanOrEqual(2 * radius);
    expect(node.size * node.shrink).toBeGreaterThanOrEqual(28);
  });
});
