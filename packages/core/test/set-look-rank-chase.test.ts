/**
 * The Rank chase of every look but the plain one, whose chips are drawn another way: the look's
 * own board with two chips and two options more, the colours of a chip far and near, and where
 * there is none. What the looks share is checked on Arc's (`set-arc-rank-chase*.test.ts`), and how
 * close the chips stand to the texts in `set-look-rank-chase-rows.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import { SETS, setManifests } from '../src/style-packs/builtin/sets/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Colour } from '../src/style-packs/run/values.ts';
import type { StyleNode } from '../src/style-packs/types.ts';
import type { LookId } from '../src/theme/looks.ts';
import { chaseBoard, CHASES, draw, shownChips, upChip, downChip } from './rank-chase-fixtures.ts';
import type { ChaseLook, DrawnChip } from './rank-chase-fixtures.ts';
import { START } from './set-pack-draw.ts';
import { PACK_STATES, appliesTo, frameIn } from './set-pack-states.ts';

const OTHERS = CHASES.filter((look) => look.id !== 'arc');

/** What a chip stands on (null: the picture), its text's colour and its arrow's. */
type Colours = readonly [fill: string | null, ink: string, arrow: string];

/** The colours of the chips of each look in its own theme. */
const COLOURS: Readonly<
  Record<
    Exclude<LookId, 'arc'>,
    { far: { up: Colours; down: Colours }; near: { up: Colours; down: Colours } }
  >
> = {
  block: {
    far: { up: ['#2f2f34', 'text', '#000000'], down: ['#2f2f34', 'text', '#000000'] },
    near: { up: ['text', '#000000', '#000000'], down: ['text', '#000000', '#000000'] },
  },
  hairline: {
    far: { up: [null, 'text', 'text'], down: [null, 'text', 'text'] },
    near: { up: [null, 'accent', 'accent'], down: [null, 'accent', 'accent'] },
  },
  arcade: {
    far: { up: ['#333333', 'text', 'accent'], down: ['#333333', 'text', 'text'] },
    near: { up: ['text', '#000000', '#000000'], down: ['text', '#000000', '#000000'] },
  },
  riso: {
    far: { up: ['surface', 'text', 'accent'], down: ['surface', 'text', '#2a55e6'] },
    near: { up: ['text', 'surface', 'accent'], down: ['text', 'surface', 'surface'] },
  },
  visor: {
    far: { up: [null, 'accent', 'accent'], down: [null, 'muted', 'muted'] },
    near: { up: ['accent', 'surface', 'surface'], down: ['accent', 'surface', 'surface'] },
  },
  facet: {
    far: { up: ['#4a3d6a', 'text', '#d9cbff'], down: ['#4a3d6a', 'text', 'muted'] },
    near: { up: ['#d9cbff', '#15111f', '#15111f'], down: ['#d9cbff', '#15111f', '#15111f'] },
  },
};

const boardOf = (look: ChaseLook) =>
  setManifests(SETS.find((tokens) => tokens.id === look.id)!).find(
    (manifest) => manifest.type === 'leaderboard',
  )!;

/** The colour a look's theme gives a role, or the colour written. */
function colour(look: ChaseLook, name: string): Colour {
  const { accent, colours } = look.theme;
  const roles: Record<string, string> = { ...colours, accent } as never;
  return { ...colourOfHex(roles[name] ?? name)!, a: 1 };
}

const solid = (paint: unknown): unknown => (paint === null ? null : { ...(paint as Colour), a: 1 });

/** How bright a colour is, 0 to 1 (WCAG). */
function luminance({ r, g, b }: Colour): number {
  const linear = (value: number) =>
    value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4;
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a: Colour, b: Colour): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

/** `nodes` without the chips. */
function withoutChips(nodes: readonly FrameNode[]): FrameNode[] {
  return nodes.flatMap<FrameNode>((node) =>
    node.id === 'chips' || node.id === 'chips-below'
      ? []
      : node.type === 'group'
        ? [{ ...node, children: withoutChips(node.children) }]
        : [node],
  );
}

/** How many shapes `node` draws at most, as the limit of a style counts them. */
function shapesOf(node: StyleNode): number {
  if (node.type === 'repeat') return (node.max as number) * shapesOf(node.item as StyleNode);
  if (node.type !== 'group') return 1;
  return (node.children as StyleNode[]).reduce((sum, child) => sum + shapesOf(child), 0);
}

describe.each(OTHERS)('the $id rank chase', (look) => {
  const board = boardOf(look);
  const { manifest } = look;
  const FAR = chaseBoard('pp', [600, 520], 515.4, [503], { params: { near: 0.5 } });
  const NEAR = chaseBoard('pp', [600, 520], 515.4, [503], { params: { near: 10 } });

  it('is the look’s leaderboard with the chips added and the two options of Arc’s', () => {
    expect(manifest.name).toBe(`${board.name}: Rank chase`);
    expect(manifest.params!.slice(0, board.params!.length)).toEqual(board.params);
    expect(manifest.params!.slice(board.params!.length)).toEqual(
      CHASES[0]!.manifest.params!.slice(-2),
    );
    for (const at of PACK_STATES.filter((entry) => appliesTo(manifest, entry))) {
      expect(withoutChips(draw(at, undefined, look)), at.name).toEqual(
        frameIn(board, at, look.theme),
      );
    }
  });

  it('stays under the shapes a style may draw', () => {
    const shapes = manifest.root.reduce((sum, node) => sum + shapesOf(node), 0);
    expect(shapes).toBeLessThanOrEqual(STYLE_PACK_LIMITS.primitives);
  });

  it('writes the gap above and below, in pp and in score', () => {
    const pp = draw(FAR, undefined, look);
    const unit = { block: 'PP', hairline: ' pp' }[look.id as string] ?? 'pp';
    expect(upChip(pp, look)!.text).toBe(`4.6${unit}`);
    expect(downChip(pp, look)!.text).toBe(`12${unit}`);
    const score = chaseBoard('score', [7_000_000, 6_512_300], 6_500_000, [6_400_000]);
    const written = shownChips(draw(score, undefined, look), look).map((chip) => chip.text);
    expect(written).toEqual(['12,300', '100,000']);
  });

  it('writes a gap in score short from 9,999,500 on, with one decimal', () => {
    const you = 20_000_000;
    const at = chaseBoard('score', [you + 9_999_499], you, [you - 9_999_500]);
    expect(upChip(draw(at, undefined, look), look)!.text).toBe('9,999,499');
    expect(downChip(draw(at, undefined, look), look)!.text).toBe('10.0M');
  });

  it('has the look’s colours, far and near, and reads on them', () => {
    const wanted = COLOURS[look.id as Exclude<LookId, 'arc'>];
    for (const [name, at] of [
      ['far', FAR],
      ['near', NEAR],
    ] as const) {
      const nodes = draw(at, undefined, look);
      for (const [side, chip] of [
        ['up', upChip(nodes, look)!],
        ['down', downChip(nodes, look)!],
      ] as const) {
        const [fill, ink, arrow] = wanted[name][side];
        const seen: DrawnChip = chip;
        expect(solid(seen.fill), `${name} ${side}`).toEqual(
          fill === null ? null : colour(look, fill),
        );
        expect(solid(seen.ink), `${name} ${side} text`).toEqual(colour(look, ink));
        expect(solid(seen.arrowInk), `${name} ${side} arrow`).toEqual(colour(look, arrow));
        const under = seen.fill === null ? colourOfHex('#000000')! : (seen.fill as Colour);
        expect(contrast(seen.ink as Colour, under), `${name} ${side}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('has no chip without pp, above the first row, below the last, or on a fixed list', () => {
    const chips = (...board: Parameters<typeof chaseBoard>) =>
      shownChips(draw(chaseBoard(...board), undefined, look), look);
    expect(chips('pp', [600, 520], null, [503])).toEqual([]);
    expect(chips('pp', [], 515.4, [503, 480]).map((chip) => chip.up)).toEqual([false]);
    expect(chips('pp', [600, 520], 515.4, []).map((chip) => chip.up)).toEqual([true]);
    expect(chips('pp', [600, 520], 515.4, [503], { params: { listMode: 'top' } })).toEqual([]);
    expect(chips('pp', [600, 520], 515.4, [503], { params: { chips: false } })).toEqual([]);
    const outside = { places: [[START, 3, false]] as const };
    expect(chips('pp', [600, 590, 580], 515.4, [], outside)).toEqual([]);
  });
});

describe('the Block rank chase’s arrow cell', () => {
  const block = CHASES.find((look) => look.id === 'block')!;
  const fillsOf = (nodes: readonly FrameNode[]): unknown[] =>
    nodes.flatMap((node) =>
      node.opacity === 0
        ? []
        : node.type === 'group'
          ? fillsOf(node.children)
          : node.type === 'rect' && node.id?.startsWith('chip-arrow-block') === true
            ? [solid(node.fill)]
            : [],
    );

  it.each([
    ['above', [600], [], 'accent'],
    ['below', [], [503], '#8d8d92'],
  ] as const)('has its own colour %s the play', (_, above, below, fill) => {
    const at = chaseBoard('pp', above, 515.4, below);
    expect(fillsOf(draw(at, undefined, block))).toEqual([colour(block, fill)]);
  });
});

describe.each(CHASES)('the $id rank chase on a light theme', (look) => {
  const { theme } = look;
  const light: ChaseLook = {
    ...look,
    theme: { ...theme, colours: { ...theme.colours, text: '#14141a', surface: '#f4f2ea' } },
  };

  it.each([
    ['far', 0.5],
    ['near', 10],
  ])('reads on its plates, %s', (_, near) => {
    const at = chaseBoard('pp', [600, 520], 515.4, [503], { params: { near } });
    const chips = shownChips(draw(at, undefined, light), light);
    expect(chips).toHaveLength(2);
    for (const chip of chips) {
      if (chip.fill === null) continue;
      expect(
        contrast(chip.ink as Colour, chip.fill as Colour),
        chip.up ? 'up' : 'down',
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});
