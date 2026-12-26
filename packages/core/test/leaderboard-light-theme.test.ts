/**
 * The leaderboards of the looks that write on plates, on plates that are not theirs: every text of a
 * row must read, except in a colour a person picked, which is drawn as picked in every style.
 */
import { describe, expect, it } from 'vitest';
import type { LookId } from '../src/theme/looks.ts';
import { THEME_ITEMS, withBuiltinTheme, withThemeItem } from '../src/theme/theme-items.ts';
import type { ThemeItemId } from '../src/theme/theme-items.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import type { FrameNode, GroupFrame } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex, relativeLuminance } from '../src/style-packs/run/values.ts';
import type { Colour } from '../src/style-packs/run/values.ts';
import { middle } from '../src/style-folders/hud-states.ts';
import { CHECKED_SETS, frameIn } from './set-pack-states.ts';
import { SET_MANIFESTS } from '../src/style-packs/builtin/sets/index.ts';

const THEMES: Readonly<Record<string, (own: ComponentTheme) => ComponentTheme>> = {
  'its own': (own) => own,
  'its own with a light surface': (own) => withThemeItem(own, 'surface', '#f4f2ea'),
  'its own with a grey surface': (own) => withThemeItem(own, 'surface', '#7a7a7a'),
  'the light one of another look': () => withBuiltinTheme('riso-2'),
  'the cream one': () => withBuiltinTheme('riso'),
  // Between light and dark, where a tint of the colour pulls the ink towards the plate.
  ...Object.fromEntries(
    ['#9aa0a6', '#4aa3df', '#ff7722', '#8fb9b0', '#a49dbb', '#c08a5a'].map((surface) => [
      `its own with a ${surface} surface`,
      (own: ComponentTheme) => withThemeItem(own, 'surface', surface),
    ]),
  ),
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

    it.each(Object.keys(THEMES))('writes every text of a row readably in %s', (name) => {
      const other = THEMES[name]!(theme);
      const frame = frameIn(manifest, { name, values: { 'leaderboard.rows': rows } }, other);
      const drawn = frame.flatMap(all).filter(({ id }) => id === 'row') as GroupFrame[];
      expect(drawn).toHaveLength(8);
      drawn.forEach((row, index) => {
        const live = (rows[index] as { live?: boolean }).live === true;
        const nodes = all(row);
        for (const id of TEXTS) {
          const text = nodes.find((node) => node.id === id);
          if (text?.type !== 'text') throw new Error(`No text ${id}`);
          const plate = fillOf(
            nodes.find((node) => node.id === plates[id === 'rank' ? 'rank' : 'body']),
          );
          // The secondary text of the play's row keeps the contrast of the look's own theme.
          const least =
            live && tokens.id === 'facet'
              ? id === 'misses'
                ? 4.5
                : 4
              : live && id === 'misses'
                ? 2.5
                : 4.5;
          expect(contrast(text.colour, plate), `row ${index + 1}, ${id}`).toBeGreaterThanOrEqual(
            least,
          );
        }
      });
    });

    it('keeps the colours of its theme on a surface the gameplay shows through', () => {
      for (const alpha of [0, 0.15, 0.8]) {
        const faint = withThemeItem(
          withThemeItem(theme, 'surface', '#ffffff'),
          'surfaceAlpha',
          alpha,
        );
        const frame = frameIn(manifest, { name: 'faint' }, faint);
        const other = (frame.flatMap(all).filter(({ id }) => id === 'row') as GroupFrame[])[0]!;
        const name = all(other).find(({ id }) => id === 'name');
        expect(name, `opacity ${alpha}`).toMatchObject({ colour: colourOfHex(theme.colours.text) });
      }
    });
  },
);

describe('a colour a person picked', () => {
  const STYLES = BUILTIN_PACKS.map(({ manifest }) => manifest).filter(({ id }) =>
    id.startsWith('builtin:leaderboard.'),
  );
  const rows = (middle()['leaderboard.rows'] as object[]).map((row) => ({
    ...row,
    'count.miss': 3,
  }));

  function drawnAs(colour: unknown, hex: string): boolean {
    const { r, g, b } = colourOfHex(hex)!;
    const one = colour as Partial<Colour> | null | undefined;
    return one?.r === r && one.g === g && one.b === b;
  }

  /** The texts and the fills drawn in `hex`, by their place in the frame and their id. */
  function drawnIn(frame: readonly FrameNode[], hex: string): string[] {
    return frame.flatMap(all).flatMap((node, at) => {
      const colour = node.type === 'text' ? node.colour : 'fill' in node ? node.fill : null;
      return drawnAs(colour, hex) ? [`${at} ${node.id}`] : [];
    });
  }

  it('is every colour the Inspector lists, in every leaderboard', () => {
    expect(STYLES.length).toBeGreaterThan(15);
    expect(THEME_ITEMS.filter(({ kind }) => kind === 'colour')).toHaveLength(15);
  });

  describe.each(STYLES.map((manifest) => [manifest.id, manifest] as const))(
    'in %s',
    (id, manifest) => {
      const own = CHECKED_SETS.find(({ tokens }) => id.split('.')[1]!.split('-')[0] === tokens.id);
      const base = own?.theme ?? withBuiltinTheme('classic');
      for (const { id: item } of THEME_ITEMS.filter(({ kind }) => kind === 'colour')) {
        it(`is drawn as picked: ${item}`, () => {
          // On a dark, a light and a grey plate, so that each pick is unreadable on one of them.
          const seen = ['#08090a', '#f7f8f9', '#77787a'].flatMap((surface) =>
            ['#0a0b0c', '#f4f5f6', '#7b7c7d'].map((picked) => {
              const plate = withThemeItem(base, 'surface', surface);
              const theme = withThemeItem(plate, item as ThemeItemId, picked);
              const state = { name: 'picked', values: { 'leaderboard.rows': rows } };
              return drawnIn(frameIn(manifest, state, theme), picked);
            }),
          );
          for (const nodes of seen) expect(nodes).toEqual(seen[0]);
        });
      }

      it('is drawn on the row of the play where the other rows have it: judgement.miss', () => {
        const picked = '#0a0b0c';
        const state = { name: 'picked', values: { 'leaderboard.rows': rows } };
        const frame = frameIn(manifest, state, withThemeItem(base, 'judgement.miss', picked));
        const drawn = (frame.flatMap(all).filter(({ id: node }) => node === 'row') as GroupFrame[])
          .map((row) => all(row).find(({ id: node }) => node === 'misses'))
          .flatMap((node) => (node?.type === 'text' ? [node.colour] : []));
        const asPicked = drawn.map((colour) => drawnAs(colour, picked));
        expect(new Set(asPicked).size).toBeLessThanOrEqual(1);
      });
    },
  );
});
