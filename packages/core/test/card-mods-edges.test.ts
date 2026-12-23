/**
 * The edges of the mods on the horizontal cards: Visor's brackets leave the same room left and
 * right of a mod.
 */
import { describe, expect, it } from 'vitest';
import { IDENTITY, compose, corners, own } from '../../../test-support/frame-affine.ts';
import type { Map2 } from '../../../test-support/frame-affine.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import type { ModIconLookup } from '../src/style-packs/run/mod-icon-items.ts';
import { HORIZONTAL_CARDS, OFFLINE, ONLINE, cardFrame, lookOfCard } from './card-fixtures.ts';

const EIGHT = ['EZ', 'NF', 'HR', 'HD', 'FL', 'SO', 'HT', 'SD'];
const COUNTS: readonly [string, string[]][] = [
  ['no mods', []],
  ['one mod', ['HD']],
  ['three mods', ['HD', 'DT', 'HR']],
  ['eight mods', EIGHT],
];

/** A skin with an icon for every mod but HR, which is drawn as a chip among the icons. */
const SKIN: ModIconLookup = (acronym) =>
  acronym === 'HR' ? null : { image: modIconRef('skin:a', acronym), aspect: 1.3 };
/** The same without HD, the only mod of a play of one: that chip stands alone. */
const SKIN_WITHOUT_HD: ModIconLookup = (acronym) => (acronym === 'HD' ? null : SKIN(acronym));

interface Extent {
  readonly node: FrameNode;
  readonly left: number;
  readonly right: number;
  /** The ids of the groups the node is in and its own, outermost first. */
  readonly path: readonly string[];
}

/** The left and right of what each node draws, px of the frame: a line with its thickness, a text by its width. */
function extents(
  nodes: readonly FrameNode[],
  map: Map2 = IDENTITY,
  inside: readonly string[] = [],
): Extent[] {
  return nodes.flatMap((node): Extent[] => {
    const here = compose(map, own(node));
    const path = [...inside, node.id ?? ''];
    if (node.type === 'group') return extents(node.children, here, path);
    let xs: [number, number];
    if (node.type === 'polygon') {
      const half = (node.stroke?.width ?? 0) / 2;
      const across = node.points.filter((_, at) => at % 2 === 0);
      xs = [Math.min(...across) - half, Math.max(...across) + half];
    } else if (node.type === 'text') {
      const start = node.align === 'right' ? -node.textWidth : 0;
      xs = [start, start + node.textWidth];
    } else {
      xs = [0, node.width];
    }
    const [left, , right] = corners(here, [
      [xs[0], 0],
      [xs[1], 0],
    ]);
    return [{ node, left, right, path }];
  });
}

const rightOf = (all: readonly Extent[]): number => Math.max(...all.map((entry) => entry.right));
const leftOf = (all: readonly Extent[]): number => Math.min(...all.map((entry) => entry.left));

const play = (base: SceneData, mods: readonly string[]): SceneData => ({
  ...base,
  play: { ...base.play, mods: mods.map((acronym) => ({ acronym })) },
});

const card = (type: string, look: string) =>
  HORIZONTAL_CARDS.find(({ id }) => id === `builtin:${type}.${look}`)!;

function drawn(
  type: string,
  look: string,
  data: SceneData,
  icons: ModIconLookup | null = null,
): Extent[] {
  const manifest = card(type, look);
  const { theme } = lookOfCard(manifest.id);
  const measurer = fontMeasurer(theme.fonts);
  const at = manifest.scene!.settle!;
  return extents(cardFrame(manifest, data, {}, at, theme, measurer, icons));
}

/** The room between the brackets of each chip and its text, left and right. */
function rooms(all: readonly Extent[], chip: string): [number, number][] {
  const ends = all.filter(({ path }) => path.includes(chip));
  const texts = ends.filter(({ node }) => node.type === 'text');
  const lines = ends.filter(({ node }) => node.type === 'polygon');
  expect(lines).toHaveLength(4 * texts.length);
  return texts.map((text, at) => {
    const four = lines.slice(4 * at, 4 * at + 4);
    return [text.left - leftOf(four), rightOf(four) - text.right];
  });
}

describe('the brackets round a mod of Visor', () => {
  it.each([
    // The row of the beatmap card holds six chips at their least size.
    ['beatmapCard', ONLINE, 'beatmap-mods', 6],
    ['results', ONLINE, 'result-mods', 8],
    ['playerCard', OFFLINE, 'mods', 8],
  ] as const)('leave the same room left and right on the %s', (type, base, id, most) => {
    for (const [name, mods] of COUNTS) {
      const chips = rooms(drawn(type, 'visor', play(base, mods)), `${id}-chip`);
      expect(chips, name).toHaveLength(Math.min(most, Math.max(1, mods.length)));
      for (const [left, right] of chips) {
        expect(left, name).toBeGreaterThan(5);
        expect(right, name).toBeCloseTo(left, 1);
      }
    }
    for (const [mods, icons] of [
      [['HD'], SKIN_WITHOUT_HD],
      [['HD', 'DT', 'HR'], SKIN],
      [EIGHT, SKIN],
    ] as const) {
      // The only mod of the first has no icon, so it is drawn by the plain row.
      const chip = mods.length === 1 ? `${id}-chip` : `${id}-badge-chip`;
      const chips = rooms(drawn(type, 'visor', play(base, mods), icons), chip);
      expect(chips).toHaveLength(1);
      expect(chips[0]![0]).toBeGreaterThan(5);
      expect(chips[0]![1]).toBeCloseTo(chips[0]![0], 1);
    }
  });
});
