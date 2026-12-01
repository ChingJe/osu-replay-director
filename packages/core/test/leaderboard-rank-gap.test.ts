/**
 * The rank of a built-in leaderboard keeps a gap before the name for a rank of three digits, in
 * the first rows and in the window that follows the play alike, while a rank of one or two digits
 * is drawn as it was (never squeezed). The glyphs are measured by a stand-in that is as wide as a
 * wide digit, so the check is of the room the styles give, not of a font: the widths of the
 * shipped fonts against these rooms are measured by the end-to-end check of the rank widths.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { following, setDrawing, state } from './set-pack-draw.ts';
import { CHECKED_SETS, frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

/** The least gap, in pixels, between a rank of three digits and what stands after it. */
const MIN_GAP = 6;

/** A digit is 0.62 em wide, as the widest of the shipped fonts' bold digits nearly are. */
const WIDE: TextMeasurer = {
  measure: (run) => {
    const width = [...run.text].length * 0.62 * run.size;
    return {
      width,
      ascent: run.size * 0.8,
      descent: run.size * 0.2,
      capHeight: run.size * 0.7,
      leftBearing: 0,
      rightBearing: 0,
      lines: [width],
      lineHeight: run.size,
    };
  },
};

/** A text frame with its left and right edge in the coordinates of the drawing (groups at scale 1). */
interface Placed {
  readonly frame: TextFrame;
  readonly left: number;
  readonly right: number;
}

/**
 * Every text `id` among `nodes` and the groups under them, in drawing order, each with where it
 * stands (the last is the play's row, which is drawn last).
 */
function placedAll(nodes: readonly FrameNode[], id: string, offset = 0): Placed[] {
  return nodes.flatMap((node): Placed[] => {
    if (node.type === 'group') return placedAll(node.children, id, offset + node.x);
    if (node.type !== 'text' || node.id !== id) return [];
    const x = offset + node.x;
    const width = node.textWidth;
    const left = node.align === 'center' ? x - width / 2 : node.align === 'right' ? x - width : x;
    return [{ frame: node, left, right: left + width }];
  });
}

/** The text `id` of the play's row: the last one drawn. */
const placed = (nodes: readonly FrameNode[], id: string): Placed | undefined =>
  placedAll(nodes, id).at(-1);

/** What each built-in style puts after its rank, and what the rank has to stay clear of. */
interface Target {
  readonly name: string;
  readonly draw: (at: PackState) => FrameNode[];
  /** Options that leave no picture between the rank and the name. */
  readonly params: Record<string, boolean>;
  /** The rank stands in a ring (the Arcade set): its gap is to the ring, not to the name. */
  readonly ring?: { readonly inner: number };
}

const builtin = (name: string): Target => {
  const manifest = BUILTIN_PACKS.find(
    (entry) => entry.manifest.id === `builtin:leaderboard.${name}`,
  )!.manifest;
  return {
    name,
    draw: (at) => frameIn(manifest, at, CLASSIC_THEME),
    params: { avatar: false },
  };
};

const sets = CHECKED_SETS.map(({ tokens }): Target => {
  const { draw } = setDrawing(tokens);
  const shape = tokens.leaderboard.shape;
  return {
    name: tokens.id,
    draw: (at) => draw('leaderboard', at),
    params: { avatars: false },
    ...(shape.kind === 'slabs' ? { ring: { inner: shape.rank.side / 2 - shape.rank.ring } } : {}),
  };
});

const TARGETS = [builtin('classic'), builtin('compact'), builtin('avatar'), ...sets];

/** The first rows with the play at the place after `known` scores. */
const top = (target: Target, count: number, place: number): PackState => {
  const at = following(count, place, { measurer: WIDE, params: target.params });
  return state('normal', {
    ...at,
    params: { ...at.params, listMode: 'top', rows: 10 },
  });
};

const follow = (target: Target, count: number, place: number): PackState =>
  following(count, place, { measurer: WIDE, params: target.params });

describe.each(TARGETS)('the rank of the $name leaderboard', (target) => {
  const lists = [
    { list: 'first rows', rank: 'rank', name: 'name', at: top },
    { list: 'window', rank: 'rank-follow', name: 'name-follow', at: follow },
  ] as const;

  it.each(lists)('keeps a gap before the name for three digits in the $list', (list) => {
    // The play at place 101, below a hundred scores: its row has a rank of three digits, and so
    // has the row of the last score (100).
    const nodes = target.draw(list.at(target, 100, 100));
    const rank = placed(nodes, list.rank);
    const name = placed(nodes, list.name);
    expect(rank, 'the rank').toBeDefined();
    expect(rank!.frame.text.replace('#', '').length).toBeGreaterThanOrEqual(3);
    if (target.ring === undefined) {
      expect(name!.left - rank!.right).toBeGreaterThanOrEqual(MIN_GAP - 1e-6);
    } else {
      // The text must lie inside the ring, which is round: its corner is the far point.
      const half = Math.hypot(rank!.frame.textWidth / 2, (0.72 * rank!.frame.size) / 2);
      expect(half).toBeLessThanOrEqual(target.ring.inner - 1);
    }
  });

  it.each(lists)('does not squeeze a rank of two digits in the $list', (list) => {
    const nodes = target.draw(list.at(target, 40, 25));
    const rank = placed(nodes, list.rank)!;
    expect(rank.frame.text.replace('#', '')).toHaveLength(2);
    expect(rank.frame.shrink).toBe(1);
  });

  it.each(lists)('squeezes a rank of three digits and only that in the $list', (list) => {
    const rank = placed(target.draw(list.at(target, 100, 100)), list.rank)!;
    expect(rank.frame.shrink).toBeLessThan(1);
  });
});
