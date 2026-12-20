/**
 * What Arc's Rank chase draws: the Arc leaderboard with, while it follows the play, a chip at the
 * edge above the play's row (how far behind the row above it is) and one at the edge below (how
 * far ahead of the row below), in the value the board is ranked by. Checked on boards written by
 * hand: the gaps and how they are written, the pp the play's row writes, where there is no chip,
 * the colours, and, with the real fonts in the box of the built-in layout preset, that a chip
 * stays clear of every text while it shows, also while a row passes the play's.
 */
import { describe, expect, it } from 'vitest';
import { setManifests } from '../src/style-packs/builtin/sets/index.ts';
import { isEnabled } from '../src/style-packs/evaluate.ts';
import { ARC_TOKENS } from '../src/style-packs/builtin/sets/arc.ts';
import { LAYOUT_BOXES } from '../src/style-packs/builtin/sets/geometry.ts';
import { withChildIn } from '../src/style-packs/builtin/sets/rank-chase.ts';
import type { FrameNode, GroupFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Colour } from '../src/style-packs/run/values.ts';
import { ARC_THEME } from '../src/theme/theme.ts';
import { boxesOfIds } from '../../../test-support/frame-node-boxes.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import {
  CHASE,
  chaseBoard,
  chipsOf,
  distance,
  inkOf,
  rowsApart,
  windowRows,
} from './rank-chase-fixtures.ts';
import type { DrawnChip } from './rank-chase-fixtures.ts';
import { START, TIME, find } from './set-pack-draw.ts';
import { PACK_STATES, appliesTo, frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

const ARC_BOARD = setManifests(ARC_TOKENS).find(
  (manifest) => manifest.id === 'builtin:leaderboard.arc',
)!;

const draw = (at: PackState, time?: number): FrameNode[] => frameIn(CHASE, at, ARC_THEME, time);
const shownChips = (nodes: readonly FrameNode[]): DrawnChip[] =>
  chipsOf(nodes).filter((chip) => chip.opacity > 0);
const upChip = (nodes: readonly FrameNode[]) => shownChips(nodes).find((chip) => chip.up);
const downChip = (nodes: readonly FrameNode[]) => shownChips(nodes).find((chip) => !chip.up);

/** The board as the built-in layout preset draws it, measured with the real fonts. */
const BOX = { width: LAYOUT_BOXES.leaderboard.width, height: LAYOUT_BOXES.leaderboard.height };
const MEASURER = fontMeasurer(ARC_THEME.fonts);
const real = (at: PackState): PackState => ({ ...at, box: BOX, measurer: MEASURER });

/** The RGB distance between two colours, each channel 0 to 255. */
function rgbDistance(a: Colour, b: Colour): number {
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b) * (a.r <= 1 && b.r <= 1 ? 255 : 1);
}

/** `nodes` without the chips. */
function withoutChips(nodes: readonly FrameNode[]): FrameNode[] {
  return nodes.flatMap<FrameNode>((node) =>
    node.id === 'chips'
      ? []
      : node.type === 'group'
        ? [{ ...node, children: withoutChips(node.children) }]
        : [node],
  );
}

/**
 * That every chip shown in `nodes` (drawn in `BOX`) more than `faded` is `least` px or more from
 * every text's ink (with `least` 0: does not touch one) and clear of the mods.
 */
function expectClear(nodes: readonly FrameNode[], where: string, least = 2, faded = 0): number {
  const ink = inkOf(nodes, BOX, MEASURER);
  const mods = boxesOfIds(nodes, new Set(['mods-follow'])).map(([x0, y0, x1, y1]) => ({
    x0,
    y0,
    x1,
    y1,
  }));
  let checked = 0;
  for (const chip of shownChips(nodes).filter((shown) => shown.opacity > faded)) {
    for (const text of ink) {
      const apart = distance(chip, text);
      const what = `${where}: chip "${chip.text}" and "${text.text}"`;
      if (least > 0) expect(apart, what).toBeGreaterThanOrEqual(least);
      else expect(apart, what).toBeGreaterThan(0);
    }
    for (const box of mods)
      expect(distance(chip, box), `${where}: chip and mods`).toBeGreaterThan(0);
    // At the box's right edge, and no wider than 100 px.
    expect(chip.x1, where).toBeCloseTo(BOX.width, 5);
    expect(chip.x1 - chip.x0, where).toBeLessThanOrEqual(100);
    checked += 1;
  }
  return checked;
}

describe('the Arc rank chase', () => {
  it('is the Arc leaderboard with the chips added and two options more', () => {
    expect(CHASE.name).toBe('Arc: Rank chase');
    expect(CHASE.params!.slice(0, ARC_BOARD.params!.length)).toEqual(ARC_BOARD.params);
    expect(CHASE.params!.slice(ARC_BOARD.params!.length).map((param) => param.key)).toEqual([
      'chips',
      'near',
    ]);
    // In every state of the board, what it draws besides the chips is the Arc board's.
    for (const at of PACK_STATES.filter((entry) => appliesTo(CHASE, entry))) {
      expect(withoutChips(draw(at)), at.name).toEqual(frameIn(ARC_BOARD, at, ARC_THEME));
    }
  });

  it('writes how far the play is behind the row above and ahead of the row below, in pp', () => {
    const board = draw(chaseBoard('pp', [600, 520], 515.4, [503, 480]));
    // 520 − 515.4 and 515.4 − 503: one decimal below 10, none from there.
    expect(upChip(board)!.text).toBe('4.6 pp');
    expect(downChip(board)!.text).toBe('12 pp');
    expect(shownChips(board)).toHaveLength(2);
    const close = draw(chaseBoard('pp', [600, 525.36], 515.4, [505.46]));
    expect(upChip(close)!.text).toBe('10 pp');
    expect(downChip(close)!.text).toBe('9.9 pp');
  });

  it('writes the gap in score with its thousands and no unit on a board ranked by score', () => {
    const board = draw(chaseBoard('score', [7_000_000, 6_512_300], 6_500_000, [6_400_000]));
    expect(upChip(board)!.text).toBe('12,300');
    expect(downChip(board)!.text).toBe('100,000');
  });

  it('writes a gap of thousands of pp with its thousands, and a score of ten million short', () => {
    const pp = draw(real(chaseBoard('pp', [2600, 1750.4], 516, [503])));
    expect(upChip(pp)!.text).toBe('1,234 pp');
    expectClear(pp, 'a gap of 1,234 pp');
    // Below ten million a score's gap is written whole; from there as the rows write a score.
    for (const [gap, written] of [
      [9_999_400, '9,999,400'],
      [9_999_600, '10.0M'],
      [12_345_678, '12.3M'],
      [99_960_000, '100M'],
      [987_654_321, '988M'],
      [1_234_567_890, '1.23B'],
    ] as const) {
      const you = 100_000_000;
      const board = draw(real(chaseBoard('score', [you + gap + 1, you + gap], you, [you - gap])));
      expect(upChip(board)!.text, written).toBe(written);
      expect(downChip(board)!.text, written).toBe(written);
      expect(expectClear(board, written), written).toBe(2);
    }
  });

  it('writes the gap from the pp the play’s row writes as it glides, not the pp it glides to', () => {
    // The pp rose from 480 to 515.4 a tenth of a second ago: the row's number is on its way.
    const rising = chaseBoard('pp', [600, 520], 515.4, [470], {
      tracks: { pp: { initial: 480, times: [TIME - 100], values: [515.4] } },
    });
    const nodes = draw(rising);
    const { live } = windowRows(nodes);
    const written = Number.parseFloat(
      (find<TextFrame>(live.children, 'pp-follow') as TextFrame).text,
    );
    expect(written).toBeLessThan(515);
    const behind = 520 - Number.parseFloat(upChip(nodes)!.text);
    const ahead = Number.parseFloat(downChip(nodes)!.text) + 470;
    // The row writes the pp rounded; the chips the same pp to a tenth (or rounded, from 10 on).
    expect(Math.abs(behind - written)).toBeLessThanOrEqual(0.5 + 0.5);
    expect(Math.abs(ahead - written)).toBeLessThanOrEqual(0.5 + 0.5);
    expect(behind).toBeLessThan(515);
  });

  it('has no chip where there is no row above or below, outside the board, or without the play’s value', () => {
    const top = draw(chaseBoard('pp', [], 515.4, [503, 480]));
    expect(upChip(top)).toBeUndefined();
    expect(downChip(top)!.text).toBe('12 pp');
    const last = draw(chaseBoard('pp', [600, 520], 515.4, []));
    expect(upChip(last)!.text).toBe('4.6 pp');
    expect(downChip(last)).toBeUndefined();
    // Below every score the website gave: the place is not known, "⋮" stands above the play.
    const outside = chaseBoard('pp', [600, 590, 580], 515.4, [], {
      places: [[START, 3, false]],
    });
    expect(shownChips(draw(outside))).toEqual([]);
    expect(withoutChips(draw(outside))).toEqual(frameIn(ARC_BOARD, outside, ARC_THEME));
    // Auto has no pp: no chip, whatever the rows have.
    expect(shownChips(draw(chaseBoard('pp', [600, 520], null, [503])))).toEqual([]);
    // Nor with the option off, nor on a board of the first rows.
    const off = chaseBoard('pp', [600, 520], 515.4, [503], { params: { chips: false } });
    expect(shownChips(draw(off))).toEqual([]);
    const fixed = chaseBoard('pp', [600, 520], 515.4, [503], { params: { listMode: 'top' } });
    expect(chipsOf(draw(fixed))).toEqual([]);
  });

  it('turns a chip bright when its gap is under Near level of the play’s value, in pp and in score', () => {
    const accent = colourOfHex(ARC_THEME.accent);
    const raised = colourOfHex('#2a2d31');
    const text = colourOfHex(ARC_THEME.colours.text);
    // 1.5 % of 515.4 is 7.73 pp: 4.6 is near, 12.4 is far.
    const pp = draw(chaseBoard('pp', [600, 520], 515.4, [503]));
    expect(upChip(pp)).toMatchObject({ fill: text, weight: 900 });
    expect(downChip(pp)).toMatchObject({ fill: raised, weight: 800 });
    // At 0.5 % (2.58 pp) both are far: the one above in the accent.
    const far = draw(chaseBoard('pp', [600, 520], 515.4, [503], { params: { near: 0.5 } }));
    expect(upChip(far)).toMatchObject({ fill: accent, weight: 800 });
    // At 3 % (15.5 pp) both are near.
    const near = draw(chaseBoard('pp', [600, 520], 515.4, [503], { params: { near: 3 } }));
    expect(downChip(near)).toMatchObject({ fill: text, weight: 900 });
    // 1.5 % of 6,500,000 is 97,500: 12,300 is near, 100,000 is far.
    const score = draw(chaseBoard('score', [7_000_000, 6_512_300], 6_500_000, [6_400_000]));
    expect(upChip(score)!.fill).toEqual(text);
    expect(downChip(score)!.fill).toEqual(raised);
  });

  it('never gives a chip a colour near the yellow of a 50, and writes on it in a colour that reads', () => {
    const meh = colourOfHex(ARC_THEME.colours.judgement.meh)!;
    const states = [
      chaseBoard('pp', [600, 520], 515.4, [503], { params: { near: 0.5 } }),
      chaseBoard('pp', [600, 520], 515.4, [503], { params: { near: 10 } }),
    ];
    const seen = new Set<string>();
    for (const at of states) {
      for (const chip of shownChips(draw(at))) {
        const fill = chip.fill as Colour;
        seen.add(`${chip.up ? 'up' : 'down'} ${JSON.stringify(fill)}`);
        expect(rgbDistance(fill, meh), JSON.stringify(fill)).toBeGreaterThanOrEqual(120);
        // Dark on the accent and on the text colour, light on the raised plate.
        const ink = chip.ink as Colour;
        expect(rgbDistance(ink, fill), JSON.stringify(fill)).toBeGreaterThan(150);
      }
    }
    // Far up, far down, near up, near down.
    expect(seen.size).toBe(4);
  });

  it('stands clear of every text, in the real fonts in the preset’s box, still and scrolled', () => {
    let checked = 0;
    for (const [rows, place] of [
      [40, 3],
      [40, 12],
      [40, 25],
      [40, 39],
      [3, 1],
    ] as const) {
      const values = Array.from({ length: rows }, (_, index) => 700 - index * 4.4);
      const at = chaseBoard('pp', values.slice(0, place), values[place]! - 2, values.slice(place));
      for (const order of ['pp', 'score'] as const) {
        const board =
          order === 'pp'
            ? at
            : chaseBoard(
                'score',
                values.slice(0, place).map((value) => value * 20_000),
                (values[place]! - 2) * 20_000,
                values.slice(place).map((value) => value * 20_000),
              );
        checked += expectClear(draw(real(board)), `${rows} rows, place ${place}, ${order}`);
      }
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('stands clear of every text while the list scrolls by several places, up and down', () => {
    // A jump of eight places scrolls the list for 600 ms; whenever the play's row is a whole row
    // from one it passes, that row's chip shows in full while every row is still on its way.
    const values = Array.from({ length: 40 }, (_, index) => 700 - index * 4.4);
    let moving = 0;
    for (const anchor of ['bottom', 'middle'] as const) {
      for (const [from, to] of [
        [30, 22],
        [22, 30],
      ] as const) {
        const at = real(
          chaseBoard('pp', values.slice(0, 22), values[22]! + 0.1, values.slice(22), {
            places: [
              [START, from],
              [TIME, to],
            ],
            params: { anchor },
          }),
        );
        let before: string | null = null;
        for (let time = TIME; time <= TIME + 600; time += 4) {
          const nodes = draw(at, time);
          const places = JSON.stringify(windowRows(nodes).rows.map((group) => group.y));
          const scrolling = before !== null && places !== before;
          before = places;
          if (!scrolling) continue;
          // A chip fading in or out over the last twentieth of a row may come closer.
          const full = expectClear(nodes, `${anchor} ${from} to ${to}, ${time} ms`, 2, 0.99);
          if (full > 0) moving += 1;
        }
      }
    }
    expect(moving).toBeGreaterThanOrEqual(8);
  });

  it('shows a chip only at a whole row apart while a row passes the play’s, up and down', () => {
    const values = Array.from({ length: 40 }, (_, index) => 700 - index * 4.4);
    for (const [from, to] of [
      [26, 25],
      [25, 26],
    ] as const) {
      const at = real(
        chaseBoard('pp', values.slice(0, 25), values[25]! + 0.1, values.slice(25), {
          places: [
            [START, from],
            [TIME, to],
          ],
        }),
      );
      const reached = new Set<number>();
      for (let time = TIME - 20; time <= TIME + 400; time += 2) {
        const nodes = draw(at, time);
        const { rows, live } = windowRows(nodes);
        // How close the nearest other row is: from a whole row through 0 and back.
        const nearest = Math.min(
          ...rows.filter((group) => group !== live).map((group) => Math.abs(group.y - live.y)),
        );
        reached.add(Math.round((nearest / live.height) * 8));
        for (const chip of chipsOf(nodes)) {
          const off = Math.abs(rowsApart(chip.y, live) - 1);
          if (off >= 0.05) expect(chip.opacity, `${time} ms`).toBe(0);
          // It fades out over that last twentieth of a row, and does not go all at once.
          else expect(chip.opacity, `${time} ms`).toBeLessThanOrEqual(1 - off / 0.05 + 0.01);
        }
        // A chip moves half as fast as the row passing the play's: while it shows, it is clear
        // of the texts, if closer than when still.
        expectClear(nodes, `${from} to ${to}, ${time} ms`, 0);
      }
      // Every eighth of a row was passed through.
      expect([...reached].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    }
  });

  it('draws the chips in the window, scaled back to the sizes of the preset’s box', () => {
    const nodes = draw(real(chaseBoard('pp', [600, 520], 515.4, [503])));
    const chip = upChip(nodes)!;
    expect(chip.y1 - chip.y0).toBeCloseTo(12, 5);
    const window = find<GroupFrame>(nodes, 'window')!;
    expect(find(window.children, 'chips')).toBeDefined();
  });

  it('adds the chips to the window of the board, and refuses a board without one', () => {
    const chip = { type: 'rect', id: 'chip' } as const;
    const nested = withChildIn(
      [{ type: 'group', id: 'board', children: [{ type: 'group', id: 'window', children: [] }] }],
      'window',
      chip,
    );
    expect(nested[0]!.children).toEqual([{ type: 'group', id: 'window', children: [chip] }]);
    expect(() =>
      withChildIn([{ type: 'group', id: 'board', children: [] }], 'window', chip),
    ).toThrow('no group "window"');
  });

  it('offers its options only while the board follows the play, and says so', () => {
    const param = (key: string) => CHASE.params!.find((entry) => entry.key === key)!;
    expect(param('chips').help).toContain('Only while the list follows the player.');
    const enabled = (key: string, values: Record<string, string | boolean>): boolean =>
      isEnabled(param(key).enabledIf!, values);
    expect(enabled('chips', { listMode: 'follow' })).toBe(true);
    expect(enabled('chips', { listMode: 'top' })).toBe(false);
    expect(enabled('near', { listMode: 'follow', chips: true })).toBe(true);
    expect(enabled('near', { listMode: 'follow', chips: false })).toBe(false);
    expect(enabled('near', { listMode: 'top', chips: true })).toBe(false);
  });
});
