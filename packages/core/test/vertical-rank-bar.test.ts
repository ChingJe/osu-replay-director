// The bar under the place in the vertical rank strips, and the strip without it. Every value is
// made up.

import { describe, expect, it } from 'vitest';
import { TIME } from '../src/style-folders/hud-states.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import type { LookId } from '../src/theme/looks.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { placed } from './card-fixtures.ts';
import type { Placed } from './card-fixtures.ts';
import { frameIn, longBoard } from './set-pack-states.ts';
import { VERTICAL_LOOKS as LOOKS } from './vertical-fixtures.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

const BAR_IDS = ['track', 'track-edge', 'bar', 'ticks-tick', 'ticks-edge-tick'];
/** How much lower the words over the bar stand without it. */
const LOWERED: Readonly<Partial<Record<LookId, number>>> = {
  arc: 3,
  block: 4,
  hairline: 0,
  arcade: 3,
  riso: 3,
  visor: 6,
  facet: 4,
};
/** The height of the plate, where it is not the box's: Riso's leaves room for the ink under it. */
const PLATE: Readonly<Partial<Record<LookId, number>>> = { riso: 70 };

const manifestOf = (look: LookId): StylePackManifest =>
  BUILTIN_PACKS.find(({ manifest }) => manifest.id === `builtin:leaderboard.${look}-vertical`)!
    .manifest;

/** The strip `since` milliseconds after the play passed to the 26th place (undefined: at rest). */
function strip(look: LookId, progress: boolean, since?: number): Placed[] {
  return placed(
    frameIn(
      manifestOf(look),
      {
        name: 'place',
        values: { 'leaderboard.rows': longBoard(40, 25) },
        params: { progress },
        places:
          since === undefined
            ? [[Number.NEGATIVE_INFINITY, 25]]
            : [
                [Number.NEGATIVE_INFINITY, 26],
                [TIME - since, 25],
              ],
      },
      BUILTIN_THEMES[themeIdOfLook(look)],
    ),
  );
}

const barOf = (nodes: readonly Placed[]): string[] => [
  ...new Set(nodes.flatMap(({ node }) => (BAR_IDS.includes(node.id ?? '') ? [node.id!] : []))),
];

const textsOf = (nodes: readonly Placed[]): (Placed & { node: FrameNode & TextFrame })[] =>
  nodes.filter(
    (found): found is Placed & { node: FrameNode & TextFrame } => found.node.type === 'text',
  );

describe.each(LOOKS)('the bar under the place of %s', (look) => {
  const changing = 150;

  it('has a switch, on by default', () => {
    const params = manifestOf(look).params ?? [];
    expect(params.map(({ key }) => key).slice(-3)).toEqual(['order', 'boardSize', 'progress']);
    expect(params.at(-1)).toMatchObject({
      kind: 'boolean',
      label: 'Progress bar',
      default: true,
    });
  });

  it('is drawn with the switch on, and no part of it with the switch off', () => {
    expect(barOf(strip(look, true))).toContain('track');
    expect(barOf(strip(look, true))).toContain('bar');
    expect(barOf(strip(look, false))).toEqual([]);
    expect(barOf(strip(look, false, changing))).toEqual([]);
  });

  it('leaves the change of the place to be seen', () => {
    const id = look === 'hairline' ? 'place-flash' : 'flash';
    const flashes = (since?: number): Placed[] =>
      strip(look, false, since).filter(({ node }) => node.id === id);
    expect(flashes(changing)).toHaveLength(1);
    expect(flashes()).toEqual([]);
    expect(flashes(5000)).toEqual([]);
  });

  it('leaves the plate and the sizes of the words as they are', () => {
    const shapes = (nodes: readonly Placed[]): unknown[] =>
      nodes.flatMap(({ node, x, y }) =>
        node.type === 'rect' && !BAR_IDS.includes(node.id ?? '') && node.id !== 'divider'
          ? [[node.id, x, y, node.width, node.height]]
          : [],
      );
    const words = (nodes: readonly Placed[]): unknown[] =>
      textsOf(nodes).map(({ node, x }) => [node.id, node.text, x, node.size, node.shrink]);
    expect(shapes(strip(look, false))).toEqual(shapes(strip(look, true)));
    expect(words(strip(look, false))).toEqual(words(strip(look, true)));
  });

  it('gives its room to the words, which stand in the middle of the plate', () => {
    const on = textsOf(strip(look, true));
    const off = textsOf(strip(look, false));
    for (const [index, { node, y }] of off.entries()) {
      // A place on a block of its own, the height of the strip, is in the middle already.
      const own = node.id === 'rank' && !['arc', 'visor'].includes(look);
      expect(y - on[index]!.y, node.id ?? '').toBe(own ? 0 : LOWERED[look]);
    }
    if (look === 'hairline') return;
    const gap = off.find(({ node }) => node.id === 'gap')!;
    const rival = off.find(({ node }) => node.id === 'rival')!;
    const height = PLATE[look] ?? manifestOf(look).box.height;
    const above = gap.y - 0.72 * gap.node.size;
    const below = height - rival.y;
    expect(Math.abs(above - below)).toBeLessThanOrEqual(2);
  });
});
