/**
 * The texts of a leaderboard row at their widest values, in every set, in the box the built-in
 * layout presets give the leaderboard and with the widths of the shipped fonts.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { LAYOUT_BOXES, SET_BOXES } from '../src/style-packs/builtin/sets/geometry.ts';
import { setManifests } from '../src/style-packs/builtin/sets/index.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import { CHECKED_SETS, frameIn } from './set-pack-states.ts';

type CheckedSet = (typeof CHECKED_SETS)[number];

const BOX = { width: LAYOUT_BOXES.leaderboard.width, height: LAYOUT_BOXES.leaderboard.height };
const ROWS = 8;
/** The row of the play, whose name has a fixed room. */
const LIVE_ROW = 3;

interface RowValues {
  readonly name?: string;
  readonly pp?: number | null;
  readonly misses?: number;
  readonly combo?: number;
  readonly mods?: string;
}

const MISSES = [0, 8, 88, 888, 8888];
const COMBOS = [8, 88, 888, 8888, 88_888];
const MODS = ['', 'HDHRDT'];
/** How small the score gets at its smallest beside many misses and a long combo; 1 elsewhere. */
const SMALLEST_SCORE: Readonly<Record<string, number>> = {
  arc: 0.52,
  block: 0.63,
  facet: 0.31,
  hairline: 0.79,
};
/** Fifteen of the widest letters, and fifteen full-width ones. */
const WIDE_NAMES = ['WWWWWWWWWWWWWWW', 'MMMMMMMMMMMMMMM', '夜明けの空に架かる虹の橋を渡っ'];
const PP = [8, 88, 888, 8888];

/**
 * Measures as the program does: a digit of a tabular text is as wide as a zero. The shipped fonts
 * have no full-width letters: a system font draws them, as wide as their size.
 */
function measurerOf(fonts: Parameters<typeof fontMeasurer>[0]): TextMeasurer {
  const shipped = fontMeasurer(fonts);
  return {
    measure: (run) => {
      const text = run.tabular === true ? run.text.replace(/[0-9]/g, '0') : run.text;
      const own = shipped.measure({ ...run, text });
      if (!/[\u3040-\u9fff]/u.test(run.text)) return own;
      const width = [...run.text].length * (run.size + run.letterSpacing);
      return { ...own, width: width + run.shadowDistance, lines: [width] };
    },
  };
}

function rowOf(values: RowValues, index: number): Item {
  return {
    rank: index + 1,
    'rank.text': String(index + 1),
    name: values.name ?? 'Player',
    avatar: null,
    pp: values.pp === undefined ? 888 : values.pp,
    score: 99_912_345,
    'score.total': 99_912_345,
    accuracy: 0.9888,
    'combo.max': values.combo ?? 888,
    'count.miss': values.misses ?? 0,
    mods: values.mods ?? '',
    grade: 'SS',
    'grade.colour': colourOfHex('#f1c94a')!,
    'accuracy.text': '98.88',
    live: index === LIVE_ROW,
  };
}

function drawRows({ tokens, theme }: CheckedSet, rows: readonly RowValues[], pictures = true) {
  const manifest = setManifests(tokens).find((entry) => entry.type === 'leaderboard')!;
  const measurer = measurerOf(theme.fonts);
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
      values: {
        'leaderboard.rows': items,
        'leaderboard.order': 'pp',
        pp: items[LIVE_ROW]?.pp ?? null,
      },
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

/** How small each score is drawn: its own squeeze, and that of the line it stands in. */
function scoreScales(nodes: readonly FrameNode[], line = 1): number[] {
  return nodes.flatMap((node) => {
    if (node.type === 'group')
      return scoreScales(node.children, node.id === 'details' ? node.scaleX : 1);
    return node.type === 'text' && node.id === 'score' ? [node.shrink * line] : [];
  });
}

describe('the numbers of a leaderboard row', () => {
  for (const set of CHECKED_SETS) {
    const rows = MODS.flatMap((mods) =>
      MISSES.flatMap((misses) => COMBOS.map((combo) => ({ misses, combo, mods }))),
    );
    it(`do not run into each other beside many misses, a squeezed score aside, in the ${set.tokens.id} set`, () => {
      expect(problems(set, rows)).toEqual([]);
    });

    it(`squeeze the score no further than known, in the ${set.tokens.id} set`, () => {
      const scales = rows.flatMap((_, from) =>
        from % ROWS === 0 ? scoreScales(drawRows(set, rows.slice(from, from + ROWS)).frame) : [],
      );
      expect(scales).toHaveLength(rows.length);
      expect(Math.min(...scales)).toBeCloseTo(SMALLEST_SCORE[set.tokens.id] ?? 1, 2);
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
      const scores = texts(frame, 'score').map((score) => score.shrink);
      expect(scores.slice(0, 3)).toEqual([1, 1, 1]);
    });
  }

  for (const set of CHECKED_SETS) {
    it(`write the score, the combo and up to 99 misses at full size, in the ${set.tokens.id} set`, () => {
      const rows = [0, 1, 9, 12].flatMap((misses) =>
        [888, 2888].map((combo) => ({ misses, combo })),
      );
      const { frame } = drawRows(set, rows);
      const least = set.tokens.id === 'hairline' ? 0.9 : 1;
      for (const scale of scoreScales(frame)) expect(scale).toBeGreaterThanOrEqual(least);
      for (const combo of texts(frame, 'combo')) expect(combo.shrink).toBe(1);
    });
  }
});

describe('the mods of a leaderboard row', () => {
  for (const set of CHECKED_SETS) {
    it(`write three mods whole, in the ${set.tokens.id} set`, () => {
      const { frame } = drawRows(set, [{ mods: 'HDHRDT' }]);
      const written = [...texts(frame, 'mods-text'), ...texts(frame, 'mods')];
      expect(written.map((mods) => mods.text)).toEqual(['HDHRDT']);
    });
  }
});

describe("the name of the play's row", () => {
  /** The pp of a play that passes 10, 100 and 1,000 and falls again before its end. */
  const PLAY = [null, 0, 9.4, 10, 99.4, 100, 640, 999.4, 1000, 1234.5, 980];

  /** How wide the names are of a board whose fourth row is the play and whose sixth is a rival. */
  function nameWidths(set: CheckedSet, live: number | null, rival: number): number[] {
    const rows = [8, 88, 888, live, 8888, rival].map((pp) => ({ name: WIDE_NAMES[2]!, pp }));
    const { frame, report } = drawRows(set, rows);
    expect(report.violations.filter((one) => one.rule !== 'squashed')).toEqual([]);
    return texts(frame, 'name').map((name) => name.textWidth);
  }

  for (const set of CHECKED_SETS) {
    it(`keeps one size while the pp of the play grows, in the ${set.tokens.id} set`, () => {
      const widths = PLAY.map((pp) => nameWidths(set, pp, 888)[LIVE_ROW]!);
      for (const width of widths) expect(width).toBeCloseTo(widths[0]!, 6);
    });

    it(`leaves the others the room of their own pp, in the ${set.tokens.id} set`, () => {
      const [two, three, four] = [88, 888, 8888].map((pp) => nameWidths(set, 888, pp)[5]!);
      expect(two).toBeGreaterThan(three!);
      expect(three).toBeGreaterThan(four!);
    });
  }
});

describe('the name of a leaderboard row', () => {
  for (const set of CHECKED_SETS) {
    it(`stays clear of the pp however wide both are, in the ${set.tokens.id} set`, () => {
      const rows = MODS.flatMap((mods) =>
        WIDE_NAMES.flatMap((name) =>
          PP.flatMap((pp) =>
            MISSES.map((misses, index) => ({ name, pp, misses, combo: COMBOS[index]!, mods })),
          ),
        ),
      );
      expect(problems(set, rows)).toEqual([]);
    });

    it(`has the room its own pp leaves it in every row but the play's, in the ${set.tokens.id} set`, () => {
      const { report } = drawRows(
        set,
        [8, 88, 888, 888, 8888].map((pp) => ({ name: WIDE_NAMES[2]!, pp })),
      );
      const of = (id: string) => report.texts.filter((text) => text.id === id);
      const [names, pps] = [of('name'), of('pp')];
      expect(names).toHaveLength(5);
      const scale = BOX.height / SET_BOXES.leaderboard.height;
      names.forEach((name, index) => {
        if (index === LIVE_ROW) return;
        expect((pps[index]!.x0 - name.x1) / scale).toBeCloseTo(8, 1);
      });
      expect(names[0]!.shrink).toBeGreaterThan(names[4]!.shrink);
    });
  }
});
