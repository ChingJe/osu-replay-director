/**
 * The parts the cards are drawn with, each in a pack of its own (so that every part is
 * validated and drawn, also the ones a card of today does not use yet), and what each draws for
 * the sample play.
 */
import { describe, expect, it } from 'vitest';
import { cardPack } from '../src/style-packs/builtin/cards/card-pack.ts';
import {
  attributeBar,
  avatar,
  banner,
  facts,
  gradeFrame,
  judgementCells,
  label,
  modChips,
  panel,
  placed,
  playCountChart,
  strainChart,
  topPlayRow,
} from '../src/style-packs/builtin/cards/parts/index.ts';
import type { PartContext } from '../src/style-packs/builtin/cards/parts/index.ts';
import { strut } from '../src/style-packs/builtin/cards/parts/common.ts';
import { areaSeries, revealed } from '../src/style-packs/builtin/cards/parts/curve.ts';
import { modColour } from '../src/style-packs/builtin/cards/parts/mods.ts';
import { GEM_FACETS_PARAM } from '../src/style-packs/builtin/gem-draw.ts';
import { ACCENT_PARAM } from '../src/style-packs/builtin/shared.ts';
import { ARC_CARD_TOKENS } from '../src/style-packs/builtin/cards/looks/arc.ts';
import { CARD_LOOKS } from '../src/style-packs/builtin/cards/tokens.ts';
import type { CardTokens } from '../src/style-packs/builtin/cards/token-types.ts';
import type { StyleNode } from '../src/style-packs/types.ts';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { ONLINE, byId, cardFrame, placed as placedNodes } from './card-fixtures.ts';
import { outline } from './set-pack-outline.ts';

/** A pack for the results that draws `nodes` and nothing else. */
function partsPack(
  nodes: (context: PartContext) => StyleNode[],
  tokens: CardTokens = ARC_CARD_TOKENS,
) {
  return cardPack({
    tokens,
    type: 'results',
    kind: 'results',
    description: 'A part on its own.',
    params: [ACCENT_PARAM, GEM_FACETS_PARAM],
    natural: 4000,
    centred: false,
    nodes,
  });
}

const PARTS: Record<string, (context: PartContext) => StyleNode[]> = {
  banner: (context) => [
    banner(context, {
      id: 'banner',
      x: 100,
      y: 100,
      width: 800,
      height: 200,
      image: 'beatmap.background',
      wipe: { delay: 0, duration: 500 },
    }),
  ],
  panel: (context) => [
    panel(context, {
      id: 'panel',
      x: 100,
      y: 300,
      width: 800,
      padding: { top: 10, bottom: 10 },
      gap: 10,
      rows: [
        {
          node: placed('row-a', { x: 0, y: 0, width: 800, height: 50 }, []),
          height: 50,
          visible: null,
        },
        {
          node: placed('row-b', { x: 0, y: 0, width: 800, height: 70 }, []),
          height: 70,
          visible: 'scene.online',
        },
      ],
      unfold: { delay: 0, duration: 500 },
    }),
  ],
  avatar: (context) => avatar(context, 'avatar', 160, { kind: 'none' }),
  label: (context) => [
    label(context, {
      id: 'tag',
      value: 'player.country.text',
      size: 24,
      weight: 800,
      fill: 'theme.surfaceSolid',
      ink: 'theme.text',
    }),
  ],
  mods: (context) => modChips(context, { id: 'mods', size: 40, width: 600, align: 'start' }),
  facts: (context) => [
    facts(context, {
      id: 'facts',
      width: 900,
      size: 30,
      enter: { delay: 0, duration: 300, step: 90 },
      facts: [
        {
          id: 'one',
          visible: 'player.accuracy.text != null',
          pieces: [{ text: '{player.accuracy.text}', size: 30, weight: 900, colour: 'theme.text' }],
        },
        {
          id: 'two',
          visible: 'player.level.text != null',
          pieces: [
            { text: '{player.level.text}', size: 30, weight: 900, colour: 'theme.text' },
            { text: 'level', size: 22, weight: 700, colour: 'theme.muted' },
          ],
        },
      ],
    }),
  ],
  bars: (context) =>
    attributeBar(context, {
      id: 'bar',
      width: 590,
      name: 'AR',
      value: 'beatmap.ar',
      text: 'beatmap.ar.text',
      detail: 'beatmap.arMs.text',
      base: 'beatmap.base.ar',
      full: 11,
      colour: '#7ee07a',
      fill: { delay: 0, duration: 600 },
    }),
  'play-count': (context) =>
    playCountChart(context, {
      id: 'plays',
      width: 1208,
      height: 196,
      reveal: { delay: 0, duration: 1200 },
      peak: { delay: 1200, duration: 300 },
    }),
  strain: (context) =>
    strainChart(context, {
      id: 'strain',
      width: 600,
      height: 132,
      reveal: { delay: 0, duration: 1000 },
    }),
  'strain-stacked': (context) =>
    strainChart(context, {
      id: 'strain',
      width: 600,
      height: 132,
      reveal: { delay: 0, duration: 1000 },
      stacked: true,
    }),
  series: (context) => [
    revealed(
      context,
      { id: 'reveal', x: 0, y: 0, width: 600, height: 132 },
      { delay: 0, duration: 800 },
      [
        strut('space', 600, 132),
        areaSeries(context, {
          id: 'curve',
          list: 'beatmap.strainCurve',
          value: 'item.value',
          width: 600,
          height: 132,
          colour: 'var(--accent)',
          fill: null,
        }),
      ],
    ),
  ],
  'mod-colours': () => [
    {
      type: 'repeat',
      id: 'mods',
      each: 'play.modBadges',
      max: 8,
      item: {
        type: 'rect',
        id: 'swatch',
        width: 10,
        height: 10,
        fill: modColour('item.acronym'),
      },
    },
  ],
  judgements: (context) => [
    judgementCells(context, {
      id: 'counts',
      width: 400,
      height: 84,
      gap: 8,
      enter: { delay: 0, duration: 320, step: 80 },
    }),
  ],
  grade: (context) =>
    gradeFrame(context, {
      id: 'grade',
      cx: 1150,
      cy: 600,
      radius: 286,
      circle: { delay: 0, duration: 560 },
      letter: { delay: 500, duration: 420 },
    }),
  'top-play': (context) => [
    {
      type: 'repeat',
      id: 'rows',
      each: 'online.topPlays',
      max: 8,
      layout: { direction: 'column', gap: 0 },
      x: 0,
      y: 0,
      width: 368,
      height: 8 * 58,
      item: topPlayRow(context, { id: 'row', width: 368, height: 58 }),
    },
  ],
};

describe('the parts of the cards', () => {
  // Every part in every look: a look is added by its tokens, and each part draws it.
  for (const tokens of CARD_LOOKS) {
    for (const [name, nodes] of Object.entries(PARTS)) {
      const manifest = partsPack(nodes, tokens);

      it(`${name} is a sound pack in ${tokens.id}`, () => {
        const result = validateStylePack(manifest, ['style.json'], { allowBuiltin: true });
        expect(result.ok ? [] : result.errors).toEqual([]);
      });

      it(`${name} draws something for the sample play in ${tokens.id}`, () => {
        const frame = cardFrame(manifest, ONLINE, {}, 4000, tokens.theme);
        expect(outline(frame).split('\n').length).toBeGreaterThan(1);
      });
    }
  }

  // A column that half covers a pixel lets what is under it show through, and two series that
  // half cover the same pixel mix: the colour of the one under turns the one over it olive. The
  // widths are those of the stacked charts on the results and beatmap cards, and 600; the play has
  // flashlight, so that all four parts are drawn.
  const strains = ONLINE.beatmap.strains!;
  const WITH_FLASHLIGHT = {
    ...ONLINE,
    beatmap: {
      ...ONLINE.beatmap,
      strains: {
        ...strains,
        skills: {
          ...strains.skills,
          flashlight: strains.skills.reading!.map((value) => value / 2),
        },
      },
    },
  };
  for (const tokens of CARD_LOOKS.filter((look) => look.curve.kind === 'columns')) {
    for (const width of [320, 600, 680, 1260]) {
      it(`stacks the columns of the skills on whole units, each part above the one under it, ${width} wide in ${tokens.id}`, () => {
        const frame = cardFrame(
          partsPack(
            (context) =>
              strainChart(context, {
                id: 'strain',
                width,
                height: 132,
                reveal: { delay: 0, duration: 1000 },
                stacked: true,
              }),
            tokens,
          ),
          WITH_FLASHLIGHT,
          {},
          4000,
          tokens.theme,
        );
        // A pointed column is a rectangle under a triangle (`-tip`): the part is both together,
        // and a triangle is as wide and as high as its outline reaches.
        const placed = placedNodes(frame).filter(({ node }) =>
          /^strain-layer\d-(bar|tip)$/.test(node.id ?? ''),
        );
        const sized = ({ node, x, y }: (typeof placed)[number]) => {
          if (node.type !== 'polygon') return { node, x, y };
          const reach = (axis: 0 | 1) =>
            Math.max(...node.points.filter((_, at) => at % 2 === axis));
          return { node: { ...node, width: reach(0), height: reach(1) }, x, y };
        };
        const bars = placed.filter(({ node }) => node.id!.endsWith('-bar')).map(sized);
        const tips = placed.filter(({ node }) => node.id!.endsWith('-tip')).map(sized);
        const columns = new Map<number, { top: number; bottom: number }[]>();
        const widths = new Set<number>();
        for (const { node, x, y } of bars) {
          for (const edge of [x, y, node.width, node.height])
            expect(Number.isInteger(edge)).toBe(true);
          widths.add(node.width);
        }
        for (const { node, x, y } of tips) {
          for (const edge of [x, y, node.width, node.height])
            expect(Number.isInteger(edge)).toBe(true);
          expect(widths.has(node.width)).toBe(true);
        }
        // The parts of a column: each layer's rectangle with its triangle, which stands above it.
        const layerOf = (id: string) => /^strain-layer(\d)/.exec(id)![1]!;
        for (const { node, x, y } of bars) {
          const tip = tips.find(
            (found) => found.x === x && layerOf(found.node.id!) === layerOf(node.id!),
          );
          const top = tip === undefined ? y : tip.y;
          const bottom = Math.max(y + node.height, tip === undefined ? 0 : tip.y + tip.node.height);
          if (bottom === top) continue;
          columns.set(x, [...(columns.get(x) ?? []), { top, bottom }]);
        }
        const lefts = [...new Set(bars.map(({ x }) => x))].sort((a, b) => a - b);
        // Every column is as wide, at least two units, and no wider than the room it has: a
        // chart too narrow for all the columns of the look gets fewer.
        expect(widths.size).toBe(1);
        const [columnWidth] = widths;
        const gap = tokens.curve.shadow > 0 ? 3 : 2;
        // Only the narrow skills chart of the results card of the look of squares (Block, Riso and Facet,
        // whose columns are the same) has fewer columns than its look: 80, four units apart. The
        // sample play has more sections than any look has columns.
        const count =
          (tokens.id === 'block' || tokens.id === 'riso' || tokens.id === 'facet') && width === 320
            ? 80
            : tokens.curve.bins;
        expect(lefts.length).toBe(count);
        const room = width / count;
        expect(columnWidth).toBeGreaterThanOrEqual(2);
        expect(columnWidth).toBeLessThanOrEqual(room - gap);
        expect(columnWidth).toBeGreaterThan(room - gap - 1);
        // The parts of a column, flashlight included: a layer for each skill, and one for skills
        // of one colour that lie on each other.
        const skills = [
          tokens.skills.flashlight,
          tokens.skills.reading,
          tokens.skills.speed,
          tokens.skills.aim,
        ];
        const layers = skills.filter((colour, at) => at === 0 || colour !== skills[at - 1]);
        expect(Math.max(...[...columns.values()].map((parts) => parts.length))).toBe(layers.length);
        for (const parts of columns.values()) {
          const sorted = parts.sort((a, b) => a.top - b.top);
          // The parts meet without overlapping, down to the baseline.
          for (let at = 1; at < sorted.length; at += 1) {
            expect(sorted[at]!.top).toBe(sorted[at - 1]!.bottom);
          }
          expect(sorted.at(-1)!.bottom).toBe(132);
        }
        // The gap after a column is never narrower than its shadow or the gap of the look, so a
        // shadow ends where the next column starts at the latest.
        for (let at = 1; at < lefts.length; at += 1) {
          expect(lefts[at]! - lefts[at - 1]! - columnWidth!).toBeGreaterThanOrEqual(
            Math.max(gap, tokens.curve.shadow),
          );
        }
      });
    }
  }

  it('a slanted label is as wide as its text and leans by its size, whatever the glyphs', () => {
    const frame = cardFrame(partsPack(PARTS.label!), ONLINE, {}, 4000, ARC_CARD_TOKENS.theme);
    const tag = byId(frame, 'tag')!;
    // "FI" at 24 px is 24 px wide in the fixtures' font; the ends lean by 8 px each.
    expect(tag.node.width).toBe(24 + 2 * 8);
    // The label is the one slanted plate of its text, as wide as the label and at its left edge.
    const text = byId(frame, 'tag-text')!;
    const { plate } = text.node as TextFrame;
    expect(plate).toMatchObject({ width: tag.node.width, slant: 8 });
    expect(text.x + plate!.x - tag.x).toBe(0);
    // No triangles at its ends: they left a seam where they met the plate.
    expect(byId(frame, 'tag-left')).toBeUndefined();
    expect(byId(frame, 'tag-right')).toBeUndefined();
    // A text with another width gets a plate of its own width.
    const wide = cardFrame(
      partsPack(PARTS.label!),
      {
        ...ONLINE,
        player: { ...ONLINE.player, online: { ...ONLINE.player.online!, countryCode: 'WWWW' } },
      },
      {},
      4000,
      ARC_CARD_TOKENS.theme,
    );
    expect(byId(wide, 'tag')!.node.width).toBe(48 + 16);
  });
});
