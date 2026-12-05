/**
 * The score column of the four sets' leaderboards (Arc, Block, Hairline and Arcade) is a row's
 * total score whatever the board is sorted by: sorted by pp, a row's `score` is its pp, and the
 * column must not show that as millions.
 */
import { describe, expect, it } from 'vitest';
import { ARC_TOKENS } from '../src/style-packs/builtin/sets/arc.ts';
import { ARCADE_TOKENS } from '../src/style-packs/builtin/sets/arcade.ts';
import { BLOCK_TOKENS } from '../src/style-packs/builtin/sets/block.ts';
import { HAIRLINE_TOKENS } from '../src/style-packs/builtin/sets/hairline.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import { FORMAT_VERSION_2 } from '../src/style-packs/types.ts';
import { setDrawing, state } from './set-pack-draw.ts';

/** Every text node `id` among `nodes` and the groups under them. */
function texts(nodes: readonly FrameNode[], id: string): string[] {
  return nodes.flatMap((node) => [
    ...(node.id === id && node.type === 'text' ? [(node as TextFrame).text] : []),
    ...(node.type === 'group' ? texts(node.children, id) : []),
  ]);
}

/** A row sorted by pp: its `score` is its pp, its total is what the column shows. */
function row(rank: number, total: number | null): Item {
  return {
    rank,
    'rank.text': String(rank),
    name: `Rival ${rank}`,
    avatar: null,
    pp: 600 - rank,
    score: 600 - rank,
    'score.total': total,
    accuracy: 0.97,
    'combo.max': 900,
    'count.miss': 0,
    mods: 'HD',
    grade: 'A',
    'grade.colour': colourOfHex('#6fdc8c'),
    'accuracy.text': '97.00',
    live: false,
  };
}

describe.each([
  ['Arc', ARC_TOKENS],
  ['Block', BLOCK_TOKENS],
  ['Hairline', HAIRLINE_TOKENS],
  ['Arcade', ARCADE_TOKENS],
])('the %s leaderboard', (_name, tokens) => {
  const { draw, pack } = setDrawing(tokens);
  const board = (rows: Item[], order: 'pp' | 'score') =>
    draw(
      'leaderboard',
      state('normal', { values: { 'leaderboard.rows': rows, 'leaderboard.order': order } }),
    );

  it('writes a row’s total score in millions when sorted by pp', () => {
    const rows = [row(1, 7_654_321), row(2, 1_234_567), row(3, null)];
    expect(texts(board(rows, 'pp'), 'score')).toEqual(['7.7M', '1.2M', '—']);
  });

  it('writes the same when sorted by score', () => {
    const rows = [row(1, 7_654_321), row(2, 1_234_567)].map((one) => ({
      ...one,
      score: one['score.total'] as number,
    }));
    expect(texts(board(rows, 'score'), 'score')).toEqual(['7.7M', '1.2M']);
  });

  it('is a pack of a format version that has the total score', () => {
    expect(pack('leaderboard').formatVersion).toBeGreaterThanOrEqual(FORMAT_VERSION_2);
  });
});
