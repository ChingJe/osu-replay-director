/**
 * The name and the global rank of the player card share a row and one share: when the two together
 * are wider than their row the rank is drawn smaller (not below 0.6) and the name smaller by what
 * is left, never cut and never squeezed in width alone; the name of the card without the osu! API
 * has the room the mods' chips leave.
 */
import { describe, expect, it } from 'vitest';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';
import { CHECKED_LOOKS, OFFLINE, ONLINE, byId, cardFrame } from './card-fixtures.ts';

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

function draw(index: number, data: SceneData, measurer: TextMeasurer): FrameNode[] {
  const manifest = CARDS[index]!;
  const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
  return cardFrame(manifest, data, {}, manifest.scene!.settle!, theme, measurer);
}

const text = (frame: FrameNode[], id: string): TextFrame => byId(frame, id)!.node as TextFrame;
const left = (frame: FrameNode[], id: string): number => {
  const found = byId(frame, id)!;
  const node = found.node as TextFrame;
  return node.align === 'right' ? found.x - node.textWidth : found.x;
};
const right = (frame: FrameNode[], id: string): number =>
  left(frame, id) + text(frame, id).textWidth;

describe('the name and the rank of the player card', () => {
  CARDS.forEach((manifest, index) => {
    const tokens = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!.tokens;
    for (const [measurerName, measurer] of MEASURERS) {
      const where = `${manifest.id} (${measurerName})`;
      const rankShare = (frame: FrameNode[]): number =>
        text(frame, 'global-rank').size / tokens.sizes.rank;

      // The estimates of a name of ten characters and a rank together fit the row, so nothing is
      // shrunk: for four digits in every look, and for six in the three whose figures are not as
      // wide as Hairline's (84 and 112 px, wide serif digits: ten characters and five digits
      // already take more than the row).
      const ranks = tokens.id === 'hairline' ? [1_284] : [1_284, 123_456];
      it(`${where}: a rank of ${ranks.at(-1)} and a name of ten characters stand as they did`, () => {
        const frame = draw(index, playerData(ONLINE, 'abcdefghij', ranks.at(-1)!), measurer);
        expect(rankShare(frame)).toBe(1);
        expect(text(frame, 'global-rank').text).toBe(
          ranks.at(-1) === 1_284 ? '#1,284' : '#123,456',
        );
        expect(byId(frame, 'global-rank')!.x).toBe(1584);
        const name = text(frame, 'name');
        expect(name.size).toBe(tokens.sizes.name);
        expect(name.text).toBe('abcdefghij');
        expect(byId(frame, 'name')!.x).toBe(526);
        // The fixed-width font is narrower than the estimate; the wide one fills the room.
        if (measurerName === 'fixed-width') expect(name.shrink).toBe(1);
        else expect(name.shrink).toBeGreaterThan(0.9);
      });

      it(`${where}: a rank of seven digits and a name of 15 characters shrink to one share`, () => {
        const frame = draw(index, playerData(ONLINE, 'nightwhiskerpl', 1_234_567), measurer);
        const share = rankShare(frame);
        expect(share).toBeGreaterThanOrEqual(0.6);
        expect(share).toBeLessThan(1);
        const name = text(frame, 'name');
        expect(name.text).toBe('nightwhiskerpl');
        // Not squeezed: smaller in height as it is in width.
        if (name.shrink < 1) expect(name.shrinkBoth).toBe(true);
        expect(right(frame, 'name')).toBeLessThan(byId(frame, 'country')!.x);
        expect(byId(frame, 'country')!.x + byId(frame, 'country')!.node.width).toBeLessThan(
          left(frame, 'global-rank'),
        );
      });

      it(`${where}: the widest name and rank are drawn whole, side by side`, () => {
        const frame = draw(index, playerData(ONLINE, WIDE_15, 9_999_999), measurer);
        expect(rankShare(frame)).toBeGreaterThanOrEqual(0.6);
        expect(rankShare(frame)).toBeLessThan(1);
        const name = text(frame, 'name');
        expect(name.text).toBe(WIDE_15);
        expect(right(frame, 'name')).toBeLessThan(byId(frame, 'country')!.x);
        expect(byId(frame, 'country')!.x + byId(frame, 'country')!.node.width).toBeLessThan(
          left(frame, 'global-rank'),
        );
        if (measurerName === 'pessimistic') {
          // W is as wide as the estimate allows, so the name needs no shrinking; the test says
          // something only if the name fits.
          expect(right(frame, 'name')).toBeLessThan(left(frame, 'global-rank'));
        }
      });

      it(`${where}: a name of 40 characters is made small, the rank is at 0.6, nothing overlaps`, () => {
        const frame = draw(index, playerData(ONLINE, 'W'.repeat(40), 9_999_999), measurer);
        expect(rankShare(frame)).toBeCloseTo(0.6, 9);
        const name = text(frame, 'name');
        expect(name.text).toBe('W'.repeat(40));
        expect(name.shrink).toBeLessThan(0.5);
        expect(name.shrinkBoth).toBe(true);
        expect(byId(frame, 'country')!.x + byId(frame, 'country')!.node.width).toBeLessThan(
          left(frame, 'global-rank'),
        );
      });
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

/** Every node of a frame, with the place it has in the frame. */
function flat(nodes: readonly FrameNode[], dx = 0, dy = 0): FrameNode[] {
  return nodes.flatMap((node) => {
    const at = { ...node, x: node.x + dx, y: node.y + dy } as FrameNode;
    return node.type === 'group' ? [at, ...flat(node.children, at.x, at.y)] : [at];
  });
}
