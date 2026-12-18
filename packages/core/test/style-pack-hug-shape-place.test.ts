/**
 * Where a polygon in a group that hugs its children ends up, as a corner bracket draws it: points
 * left of or above the node's own place are drawn there, a child placed by a share (`"100%"`) is
 * measured from the corner of the fitted box (padding included) while a plain child keeps the place
 * it is written at, and `translate` moves the drawing without changing what the group fits to.
 */
import { describe, expect, it } from 'vitest';
import type { FrameNode, GroupFrame, PolygonFrame } from '../src/style-packs/run/frame-types.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';

type Json = Record<string, unknown>;
type Point = readonly [number, number];

const ARM = 6;
const LEFT = 40;
const CONTENT = { type: 'rect', x: 0, y: 0, width: 100, height: 20, fill: '#ffffff' };

/** An open bracket line with `points`, written at `x`, `y`. */
const bracket = (id: string, points: Point[], more: Json = {}): Json => ({
  type: 'polygon',
  id,
  x: 0,
  y: 0,
  points,
  close: 'none',
  stroke: { colour: '#ffffff', width: 2 },
  ...more,
});

/** The points of each polygon with an id, in the coordinates of the pack's box (translate counted). */
function drawn(nodes: readonly FrameNode[], dx = 0, dy = 0): Map<string, Point[]> {
  const found = new Map<string, Point[]>();
  for (const node of nodes) {
    const [tx, ty] = node.translate ?? [0, 0];
    const [x, y] = [dx + node.x + tx, dy + node.y + ty];
    if (node.type === 'group') {
      for (const [id, points] of drawn(node.children, x, y)) found.set(id, points);
    } else if (node.type === 'polygon' && node.id !== null) {
      const flat = (node as PolygonFrame).points;
      const points: Point[] = [];
      for (let at = 0; at < flat.length; at += 2) points.push([x + flat[at]!, y + flat[at + 1]!]);
      found.set(node.id, points);
    }
  }
  return found;
}

function hugging(children: Json[], padding = [0, 0, 0, LEFT]): GroupFrame {
  const pack = packWith({
    root: [{ type: 'group', x: 100, y: 50, hug: true, padding, children: [CONTENT, ...children] }],
  });
  return only(frameOf(pack), 'group');
}

describe('a polygon whose points are left of or above its place', () => {
  it('is drawn where its points are, outside a group that hugs', () => {
    const pack = packWith({
      root: [
        bracket(
          'br',
          [
            [-ARM, 0],
            [0, 0],
            [0, -ARM],
          ],
          { x: 200, y: 80 },
        ),
      ],
    });
    expect(drawn(frameOf(pack)).get('br')).toEqual([
      [200 - ARM, 80],
      [200, 80],
      [200, 80 - ARM],
    ]);
  });

  it('is drawn where its points are in a group that hugs, and the group fits to them', () => {
    const group = hugging(
      [
        bracket(
          'tl',
          [
            [0, ARM],
            [0, 0],
            [ARM, 0],
          ],
          { x: 0, y: 0 },
        ),
        bracket(
          'br',
          [
            [-ARM, 0],
            [0, 0],
            [0, -ARM],
          ],
          { x: 100, y: 20 },
        ),
      ],
      [0, 0, 0, 0],
    );
    expect(group).toMatchObject({ x: 100, y: 50, width: 100, height: 20 });
    const found = drawn([group]);
    expect(found.get('tl')).toEqual([
      [100, 50 + ARM],
      [100, 50],
      [100 + ARM, 50],
    ]);
    expect(found.get('br')).toEqual([
      [200 - ARM, 70],
      [200, 70],
      [200, 70 - ARM],
    ]);
  });
});

describe('a share child of a group that hugs with padding', () => {
  it('is measured from the corner of the fitted box, a plain child from where it is written', () => {
    const line: Point[] = [
      [0, 0],
      [ARM, 0],
    ];
    const group = hugging([
      bracket('plain', line, { y: 0, translate: [ARM, 0] }),
      bracket('share', line, { y: '100%', translate: [ARM, 0] }),
    ]);
    // The padding grows the box to the left of the content: the group's corner moves there.
    expect(group).toMatchObject({ x: 100 - LEFT, width: 100 + LEFT, height: 20 });
    const found = drawn([group]);
    expect(found.get('plain')![0]).toEqual([100 + ARM, 50]);
    expect(found.get('share')![0]).toEqual([100 - LEFT + ARM, 70]);
  });

  it('puts a bracket drawn back from "100%" in the outer corner, one written at 0 inside the padding', () => {
    const group = hugging(
      [
        bracket(
          'tl',
          [
            [0, ARM],
            [0, 0],
            [ARM, 0],
          ],
          { x: 0, y: 0 },
        ),
        bracket(
          'br',
          [
            [-ARM, 0],
            [0, 0],
            [0, -ARM],
          ],
          { x: '100%', y: '100%' },
        ),
      ],
      [8, 8, 8, 8],
    );
    expect(group).toMatchObject({ x: 92, y: 42, width: 116, height: 36 });
    const found = drawn([group]);
    // The content's top left corner, 8 in from the box's.
    expect(found.get('tl')![1]).toEqual([100, 50]);
    // The box's bottom right corner, 8 out from the content's.
    expect(found.get('br')![1]).toEqual([208, 78]);
  });
});

describe('translate in a group that hugs', () => {
  it('moves the drawing but not what the group fits to', () => {
    const down: Point[] = [
      [0, 0],
      [0, ARM],
    ];
    const group = hugging([bracket('low', down, { y: 20, translate: [0, -ARM] })], [0, 0, 0, 0]);
    // The line is drawn from 14 to 20 but counts where it is written, from 20 to 26.
    expect(group.height).toBe(20 + ARM);
    expect(drawn([group]).get('low')).toEqual([
      [100, 50 + 20 - ARM],
      [100, 50 + 20],
    ]);
  });
});
