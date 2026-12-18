/**
 * The leaderboard in the box the built-in layout presets give it (316 by 424 at 1.06 times the
 * natural size, so that its columns are laid out across 298.1 px and end at x 316): where each
 * set puts its columns, that nothing runs together, and how the box's width is read: the least
 * width a board is laid out across, the 2 % that a board taller than its natural height may be
 * squeezed by, and the boxes of older clips, which are left as they were.
 */
import { describe, expect, it } from 'vitest';
import { LAYOUT_BOXES, SET_BOXES } from '../src/style-packs/builtin/sets/geometry.ts';
import type { SetTokens } from '../src/style-packs/builtin/sets/token-types.ts';
import type { FrameNode, GroupFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import { find, setDrawing, state } from './set-pack-draw.ts';
import { strays } from '../src/style-folders/shape-bounds.ts';
import { CHECKED_SETS, PACK_STATES, appliesTo, frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

const BOARD = LAYOUT_BOXES.leaderboard;

/** Where a node's own point (x, y) lies in the frame's root, going up through its groups. */
function absolute(
  nodes: readonly FrameNode[],
  id: string,
  trail: readonly GroupFrame[] = [],
): { x: number; y: number; scale: number; node: FrameNode } | undefined {
  for (const node of nodes) {
    if (node.id === id) {
      let x = node.x;
      let y = node.y;
      let scale = 1;
      for (const group of [...trail].reverse()) {
        x = group.x + group.originX + (x - group.originX) * group.scaleX;
        y = group.y + group.originY + (y - group.originY) * group.scaleY;
        scale *= group.scaleX;
      }
      return { x, y, scale, node };
    }
    if (node.type === 'group') {
      const found = absolute(node.children, id, [...trail, node]);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

/** A sample row, with `over` set over it. */
function sampleRow(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    rank: 1,
    'rank.text': '1',
    name: 'Alder',
    avatar: null,
    pp: 1499,
    score: 99_900_000,
    'score.total': 99_900_000,
    accuracy: 1,
    'combo.max': 1548,
    'count.miss': 0,
    mods: 'HD',
    grade: 'S',
    'grade.colour': colourOfHex('#f1c94a')!,
    'accuracy.text': '100.00',
    live: false,
    ...over,
  };
}

/** The board drawn in `box` with two rows and `params`; the frame's root. */
function board(
  tokens: SetTokens,
  box: { width: number; height: number },
  over: Record<string, unknown> = {},
  params: Record<string, number | boolean | string> = {},
  measurer?: typeof PESSIMISTIC_MEASURER,
): FrameNode[] {
  const { pack } = setDrawing(tokens);
  const rows = [sampleRow(over), sampleRow({ ...over, rank: 2, 'rank.text': '2', name: 'Birch' })];
  return frameIn(
    pack('leaderboard'),
    state('normal', {
      box,
      params,
      ...(measurer === undefined ? {} : { measurer }),
      values: { 'leaderboard.rows': rows as never },
    }),
    tokens.theme,
  );
}

/** The numbers of the design at 316 by 424, in px of the 1080p frame (the table of the layout). */
const DESIGN_316 = {
  arc: { pitch: 49.8, ppRight: 268, mods: [282, 316], room: 105 },
  block: { pitch: 48.8, ppRight: 261, mods: [267, 305], room: 100 },
  hairline: { pitch: 48.8, ppRight: 263, mods: [282, 316], room: 134 },
  arcade: { pitch: 48.8, ppRight: 307, mods: [212, 257], room: 146 },
  riso: { pitch: 48.8, ppRight: 267, mods: [276, 310], room: 114 },
  visor: { pitch: 48.8, ppRight: 250.3, mods: [300, 312], room: 134 },
  facet: { pitch: 48.8, ppRight: 261, mods: [267, 305], room: 100 },
} as const;

/** The options a built-in preset gives a leaderboard of the set. */
function presetParams(tokens: SetTokens): Record<string, number> {
  return tokens.id === 'arc' ? { modsGap: 13 } : {};
}

describe('the leaderboard in the layout presets’ box', () => {
  for (const { tokens } of CHECKED_SETS) {
    const want = DESIGN_316[tokens.id as keyof typeof DESIGN_316];
    const root = (): FrameNode[] => board(tokens, BOARD, {}, presetParams(tokens));

    it(`${tokens.id}: is drawn at 1.06 times its size, across 298.1 px, ending at the box's edge`, () => {
      const [fit] = root() as [GroupFrame];
      expect(fit.scaleX).toBeCloseTo(424 / 400, 12);
      const across = find<GroupFrame>(fit.children, 'board')!.width;
      expect(across).toBeCloseTo(316 / 1.06, 9);
      expect(across * fit.scaleX).toBeCloseTo(316, 6);
    });

    it(`${tokens.id}: has rows about ${want.pitch} px apart`, () => {
      const tree = root();
      const rows = find<GroupFrame>(tree, 'rows')!.children as GroupFrame[];
      const scale = (tree[0] as GroupFrame).scaleX;
      expect(Math.abs((rows[1]!.y - rows[0]!.y) * scale - want.pitch)).toBeLessThan(0.1);
    });

    it(`${tokens.id}: puts the pp's right edge at x ${want.ppRight}`, () => {
      const pp = absolute(root(), 'pp')!;
      expect(Math.abs(pp.x - want.ppRight)).toBeLessThan(1);
    });

    it(`${tokens.id}: puts the mods at x ${want.mods[0]}–${want.mods[1]}`, () => {
      const mods = absolute(root(), 'mods')!;
      const node = mods.node;
      const width = node.type === 'text' ? node.textWidth * mods.scale : node.width * mods.scale;
      const left = node.type === 'text' && node.align === 'right' ? mods.x - width : mods.x;
      // A written mod column (Hairline's) is right-aligned in its column, so it starts at or after
      // the column's left edge; a plate fills its column.
      if (node.type === 'text') expect(left).toBeGreaterThanOrEqual(want.mods[0] - 1.1);
      else expect(Math.abs(left - want.mods[0])).toBeLessThan(1.1);
      expect(Math.abs(left + width - want.mods[1])).toBeLessThan(1.1);
      // Never past the box.
      expect(left + width).toBeLessThanOrEqual(316 + 0.5);
    });

    it(`${tokens.id}: gives a name of fifteen wide letters about ${want.room} px, clear of the pp and the mods`, () => {
      const tree = board(
        tokens,
        BOARD,
        { name: 'WWWWWWWWWWWWWWW', mods: 'HDDT' },
        presetParams(tokens),
        PESSIMISTIC_MEASURER,
      );
      const name = absolute(tree, 'name')!;
      const frame = name.node as TextFrame;
      const width = frame.textWidth * name.scale;
      expect(width).toBeGreaterThanOrEqual(want.room - 1.2);
      expect(frame.shrink).toBeGreaterThanOrEqual(0.4);
      const pp = absolute(tree, 'pp')!;
      const ppWidth = (pp.node as TextFrame).textWidth * pp.scale;
      expect(name.x + width).toBeLessThan(pp.x - ppWidth);
      if (tokens.id === 'arcade') expect(width).toBeGreaterThanOrEqual(140);
    });
  }
});

describe('the width the board is laid out across', () => {
  const across = (tokens: SetTokens, box: { width: number; height: number }): number => {
    const [fit] = board(tokens, box) as [GroupFrame];
    return find<GroupFrame>(fit.children, 'board')!.width;
  };
  const natural = SET_BOXES.leaderboard;

  for (const { tokens } of CHECKED_SETS) {
    it(`${tokens.id}: keeps 304 for a box at or below the natural height, whatever its width`, () => {
      for (const width of [280, 304, 340]) {
        expect(across(tokens, { width, height: natural.height }), String(width)).toBe(
          Math.max(304, width),
        );
      }
      expect(across(tokens, { width: 250, height: 380 })).toBe(304);
    });

    it(`${tokens.id}: squeezes a box above the natural height to 304 over its scale, never below 298`, () => {
      // 316 by 424: 316 / 1.06 = 298.1.
      expect(across(tokens, { width: 316, height: 424 })).toBeCloseTo(298.113, 3);
      // 304 by 424: 304 / 1.06 is 286.8, held at 298.
      expect(across(tokens, { width: 304, height: 424 })).toBe(298);
      // Between: 304 / 1.01 = 301, the floor does not come in.
      expect(across(tokens, { width: 304, height: 404 })).toBeCloseTo(304 / 1.01, 9);
      // A box that is wide enough is laid out across its own width.
      expect(across(tokens, { width: 400, height: 424 })).toBeCloseTo(400 / 1.06, 9);
    });

    it(`${tokens.id}: changes continuously where the height passes 400`, () => {
      const below = across(tokens, { width: 304, height: 400 });
      const above = across(tokens, { width: 304, height: 400.4 });
      expect(Math.abs(above - below)).toBeLessThan(1);
    });

    it(`${tokens.id}: does not squeeze the strain graph or the keys`, () => {
      const { pack } = setDrawing(tokens);
      for (const [type, find_] of [
        ['strainGraph', 'known'],
        ['keys', 'row-1'],
      ] as const) {
        const nat = SET_BOXES[type];
        const [fit] = frameIn(
          pack(type),
          state('normal', { box: { width: nat.width - 20, height: nat.height * 1.2 } }),
          tokens.theme,
        ) as [GroupFrame];
        // Held at the natural width, whatever the scale.
        expect(find<GroupFrame>(fit.children, find_)!.width).toBe(nat.width);
      }
    });
  }
});

/** Every text of a frame's size, sorted: what the type of a block is, whatever its box. */
function textSizes(nodes: readonly FrameNode[]): number[] {
  return nodes
    .flatMap((node): number[] =>
      node.type === 'group' ? textSizes(node.children) : node.type === 'text' ? [node.size] : [],
    )
    .sort((a, b) => a - b);
}

describe('the side blocks in the layout presets’ boxes', () => {
  for (const { tokens } of CHECKED_SETS) {
    const { pack } = setDrawing(tokens);
    for (const type of ['strainGraph', 'keys'] as const) {
      const box = LAYOUT_BOXES[type];
      const natural = SET_BOXES[type];
      it(`${tokens.id} ${type}: is as wide as the layout box, with its text at the size it has in the natural box`, () => {
        const wide = frameIn(pack(type), state('normal', { box }), tokens.theme);
        const small = frameIn(pack(type), state('normal', { box: natural }), tokens.theme);
        const [fit] = wide as [GroupFrame];
        expect(fit.scaleX).toBe(1);
        expect(textSizes(fit.children)).toEqual(textSizes((small as [GroupFrame])[0].children));
        expect(box.width).toBeGreaterThan(natural.width);
        expect(box.height).toBe(natural.height);
      });
    }

    for (const type of ['strainGraph', 'leaderboard', 'keys'] as const) {
      it(`${tokens.id} ${type}: draws nothing outside the layout box in any state`, () => {
        const box = LAYOUT_BOXES[type];
        const manifest = pack(type);
        const params = presetParams(tokens);
        for (const entry of PACK_STATES.filter((candidate) => appliesTo(manifest, candidate))) {
          const at: PackState = {
            ...entry,
            box,
            params: { ...entry.params, ...(type === 'leaderboard' ? params : {}) },
          };
          expect(strays(box, frameIn(manifest, at, tokens.theme)), entry.name).toEqual([]);
        }
      });
    }
  }

  it('keeps every box of the layout presets out of the playfield', () => {
    // The playfield is x 384–1536, y 126–990 where a layout does not move it.
    for (const [type, box] of Object.entries(LAYOUT_BOXES)) {
      if (!['strainGraph', 'leaderboard', 'keys'].includes(type)) continue;
      expect(box.x + box.width <= 384 || box.x >= 1536, type).toBe(true);
    }
  });
});

describe('the Arc leaderboard’s Mods gap in the layout presets’ box', () => {
  const arc = CHECKED_SETS.find(({ tokens }) => tokens.id === 'arc')!.tokens;

  for (const gap of [0, 4, 13, 20]) {
    it(`leaves ${gap} px (scaled) between the pp and the mods, and the name clear of the pp`, () => {
      const tree = board(
        arc,
        BOARD,
        { name: 'WWWWWWWWWWWWWWW', mods: 'HDDT' },
        { modsGap: gap },
        PESSIMISTIC_MEASURER,
      );
      const scale = (tree[0] as GroupFrame).scaleX;
      const pp = absolute(tree, 'pp')!;
      const mods = absolute(tree, 'mods')!;
      // The mods column does not move; the pp column keeps `gap` between them.
      expect(mods.x + (mods.node as GroupFrame).width * mods.scale).toBeCloseTo(316, 6);
      expect(mods.x - pp.x).toBeCloseTo(gap * scale, 6);
      const name = absolute(tree, 'name')!;
      const ppWidth = (pp.node as TextFrame).textWidth * pp.scale;
      expect(name.x + (name.node as TextFrame).textWidth * name.scale).toBeLessThan(pp.x - ppWidth);
      expect((name.node as TextFrame).shrink).toBeGreaterThanOrEqual(0.4);
    });
  }

  it('moves the combo and the misses with the pp', () => {
    const at = (gap: number) => {
      const tree = board(arc, BOARD, { 'count.miss': 3 }, { modsGap: gap });
      return ['combo', 'misses', 'accuracy'].map((id) => absolute(tree, id)!.x);
    };
    const [a, b] = [at(4), at(13)];
    for (const index of [0, 1, 2]) {
      expect(a[index]! - b[index]!, String(index)).toBeCloseTo(9 * 1.06, 6);
    }
  });
});
