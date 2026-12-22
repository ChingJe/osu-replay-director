/**
 * The chips are drawn for the three rows next to the play's, not for the whole window: that this
 * draws the same as looking at every row, whatever the list is doing.
 */
import { describe, expect, it } from 'vitest';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { StyleNode, StylePackManifest } from '../src/style-packs/types.ts';
import { ARC_THEME } from '../src/theme/theme.ts';
import { CHASE, chaseBoard, draw, shownChips } from './rank-chase-fixtures.ts';
import { START, TIME } from './set-pack-draw.ts';
import { PACK_STATES, appliesTo, frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

/** `nodes` with the chips looked for in every row of the window. */
function overWholeWindow(nodes: readonly StyleNode[]): StyleNode[] {
  return nodes.map((node) => {
    if (node.id === 'chips') return { ...node, each: 'follow.rows', max: 14 };
    const children = node.children as StyleNode[] | undefined;
    return children === undefined ? node : { ...node, children: overWholeWindow(children) };
  });
}
const WHOLE: StylePackManifest = { ...CHASE, root: overWholeWindow(CHASE.root) };

/** Fails unless both draw the same; how many chips show. */
function same(at: PackState, where: string, time?: number): number {
  const nodes: FrameNode[] = draw(at, time);
  expect(nodes, where).toEqual(frameIn(WHOLE, at, ARC_THEME, time));
  return shownChips(nodes).length;
}

describe('the rows the rank chase looks for its chips in', () => {
  it('draw what the whole window would in every state of the board', () => {
    let chips = 0;
    for (const at of PACK_STATES.filter((entry) => appliesTo(CHASE, entry))) {
      chips += same(at, at.name);
    }
    expect(chips).toBeGreaterThan(5);
  });

  for (const anchor of ['bottom', 'second', 'middle'] as const) {
    for (const rows of [3, 8]) {
      it(`draw what the whole window would while places change, ${rows} rows, ${anchor}`, () => {
        const values = Array.from({ length: 40 }, (_, index) => 700 - index * 4.4);
        let chips = 0;
        for (const [from, to] of [
          [26, 25],
          [25, 26],
          [30, 22],
          [22, 30],
          [4, 0],
          [0, 3],
          [36, 39],
        ] as const) {
          const at = chaseBoard('pp', values.slice(0, 25), values[25]! + 0.1, values.slice(25), {
            places: [
              [START, from],
              [TIME, to],
            ],
            params: { anchor, rows },
          });
          for (let time = TIME - 20; time <= TIME + 620; time += 16) {
            chips += same(at, `${from} to ${to}, ${time} ms`, time);
          }
        }
        expect(chips).toBeGreaterThan(100);
      });
    }
  }
});
