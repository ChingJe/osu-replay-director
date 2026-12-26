/**
 * The name and the global rank of the player card share a row and one share: when the two together
 * are wider than their row the rank is drawn smaller (not below 0.6) and the name smaller by what
 * is left, never cut and never squeezed in width alone; the name of the card without the osu! API
 * has the room the mods' chips leave.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';
import { OFFLINE, ONLINE, byId, cardFrame, lookOfCard } from './card-fixtures.ts';
import { lookFigures } from '../src/style-packs/builtin/cards/look-faces.ts';

const CARDS = CARD_MANIFESTS.filter((manifest) => manifest.type === 'playerCard');
const MEASURERS: readonly [string, TextMeasurer][] = [
  ['fixed-width', MEASURER],
  ['pessimistic', PESSIMISTIC_MEASURER],
];
const WIDE_15 = 'W'.repeat(15);

function playerData(base: SceneData, name: string, rank: number | null): SceneData {
  const user = base.player.online;
  return {
    ...base,
    player: {
      ...base.player,
      name,
      online: user === null ? null : { ...user, globalRank: rank },
    },
  };
}

/** The two ways a country is shown, with the node that shows it. */
const COUNTRY = [
  ['code', 'country'],
  ['flag', 'flag-unit'],
] as const;

function draw(
  index: number,
  data: SceneData,
  measurer: TextMeasurer,
  countryAs: 'code' | 'flag' = 'code',
): FrameNode[] {
  const manifest = CARDS[index]!;
  const { theme } = lookOfCard(manifest.id);
  return cardFrame(manifest, data, { countryAs }, manifest.scene!.settle!, theme, measurer);
}

const text = (frame: FrameNode[], id: string): TextFrame => byId(frame, id)!.node as TextFrame;
const left = (frame: FrameNode[], id: string): number => {
  const found = byId(frame, id)!;
  const node = found.node as TextFrame;
  return node.align === 'right' ? found.x - node.textWidth : found.x;
};
const right = (frame: FrameNode[], id: string): number =>
  left(frame, id) + text(frame, id).textWidth;

/**
 * Where the rank's left edge is: as drawn; with the pessimistic measurer, whose commas are as
 * wide as its letters (0.62 against 0.3), as the room the layout reserves for it says (its widest
 * digits at the share): the clearance holds the name and the country to what the layout promises,
 * and the real fonts are held to the drawn rank in `e2e/look-checks.e2e.ts`.
 */
function rankLeftAt(
  frame: FrameNode[],
  measurerName: string,
  tokens: ReturnType<typeof lookOfCard>['tokens'],
): number {
  if (measurerName !== 'pessimistic') return left(frame, 'global-rank');
  const { digit, comma } = lookFigures(tokens);
  const rank = text(frame, 'global-rank');
  const commas = Math.floor(Math.max(rank.text.length - 1, 0) / 4);
  const ems = rank.text.length * digit - commas * (digit - comma);
  return 1584 - ems * rank.size;
}

/**
 * Where the name, the country code and the rank stand, by look and rank, for the name
 * Mochimochi: what the older looks drew before the name and the rank shared a share, and what the
 * looks made after that drew from the start.
 */
const BEFORE: Record<
  string,
  Record<number, { shrink: number; countryX: number; nameY: number; rankY: number }>
> = {
  arc: {
    1284: { shrink: 1, countryX: 928, nameY: 262, rankY: 250 },
    12345: { shrink: 1, countryX: 928, nameY: 262, rankY: 250 },
    123456: { shrink: 1, countryX: 928, nameY: 262, rankY: 250 },
  },
  block: {
    1284: { shrink: 1, countryX: 926, nameY: 262, rankY: 250 },
    12345: { shrink: 1, countryX: 926, nameY: 262, rankY: 250 },
    123456: { shrink: 1, countryX: 926, nameY: 262, rankY: 250 },
  },
  hairline: {
    1284: { shrink: 1, countryX: 966, nameY: 269, rankY: 257 },
    12345: { shrink: 1, countryX: 966, nameY: 269, rankY: 257 },
    123456: { shrink: 0.8491428571428571, countryX: 902.64, nameY: 269, rankY: 257 },
  },
  visor: {
    1284: { shrink: 1, countryX: 906, nameY: 277.25, rankY: 265.25 },
    12345: { shrink: 1, countryX: 906, nameY: 277.25, rankY: 265.25 },
    123456: { shrink: 1, countryX: 906, nameY: 277.25, rankY: 265.25 },
  },
  facet: {
    1284: { shrink: 1, countryX: 906, nameY: 262, rankY: 250 },
    12345: { shrink: 1, countryX: 906, nameY: 262, rankY: 250 },
    123456: { shrink: 1, countryX: 906, nameY: 262, rankY: 250 },
  },
  arcade: {
    1284: { shrink: 1, countryX: 930.24, nameY: 262, rankY: 250 },
    12345: { shrink: 1, countryX: 930.24, nameY: 262, rankY: 250 },
    123456: { shrink: 1, countryX: 930.24, nameY: 262, rankY: 250 },
  },
};

describe('the name and the rank of the player card', () => {
  CARDS.forEach((manifest, index) => {
    const tokens = lookOfCard(manifest.id).tokens;
    for (const [measurerName, measurer] of MEASURERS) {
      const where = `${manifest.id} (${measurerName})`;
      const rankShare = (frame: FrameNode[]): number =>
        text(frame, 'global-rank').size / tokens.sizes.rank;
      const rankLeft = (frame: FrameNode[]): number => rankLeftAt(frame, measurerName, tokens);

      // A name of ten characters with a rank of up to six digits is drawn as it was: the rank at
      // its full size, the name at its size, the country code after it (the same for every
      // measurer: the estimates are of the real fonts, not of the measurer).
      for (const rank of [1_284, 12_345, 123_456]) {
        it(`${where}: a rank of ${rank} and a name of ten characters stand as they did`, () => {
          const frame = draw(index, playerData(ONLINE, 'Mochimochi', rank), measurer);
          expect(rankShare(frame)).toBe(1);
          expect(text(frame, 'global-rank').text).toBe(`#${rank.toLocaleString('en-US')}`);
          expect(byId(frame, 'global-rank')!.x).toBe(1584);
          const name = text(frame, 'name');
          expect(name.size).toBe(tokens.sizes.name);
          expect(name.text).toBe('Mochimochi');
          expect(byId(frame, 'name')!.x).toBe(526);
        });
      }

      // The same frames as the player card had before the name and the rank shared a share
      // (drawn with the fixed-width measurer; the values are those of that version).
      if (measurerName === 'fixed-width') {
        for (const [rank, before] of Object.entries(BEFORE[tokens.id] ?? {})) {
          it(`${where}: a rank of ${rank} and the name Mochimochi are where and as large as before`, () => {
            const frame = draw(index, playerData(ONLINE, 'Mochimochi', Number(rank)), measurer);
            const name = text(frame, 'name');
            const rankText = text(frame, 'global-rank');
            expect(rankText.size).toBe(tokens.sizes.rank);
            expect(byId(frame, 'global-rank')!.x).toBe(1584);
            expect(byId(frame, 'global-rank')!.y).toBe(before.rankY);
            expect(byId(frame, 'name')!.y).toBe(before.nameY);
            expect(byId(frame, 'name')!.x).toBe(526);
            if (before.shrink === 1) {
              // Whole, at its size, the country code after it where it was.
              expect(name.shrink).toBe(1);
              expect(byId(frame, 'country')!.x).toBeCloseTo(before.countryX, 1);
            } else {
              // Before, Hairline's name was already made smaller beside a six-digit rank; it is
              // no smaller now.
              expect(name.shrink).toBeGreaterThanOrEqual(before.shrink - 1e-9);
            }
          });
        }
      }

      for (const [countryAs, country] of COUNTRY) {
        it(`${where}, country ${countryAs}: a rank of seven digits and a name of 15 characters shrink to one share`, () => {
          const frame = draw(
            index,
            playerData(ONLINE, 'nightwhiskerpl', 1_234_567),
            measurer,
            countryAs,
          );
          const share = rankShare(frame);
          expect(share).toBeGreaterThanOrEqual(0.6);
          expect(share).toBeLessThan(1);
          const name = text(frame, 'name');
          expect(name.text).toBe('nightwhiskerpl');
          // Not squeezed: smaller in height as it is in width.
          if (name.shrink < 1) expect(name.shrinkBoth).toBe(true);
          expect(right(frame, 'name')).toBeLessThan(byId(frame, country)!.x);
          expect(byId(frame, country)!.x + byId(frame, country)!.node.width).toBeLessThan(
            rankLeft(frame),
          );
        });

        it(`${where}, country ${countryAs}: the widest name and rank are drawn whole, side by side`, () => {
          const frame = draw(index, playerData(ONLINE, WIDE_15, 9_999_999), measurer, countryAs);
          expect(rankShare(frame)).toBeGreaterThanOrEqual(0.6);
          expect(rankShare(frame)).toBeLessThan(1);
          const name = text(frame, 'name');
          expect(name.text).toBe(WIDE_15);
          expect(right(frame, 'name')).toBeLessThan(byId(frame, country)!.x);
          expect(byId(frame, country)!.x + byId(frame, country)!.node.width).toBeLessThan(
            rankLeft(frame),
          );
          if (measurerName === 'pessimistic') {
            // W is as wide as the estimate allows, so the name needs no shrinking; the test says
            // something only if the name fits.
            expect(right(frame, 'name')).toBeLessThan(rankLeft(frame));
          }
        });

        it(`${where}, country ${countryAs}: a name of 15 wide letters is more than its estimate says; it is made smaller evenly, so nothing overlaps`, () => {
          // The estimate takes the average letter of the look, a W is far above it: the share of the
          // rank is too high for this name, and the name makes up for it by shrinking to its room.
          for (const rank of [1_284, 123_456, 1_234_567]) {
            const frame = draw(index, playerData(ONLINE, WIDE_15, rank), measurer, countryAs);
            const name = text(frame, 'name');
            expect(name.text).toBe(WIDE_15);
            if (name.shrink < 1) expect(name.shrinkBoth).toBe(true);
            expect(right(frame, 'name')).toBeLessThan(byId(frame, country)!.x);
            expect(byId(frame, country)!.x + byId(frame, country)!.node.width).toBeLessThan(
              rankLeft(frame),
            );
          }
        });

        it(`${where}, country ${countryAs}: a name of 40 characters is made small, the rank is at 0.6, nothing overlaps`, () => {
          const frame = draw(
            index,
            playerData(ONLINE, 'W'.repeat(40), 9_999_999),
            measurer,
            countryAs,
          );
          expect(rankShare(frame)).toBeCloseTo(0.6, 9);
          const name = text(frame, 'name');
          expect(name.text).toBe('W'.repeat(40));
          expect(name.shrink).toBeLessThan(0.5);
          expect(name.shrinkBoth).toBe(true);
          expect(byId(frame, country)!.x + byId(frame, country)!.node.width).toBeLessThan(
            rankLeft(frame),
          );
        });
      }
    }
  });
});

describe('the name of the player card without the osu! API', () => {
  CARDS.forEach((manifest, index) => {
    for (const [measurerName, measurer] of MEASURERS) {
      const where = `${manifest.id} (${measurerName})`;
      const withMods = (acronyms: string[]): SceneData => ({
        ...playerData(OFFLINE, WIDE_15, null),
        play: { ...OFFLINE.play, mods: acronyms.map((acronym) => ({ acronym })) },
      });

      it(`${where}: with six chips a name of 15 characters is made smaller and stays clear of them`, () => {
        const frame = draw(index, withMods(['HD', 'DT', 'HR', 'FL', 'SD', 'NF']), measurer);
        const name = text(frame, 'off-name');
        expect(name.text).toBe(WIDE_15);
        if (measurerName === 'pessimistic') {
          expect(name.shrink).toBeLessThanOrEqual(1);
          expect(name.shrinkBoth === true || name.shrink === 1).toBe(true);
        }
        // The chips are right-aligned in the row at the banner's right edge: the name ends before
        // the left-most of them.
        const chips = [...frame, ...flat(frame)].filter((node) => node.id === 'mods-chip');
        expect(chips.length).toBeGreaterThan(0);
        const leftMost = Math.min(...chips.map((chip) => chip.x));
        expect(right(frame, 'off-name')).toBeLessThanOrEqual(leftMost + 1);
      });
    }
  });
});

describe('the flag on the player card', () => {
  CARDS.forEach((manifest, index) => {
    const { theme, tokens } = lookOfCard(manifest.id);
    const fonts = fontMeasurer(theme.fonts);
    for (const [measurerName, measurer] of [...MEASURERS, ['real fonts', fonts] as const]) {
      for (const [name, rank] of [
        ['Mochimochi', 1_234_567],
        [WIDE_15, 9_999_999],
      ] as const) {
        it(`${manifest.id} (${measurerName}), ${name}: stands clear of the global rank`, () => {
          const frame = draw(index, playerData(ONLINE, name, rank), measurer, 'flag');
          const flag = byId(frame, 'flag-unit')!;
          const rankLeft = rankLeftAt(frame, measurerName, tokens);
          expect(rankLeft - flag.x - flag.node.width).toBeGreaterThanOrEqual(20);
        });
      }
    }
  });
});

/** Every node of a frame, with the place it has in the frame. */
function flat(nodes: readonly FrameNode[], dx = 0, dy = 0): FrameNode[] {
  return nodes.flatMap((node) => {
    const at = { ...node, x: node.x + dx, y: node.y + dy } as FrameNode;
    return node.type === 'group' ? [at, ...flat(node.children, at.x, at.y)] : [at];
  });
}
