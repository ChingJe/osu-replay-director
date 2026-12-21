/**
 * Arc's Rank chase with pp written with a thousands separator (1,000 pp and up) and with scores of
 * a million and more (the rows write those compact, without a separator): the chip stands clear
 * of the ink of such texts, which the ink measurement must hold by their glyphs, not by the
 * font's whole box.
 */
import { describe, expect, it } from 'vitest';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { ARC_THEME } from '../src/theme/theme.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { BOX, chaseBoard, draw, expectClear, inkOf, real } from './rank-chase-fixtures.ts';

const MEASURER = fontMeasurer(ARC_THEME.fonts);

/** `rows` values falling by `step` from `top`. */
const values = (rows: number, top: number, step: number): number[] =>
  Array.from({ length: rows }, (_, index) => top - index * step);

/** `nodes` with the text of every node with id `id` replaced (its measured width is left as it was). */
function reworded(nodes: readonly FrameNode[], id: string, text: string): FrameNode[] {
  return nodes.map((node) => {
    if (node.type === 'text') return node.id === id ? { ...node, text } : node;
    return node.type === 'group' ? { ...node, children: reworded(node.children, id, text) } : node;
  });
}

describe('the ink of a text with a comma', () => {
  it('starts at the capital height, under the top of the font box, and ends with the box', () => {
    const nodes = draw(real(chaseBoard('pp', values(12, 1500, 4.4), 1440, values(10, 1430, 4.4))));
    const ink = inkOf(nodes, BOX, MEASURER).find(
      (text) => text.id === 'pp-follow' && text.text.includes(','),
    )!;
    const whole = checkTextBoxes(nodes, BOX, MEASURER).texts.find(
      (text) => text.id === 'pp-follow' && text.text === ink.text,
    )!;
    expect(ink.x0).toBe(whole.x0);
    expect(ink.x1).toBe(whole.x1);
    expect(ink.y0 - whole.y0).toBeGreaterThan(2);
    expect(ink.y1).toBe(whole.y1);
  });

  it('reaches down to the font box for a comma alone, which is the only sign that descends in it', () => {
    const nodes = draw(real(chaseBoard('pp', values(12, 1500, 4.4), 1440, values(10, 1430, 4.4))));
    const only = reworded(nodes, 'pp-follow', '1,411');
    const ink = inkOf(only, BOX, MEASURER).find((text) => text.text === '1,411')!;
    const whole = checkTextBoxes(only, BOX, MEASURER).texts.find((text) => text.text === '1,411')!;
    expect(ink.y0 - whole.y0).toBeGreaterThan(2);
    expect(ink.y1).toBe(whole.y1);
    // Digits alone end at the baseline, above the font's depth.
    const digits = inkOf(reworded(nodes, 'pp-follow', '1411'), BOX, MEASURER).find(
      (text) => text.text === '1411',
    )!;
    expect(digits.y1).toBeLessThan(whole.y1 - 2);
  });
});

describe('the chips of a board with values of a thousand and more', () => {
  it('stand 2 px or more clear of every text for pp of 1,000 and up', () => {
    let checked = 0;
    for (const top of [1000.4, 1411.4, 2650, 12_345]) {
      for (const [rows, place] of [
        [40, 3],
        [40, 12],
        [40, 25],
        [40, 39],
        [3, 1],
      ] as const) {
        const all = values(rows, top + top / 5, top / 400);
        const you = all[place]! - top / 800;
        const board = chaseBoard('pp', all.slice(0, place), you, all.slice(place));
        const nodes = draw(real(board));
        const written = inkOf(nodes, BOX, MEASURER).filter((text) => text.id === 'pp-follow');
        expect(
          written.some((text) => text.text.includes(',')),
          written.map((t) => t.text).join(),
        ).toBe(true);
        checked += expectClear(nodes, `${rows} rows, place ${place}, top ${top} pp`);
      }
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('stand 2 px or more clear of every text for scores of a million and more', () => {
    let checked = 0;
    for (const top of [1_234_567, 9_876_543]) {
      for (const place of [1, 12, 25, 39]) {
        const all = values(40, top, top / 200);
        const you = all[place]! - 1500;
        const board = chaseBoard('score', all.slice(0, place), you, all.slice(place));
        checked += expectClear(draw(real(board)), `place ${place}, top ${top}`);
      }
    }
    expect(checked).toBeGreaterThan(5);
  });
});
