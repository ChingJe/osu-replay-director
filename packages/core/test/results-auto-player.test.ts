/**
 * The results card of an Auto play draws the values typed for the player the way it draws them for
 * a player: a chosen picture instead of Auto's cursor, a typed rank in the line under the name,
 * and `no player data` only while the card has no player data. The best scores typed for it are
 * listed, with no place and no row for this play. Without typed values it draws what it draws for
 * Auto.
 */
import { describe, expect, it } from 'vitest';
import { sceneDataForCard } from '../src/scenes/player-values.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { PlayerOverrides } from '../src/styles/player-overrides.ts';
import {
  AUTO,
  AUTO_ON_WEBSITE,
  CHECKED_LOOKS,
  ONLINE,
  byId,
  cardFrame,
  placed,
} from './card-fixtures.ts';
import { AUTO_TYPED } from './card-pack-states.ts';

const PICTURE = {
  asset: { sha256: 'a'.repeat(64), name: 'x.png', mediaType: 'image/png' },
  frame: { x: 0, y: 0, scale: 1 },
} as unknown as NonNullable<PlayerOverrides['avatar']>;

function settled(look: (typeof CHECKED_LOOKS)[number], data: SceneData): FrameNode[] {
  const manifest = CARD_MANIFESTS.find((pack) => pack.id === `builtin:results.${look.tokens.id}`)!;
  return cardFrame(manifest, data, {}, manifest.scene!.settle!, look.theme);
}

const textOf = (frame: FrameNode[], id: string): string | undefined => {
  const node = byId(frame, id)?.node;
  return node?.type === 'text' ? node.text : undefined;
};

/** The pictures the player's picture slot draws. */
function pictures(frame: FrameNode[]): number {
  const slot = byId(frame, 'player-picture');
  if (slot === undefined) return 0;
  return placed([slot.node]).filter((entry) => entry.node.type === 'image').length;
}

const typed = (data: SceneData, player: PlayerOverrides): SceneData =>
  sceneDataForCard(data, { player });

/** The best scores typed for the card of `AUTO_TYPED`, which list under these titles. */
const TYPED_TITLES = ['First Typed Score', 'Second Typed Score', 'Third Typed Score'];

const withScores = (data: SceneData, topPlays = AUTO_TYPED.topPlays!): SceneData =>
  sceneDataForCard(data, { topPlays });

/** Every id in a frame. */
const idsOf = (frame: FrameNode[]): Set<string> =>
  new Set(placed(frame).flatMap((entry) => (entry.node.id === null ? [] : [entry.node.id])));

/** The titles the rows of the best scores in view write. */
function titlesOf(frame: FrameNode[]): string[] {
  return placed(frame).flatMap((entry) =>
    (entry.node.id === 'row-title' || entry.node.id === 'lit-title') && entry.node.type === 'text'
      ? [entry.node.text]
      : [],
  );
}

/**
 * An Auto play that came with a website player's data, the best scores of it among them and a
 * place for this play in them, which the application never makes for Auto: the card still
 * inserts nothing and writes no place.
 */
describe.each(CHECKED_LOOKS)(
  'the results card of Auto given a place among the best scores in the $tokens.id look',
  (look) => {
    const data = withScores({ ...AUTO, online: ONLINE.online }, AUTO_TYPED.topPlays);

    it('inserts nothing and writes no place', () => {
      const frame = settled(look, data);
      const found = idsOf(frame);
      expect(found.has('best-scores')).toBe(true);
      for (const id of ['best-live-row', 'best-this', 'rank-block']) {
        expect(found.has(id), id).toBe(false);
      }
      // The play is not among the rows, and the rows below where it would stand have not moved.
      const titles = titlesOf(frame);
      expect(titles.length).toBeGreaterThan(0);
      expect(titles).not.toContain(ONLINE.beatmap.title);
      const top = byId(frame, 'best-scores')!.y;
      const rows = placed(frame)
        .filter((entry) => entry.node.id === 'best-rows-row')
        .map((entry) => entry.y - top);
      expect(rows).toEqual(rows.map((_, at) => 42 + at * 58));
    });
  },
);

describe.each(CHECKED_LOOKS)('the results card of Auto in the $tokens.id look', (look) => {
  for (const [what, data] of [
    ['without the website', AUTO],
    ['on a beatmap the website has', AUTO_ON_WEBSITE],
  ] as const) {
    describe(what, () => {
      it('draws Auto’s cursor, `Auto · mods` and `no player data` without typed values', () => {
        const frame = settled(look, data);
        expect(byId(frame, 'cursor')).toBeDefined();
        expect(byId(frame, 'player-picture')).toBeUndefined();
        expect(textOf(frame, 'player-client')).toMatch(/^Auto · /);
        expect(byId(frame, 'player-line')).toBeUndefined();
        expect(textOf(frame, 'figures-auto-0')).toBe('Auto');
        expect(textOf(frame, 'figures-auto-1')?.toLowerCase()).toBe('no player data');
      });

      it('draws a chosen picture and not the cursor', () => {
        const frame = settled(look, typed(data, { avatar: PICTURE }));
        expect(byId(frame, 'cursor')).toBeUndefined();
        expect(pictures(frame)).toBeGreaterThan(0);
        // A picture alone is not player data: the lines stay Auto's.
        expect(textOf(frame, 'player-client')).toMatch(/^Auto · /);
        expect(textOf(frame, 'figures-auto-1')?.toLowerCase()).toBe('no player data');
      });

      it('keeps the cursor when the picture is typed as none', () => {
        const frame = settled(look, typed(data, { avatar: { ...PICTURE, asset: null } }));
        expect(byId(frame, 'cursor')).toBeDefined();
        expect(byId(frame, 'player-picture')).toBeUndefined();
      });

      it('writes a typed rank under the name instead of `Auto · mods`', () => {
        const frame = settled(look, typed(data, { globalRank: 1 }));
        expect(textOf(frame, 'player-line')).toBe('#1');
        expect(byId(frame, 'player-client')).toBeUndefined();
        expect(byId(frame, 'player-played')).toBeUndefined();
        // The picture is not typed: the cursor stays.
        expect(byId(frame, 'cursor')).toBeDefined();
        expect(textOf(frame, 'figures-auto-0')).toBe('Auto');
        expect(byId(frame, 'figures-auto-1')).toBeUndefined();
      });

      it('writes a typed pp with the rank', () => {
        const frame = settled(look, typed(data, { globalRank: 12, pp: 5000 }));
        expect(textOf(frame, 'player-line')).toBe('#12 · 5,000pp');
      });

      it('draws the picture, the typed name and the rank together', () => {
        const frame = settled(look, typed(data, { avatar: PICTURE, name: 'Typed', globalRank: 1 }));
        expect(byId(frame, 'cursor')).toBeUndefined();
        expect(pictures(frame)).toBeGreaterThan(0);
        expect(textOf(frame, 'player-name')).toBe('Typed');
        expect(textOf(frame, 'player-line')).toBe('#1');
        expect(byId(frame, 'figures-auto-1')).toBeUndefined();
      });

      it('keeps Auto’s line when only values with no line of their own are typed', () => {
        for (const player of [{ country: 'FI' }, { level: 100 }, { playCount: 5 }] as const) {
          const frame = settled(look, typed(data, player));
          expect(textOf(frame, 'player-client'), JSON.stringify(player)).toMatch(/^Auto · /);
          expect(byId(frame, 'player-line'), JSON.stringify(player)).toBeUndefined();
          // The values are player data all the same: the note is not drawn.
          expect(byId(frame, 'figures-auto-1'), JSON.stringify(player)).toBeUndefined();
        }
      });

      it('keeps the cursor and Auto’s line when only a name is typed', () => {
        const frame = settled(look, typed(data, { name: 'Typed' }));
        expect(byId(frame, 'cursor')).toBeDefined();
        expect(textOf(frame, 'player-name')).toBe('Typed');
        expect(textOf(frame, 'player-client')).toMatch(/^Auto · /);
        expect(byId(frame, 'player-line')).toBeUndefined();
        expect(textOf(frame, 'figures-auto-1')?.toLowerCase()).toBe('no player data');
      });

      it('draws the difficulty, not the best scores, when none is typed', () => {
        for (const player of [{}, { globalRank: 1, pp: 5000 }] as const) {
          const frame = settled(look, typed(data, player));
          expect(idsOf(frame).has('left-graph'), JSON.stringify(player)).toBe(true);
          expect(idsOf(frame).has('best-scores'), JSON.stringify(player)).toBe(false);
        }
      });

      it('lists the best scores typed for the card, from the first, with no place and no row for this play', () => {
        const frame = settled(look, withScores(data));
        const ids = idsOf(frame);
        expect(ids.has('best-scores')).toBe(true);
        expect(ids.has('left-graph')).toBe(false);
        expect(titlesOf(frame)).toEqual(TYPED_TITLES);
        expect(ids.has('best-live-row')).toBe(false);
        expect(ids.has('best-this')).toBe(false);
        expect(ids.has('rank-block')).toBe(false);
        // The first typed score is the first row of the list.
        expect(byId(frame, 'best-rows-row')!.y - byId(frame, 'best-scores')!.y).toBe(42);
      });

      it('keeps Auto’s own lines and its cursor under the typed best scores', () => {
        const frame = settled(look, withScores(data));
        expect(byId(frame, 'cursor')).toBeDefined();
        expect(textOf(frame, 'player-client')).toMatch(/^Auto · /);
        expect(byId(frame, 'player-line')).toBeUndefined();
      });

      it('draws no place for Auto, whatever is typed for it', () => {
        const frame = settled(look, typed(withScores(data), { place: 7, globalRank: 1 }));
        expect(idsOf(frame).has('best-scores')).toBe(true);
        expect(idsOf(frame).has('rank-block')).toBe(false);
        expect(textOf(frame, 'player-line')).toBe('#1');
      });

      it('draws the difficulty again when the typed scores are all left off or the switch is off', () => {
        const allOff = withScores(data, {
          edits: Object.fromEntries(
            AUTO_TYPED.topPlays!.added.map((added) => [`a:${added.id}`, { shown: false }]),
          ),
          added: AUTO_TYPED.topPlays!.added,
        });
        expect(idsOf(settled(look, allOff)).has('left-graph')).toBe(true);
        const manifest = CARD_MANIFESTS.find(
          (pack) => pack.id === `builtin:results.${look.tokens.id}`,
        )!;
        const off = cardFrame(
          manifest,
          withScores(data),
          { topPlays: false },
          manifest.scene!.settle!,
          look.theme,
        );
        expect(idsOf(off).has('left-graph')).toBe(true);
        expect(idsOf(off).has('best-scores')).toBe(false);
      });

      it('does not let the scores typed for one card change another', () => {
        const other = settled(look, data);
        settled(look, withScores(data));
        expect(settled(look, data)).toEqual(other);
        expect(idsOf(other).has('best-scores')).toBe(false);
      });

      it('does not let a rank typed for one card change another', () => {
        const other = settled(look, data);
        settled(look, typed(data, { globalRank: 1 }));
        expect(settled(look, data)).toEqual(other);
        expect(byId(other, 'player-line')).toBeUndefined();
      });
    });
  }
});
