/**
 * The texts of a leaderboard row at their widest values, in every set, in the box the built-in
 * layout presets give the leaderboard and with the widths of the shipped fonts.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { LAYOUT_BOXES } from '../src/style-packs/builtin/sets/geometry.ts';
import { setManifests } from '../src/style-packs/builtin/sets/index.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import { CHECKED_SETS, frameIn } from './set-pack-states.ts';

type CheckedSet = (typeof CHECKED_SETS)[number];

const BOX = { width: LAYOUT_BOXES.leaderboard.width, height: LAYOUT_BOXES.leaderboard.height };
const ROWS = 8;

interface RowValues {
  readonly name?: string;
  readonly pp?: number;
  readonly misses: number;
  readonly combo: number;
  readonly mods?: string;
}

const MISSES = [0, 8, 88, 888, 8888];
const COMBOS = [8, 88, 888, 8888, 88_888];
const MODS = ['', 'HDHRDT'];

function rowOf(values: RowValues, index: number): Item {
  return {
    rank: index + 1,
    'rank.text': String(index + 1),
    name: values.name ?? 'Player',
    avatar: null,
    pp: values.pp ?? 888,
    score: 99_912_345,
    'score.total': 99_912_345,
    accuracy: 0.9888,
    'combo.max': values.combo,
    'count.miss': values.misses,
    mods: values.mods ?? '',
    grade: 'SS',
    'grade.colour': colourOfHex('#f1c94a')!,
    'accuracy.text': '98.88',
    live: index === 3,
  };
}

function drawRows({ tokens, theme }: CheckedSet, rows: readonly RowValues[], pictures = true) {
  const manifest = setManifests(tokens).find((entry) => entry.type === 'leaderboard')!;
  const measurer = fontMeasurer(theme.fonts);
  const params: Record<string, Value> = { rows: ROWS, avatars: pictures };
  // The gap the built-in preset of this set gives its rows.
  if (tokens.id === 'arc') params.modsGap = 13;
  const items = rows.map(rowOf);
  const frame = frameIn(
    manifest,
    {
      name: 'rows',
      box: BOX,
      measurer,
      params,
      values: { 'leaderboard.rows': items, 'leaderboard.order': 'pp', pp: items[3]?.pp ?? null },
    },
    theme,
  );
  return { frame, report: checkTextBoxes(frame, BOX, measurer, theme.fonts) };
}

/** What overlaps or leaves its box among `rows`; how far a text is squeezed is not looked at. */
function problems(set: CheckedSet, rows: readonly RowValues[]): string[] {
  const found = new Set<string>();
  for (const pictures of [true, false]) {
    for (let from = 0; from < rows.length; from += ROWS) {
      const { report } = drawRows(set, rows.slice(from, from + ROWS), pictures);
      for (const one of report.violations) {
        if (one.rule !== 'squashed')
          found.add(`${one.rule} ${one.a} ${one.b ?? ''}: ${one.detail}`);
      }
    }
  }
  return [...found];
}

/** Every text `id` of a frame, in drawing order. */
function texts(nodes: readonly FrameNode[], id: string): TextFrame[] {
  return nodes.flatMap((node) => {
    if (node.type === 'group') return texts(node.children, id);
    return node.type === 'text' && node.id === id ? [node] : [];
  });
}

describe('the numbers of a leaderboard row', () => {
  for (const set of CHECKED_SETS) {
    it(`do not run into each other beside many misses, in the ${set.tokens.id} set`, () => {
      const rows = MODS.flatMap((mods) =>
        MISSES.flatMap((misses) => COMBOS.map((combo) => ({ misses, combo, mods }))),
      );
      expect(problems(set, rows)).toEqual([]);
    });
  }

  for (const set of CHECKED_SETS) {
    const { shape } = set.tokens.leaderboard;
    if (!('comboGives' in shape)) continue;
    it(`moves the combo only from a hundred misses on, in the ${set.tokens.id} set`, () => {
      const { frame } = drawRows(
        set,
        [0, 8, 99, 100, 999, 1000].map((misses) => ({ misses, combo: 888 })),
      );
      const places = texts(frame, 'combo').map((combo) => combo.x);
      expect(places).toHaveLength(6);
      const moved = places.map((x) => Math.round(places[0]! - x));
      const { hundreds, thousands } = shape.comboGives;
      expect(moved).toEqual([0, 0, 0, hundreds, hundreds, thousands]);
      const scores = texts(frame, 'score').map((score) => score.textWidth);
      expect(new Set(scores).size).toBe(1);
    });
  }
});
