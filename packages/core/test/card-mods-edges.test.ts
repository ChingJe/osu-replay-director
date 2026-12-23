/**
 * The edges of the mods on the horizontal cards: on the beatmap card the chips and the status end
 * where the star rating ends, and Visor's brackets leave the same room left and right of a mod.
 */
import { describe, expect, it } from 'vitest';
import { IDENTITY, compose, corners, own } from '../../../test-support/frame-affine.ts';
import type { Map2 } from '../../../test-support/frame-affine.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { sceneDataForCard } from '../src/scenes/player-values.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import type { ModIconLookup } from '../src/style-packs/run/mod-icon-items.ts';
import { BEATMAP_STATUSES } from '../src/styles/beatmap-overrides.ts';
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

const within = (all: readonly Extent[], id: string): Extent[] =>
  all.filter((entry) => entry.path.includes(id));
const rightOf = (all: readonly Extent[]): number => Math.max(...all.map((entry) => entry.right));
const leftOf = (all: readonly Extent[]): number => Math.min(...all.map((entry) => entry.left));

const play = (base: SceneData, mods: readonly string[]): SceneData => ({
  ...base,
  play: { ...base.play, mods: mods.map((acronym) => ({ acronym })) },
});

const RIGHT_OF_COLUMN: Readonly<Record<string, number>> = {
  arc: 1584,
  block: 1584,
  arcade: 1584,
  riso: 1584,
  hairline: 1562,
  visor: 1562,
  facet: 1562,
};

const card = (type: string, look: string) =>
  HORIZONTAL_CARDS.find(({ id }) => id === `builtin:${type}.${look}`)!;

function drawn(
  type: string,
  look: string,
  data: SceneData,
  icons: ModIconLookup | null = null,
  options: Record<string, boolean> = {},
): Extent[] {
  const manifest = card(type, look);
  const { theme } = lookOfCard(manifest.id);
  const measurer = fontMeasurer(theme.fonts);
  const at = manifest.scene!.settle!;
  return extents(cardFrame(manifest, data, options, at, theme, measurer, icons));
}

describe.each(Object.entries(RIGHT_OF_COLUMN))('the beatmap card of %s', (look, edge) => {
  it('is one of the looks of the horizontal cards', () => {
    expect(HORIZONTAL_CARDS.filter(({ type }) => type === 'beatmapCard')).toHaveLength(
      Object.keys(RIGHT_OF_COLUMN).length,
    );
  });

  it.each(COUNTS)('ends the chips and the status where the stars end, with %s', (_name, mods) => {
    for (const icons of [null, SKIN]) {
      const all = drawn('beatmapCard', look, play(ONLINE, mods), icons);
      const stars = within(all, 'stars').filter(({ node }) => node.type !== 'text');
      // A rating on a plate is a text with the plate, whose padding is 22 px.
      const starsRight =
        stars.length > 0 ? rightOf(stars) : rightOf(within(all, 'stars-plate')) + 22;
      expect(starsRight).toBeCloseTo(edge, 1);
      expect(rightOf(within(all, 'ranked-text'))).toBeCloseTo(edge, 1);
      // The second ink of Riso's chips is a print slipped beside them, not their edge.
      const row = within(all, 'mods-row').filter(({ node }) => node.id?.endsWith('-ink') !== true);
      const chips = row.filter(({ node }) => node.type !== 'text');
      if (look === 'arcade') {
        // A slanted chip is the plate of its text, which reaches past the text at both ends.
        expect(edge - rightOf(row)).toBeGreaterThan(-0.05);
        expect(edge - rightOf(row)).toBeLessThan(12);
      } else if (icons !== null && mods.length === EIGHT.length) {
        // Icons too wide for the row are drawn smaller about its middle, so they end before it.
        expect(rightOf(chips)).toBeLessThanOrEqual(edge + 0.05);
      } else {
        expect(rightOf(chips)).toBeCloseTo(edge, 1);
      }
    }
  });

  it('ends the status at the same place with Show mods on and off', () => {
    const data = play(ONLINE, ['HD']);
    const statusOf = (all: readonly Extent[]): number => rightOf(within(all, 'ranked-text'));
    const off = drawn('beatmapCard', look, data, null, { showMods: false });
    expect(within(off, 'mods-row')).toEqual([]);
    expect(statusOf(off)).toBeCloseTo(statusOf(drawn('beatmapCard', look, data)), 6);
    expect(statusOf(off)).toBeCloseTo(edge, 1);
  });

  // The status of the looks whose rating stands on a plate is where it always was.
  it.runIf(edge === 1562)('keeps the row of the mapper clear of every status', () => {
    const names = [
      ['Collaboration Extra of the Endless Night', 'WWWWWWWWWWWWWWW'],
      ['Collaboration Extra of the Endless Night', 'Kaelin'],
      ["Kaelin's Insane Extra", 'Lumen Drift'],
    ] as const;
    for (const status of BEATMAP_STATUSES) {
      for (const rankedDate of ['2024-04-04', null]) {
        for (const stars of [ONLINE.beatmap.stars, null]) {
          for (const showMods of [true, false]) {
            for (const [version, creator] of names) {
              const online = { ...ONLINE.beatmap.online!, status, rankedDate: null };
              const beatmap = { ...ONLINE.beatmap, version, creator, stars, online };
              const typed = rankedDate === null ? undefined : { rankedDate };
              const data = sceneDataForCard({ ...ONLINE, beatmap }, { beatmap: typed });
              const all = drawn('beatmapCard', look, data, null, { showMods });
              const row = within(all, 'mapper-row');
              expect(row).toHaveLength(3);
              const gap = leftOf(within(all, 'ranked-row')) - rightOf(row);
              const where = `${status} ${rankedDate} ${stars} ${showMods} ${version} ${creator}`;
              expect(gap, where).toBeGreaterThanOrEqual(8);
              const { textWidth } = within(all, 'version')[0]!.node as TextFrame;
              expect(textWidth, where).toBeGreaterThan(40);
            }
          }
        }
      }
    }
  });

  it('keeps the titles clear of the chips when the stars are not known', () => {
    const data = play(ONLINE, EIGHT);
    const long = 'Lorem Ipsum Dolor Sit Amet Consectetur Adipiscing Elit Sed Do Eiusmod';
    const all = drawn('beatmapCard', look, {
      ...data,
      beatmap: { ...data.beatmap, stars: null, title: long, artist: long },
    });
    const titles = [...within(all, 'title'), ...within(all, 'artist')];
    expect(titles).toHaveLength(2);
    // The row of the chips is 300 px wide, and the titles leave 24 px beside it.
    expect(edge - 300 - rightOf(titles)).toBeGreaterThanOrEqual(24 - 0.05);
  });
});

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
