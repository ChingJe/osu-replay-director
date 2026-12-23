/**
 * The leaderboards of the looks that write on plates, in themes that are not theirs: light ones, and
 * plates between light and dark. Every text of a row must read on the plate it stands on.
 */
import { describe, expect, it } from 'vitest';
import type { LookId } from '../src/theme/looks.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import type { FrameNode, GroupFrame } from '../src/style-packs/run/frame-types.ts';
import { relativeLuminance } from '../src/style-packs/run/values.ts';
import type { Colour } from '../src/style-packs/run/values.ts';
import { middle } from '../src/style-folders/hud-states.ts';
import { CHECKED_SETS, frameIn } from './set-pack-states.ts';
import { SET_MANIFESTS } from '../src/style-packs/builtin/sets/index.ts';

const THEMES: Readonly<Record<string, Partial<ComponentTheme['colours']>>> = {
  light: { text: '#14141a', surface: '#f4f2ea' },
  paper: { ...BUILTIN_THEMES.riso.colours },
  'grey on grey': { text: '#808080', muted: '#8a8a8a', surface: '#7a7a7a' },
};

/** The plate under each text, by the look and the text (`rank` stands on one of its own). */
const PLATES: Partial<Record<LookId, { readonly body: string; readonly rank: string }>> = {
  block: { body: 'body-block', rank: 'rank-block' },
  arcade: { body: 'slab', rank: 'rank-ring' },
  facet: { body: 'body-block', rank: 'body-block' },
};
const TEXTS = ['rank', 'name', 'pp', 'score', 'combo', 'misses', 'accuracy'];

function all(node: FrameNode): FrameNode[] {
  return node.type === 'group' ? [node, ...node.children.flatMap(all)] : [node];
}

/** The fill of a plate (a rectangle, a polygon or an ellipse). */
function fillOf(node: FrameNode | undefined): Colour {
  if (node === undefined || !('fill' in node) || node.fill?.kind !== 'colour')
    throw new Error(`${node?.id} has no colour`);
  return node.fill;
}

function contrast(first: Colour, second: Colour): number {
  const [low, high] = [relativeLuminance(first), relativeLuminance(second)].sort((a, b) => a - b);
  return (high! + 0.05) / (low! + 0.05);
}

describe.each(CHECKED_SETS.filter(({ tokens }) => PLATES[tokens.id] !== undefined))(
  'the leaderboard of $tokens.id',
  ({ tokens, theme }) => {
    const plates = PLATES[tokens.id]!;
    const manifest = SET_MANIFESTS.find(({ id }) => id === `builtin:leaderboard.${tokens.id}`)!;
    const rows = (middle()['leaderboard.rows'] as object[]).map((row) => ({
      ...row,
      'count.miss': 3,
    }));

    it.each(Object.keys(THEMES))(
      'writes every text of a row readably in a theme that is %s',
      (name) => {
        const other = { ...theme, colours: { ...theme.colours, ...THEMES[name] } };
        const frame = frameIn(manifest, { name, values: { 'leaderboard.rows': rows } }, other);
        const drawn = frame.flatMap(all).filter(({ id }) => id === 'row') as GroupFrame[];
        expect(drawn).toHaveLength(8);
        drawn.forEach((row, index) => {
          const live = (rows[index] as { live?: boolean }).live === true;
          const nodes = all(row);
          for (const id of TEXTS) {
            // On the accent the misses are as the look's own theme has them.
            if (id === 'misses' && live && tokens.id !== 'block') continue;
            const text = nodes.find((node) => node.id === id);
            if (text?.type !== 'text') throw new Error(`No text ${id}`);
            const plate = fillOf(
              nodes.find((node) => node.id === plates[id === 'rank' ? 'rank' : 'body']),
            );
            // The secondary text of the play's row keeps the contrast of the look's own theme.
            const least = live && tokens.id === 'facet' ? 4 : live && id === 'misses' ? 2.5 : 4.5;
            expect(contrast(text.colour, plate), `row ${index + 1}, ${id}`).toBeGreaterThanOrEqual(
              least,
            );
          }
        });
      },
    );
  },
);
