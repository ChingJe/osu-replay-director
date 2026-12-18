/**
 * Where the corner brackets are drawn, as numbers in the frame's own pixels: each of the four
 * lands in its corner of its box, whether the box is given by sizes, by expressions or by `100%`
 * of a group, moved left by padding, or the bottom pair only; and the four are one picture.
 */
import { describe, expect, it } from 'vitest';
import { brackets, cornerBrackets } from '../src/style-packs/builtin/bracket-draw.ts';
import { IDENTITY, compose, own } from '../src/style-folders/frame-affine.ts';
import type { Map2 } from '../src/style-folders/frame-affine.ts';
import type { FrameNode, PolygonFrame } from '../src/style-packs/run/frame-types.ts';
import type { StyleNode } from '../src/style-packs/types.ts';
import { frameOf, packWith } from './style-pack-run-fixtures.ts';

const ARM = 6;
const STROKE = 2;
const HALF = STROKE / 2;
const WHITE = '#ffffff';

type Point = readonly [number, number];

/** A pack of version 3 that draws `root` in a box of 300 by 100. */
function draw(root: StyleNode[]): FrameNode[] {
  return frameOf(
    packWith({ formatVersion: 3, box: { width: 300, height: 100, resize: 'scale' }, root }),
  );
}

/** The corner polygons of `nodes` by id, with their points in the frame's pixels. */
function placed(nodes: readonly FrameNode[], parent: Map2 = IDENTITY): Map<string, Point[]> {
  const found = new Map<string, Point[]>();
  for (const node of nodes) {
    const map = compose(parent, own(node));
    if (node.type === 'group') {
      for (const [id, points] of placed(node.children, map)) found.set(id, points);
    } else if (node.type === 'polygon' && node.id !== null) {
      const flat = (node as PolygonFrame).points;
      const points: Point[] = [];
      for (let at = 0; at < flat.length; at += 2) {
        const [x, y] = [flat[at]!, flat[at + 1]!];
        points.push([map.a * x + map.c * y + map.e, map.b * x + map.d * y + map.f]);
      }
      found.set(node.id, points);
    }
  }
  return found;
}

/** The three points of the bracket of `corner` of the box `[x0, y0, x1, y1]`, the stroke inside it. */
function expected(corner: 'tl' | 'tr' | 'bl' | 'br', box: readonly number[]): Point[] {
  const [x0, y0, x1, y1] = box as [number, number, number, number];
  const [x, sx] = corner.endsWith('l') ? [x0, 1] : [x1, -1];
  const [y, sy] = corner.startsWith('t') ? [y0, 1] : [y1, -1];
  return [
    [x + sx * ARM, y + sy * HALF],
    [x + sx * HALF, y + sy * HALF],
    [x + sx * HALF, y + sy * ARM],
  ];
}

const CORNERS = ['tl', 'tr', 'bl', 'br'] as const;

function expectCorners(
  found: Map<string, Point[]>,
  id: string,
  box: readonly number[],
  corners: readonly (typeof CORNERS)[number][] = CORNERS,
): void {
  expect([...found.keys()].filter((key) => key.startsWith(`${id}-`)).sort()).toEqual(
    corners.map((corner) => `${id}-${corner}`).sort(),
  );
  for (const corner of corners) {
    const points = found.get(`${id}-${corner}`)!;
    const wanted = expected(corner, box);
    points.forEach((point, at) => {
      expect(point[0], `${corner} point ${at} x`).toBeCloseTo(wanted[at]![0], 6);
      expect(point[1], `${corner} point ${at} y`).toBeCloseTo(wanted[at]![1], 6);
    });
  }
}

/** The four polygons of a set are one picture: the same points before each is turned to its corner. */
function expectOnePicture(nodes: readonly FrameNode[], id: string): void {
  const polygons: PolygonFrame[] = [];
  const walk = (list: readonly FrameNode[]): void => {
    for (const node of list) {
      if (node.type === 'group') walk(node.children);
      else if (node.type === 'polygon' && node.id?.startsWith(`${id}-`)) polygons.push(node);
    }
  };
  walk(nodes);
  expect(polygons.length).toBeGreaterThan(0);
  for (const polygon of polygons) expect([...polygon.points]).toEqual([...polygons[0]!.points]);
}

describe('brackets', () => {
  it('stand in the corners of a box given by numbers', () => {
    const nodes = draw([
      brackets('b', {
        x: 10,
        y: 20,
        width: 100,
        height: 50,
        arm: ARM,
        stroke: STROKE,
        colour: WHITE,
      }),
    ]);
    expectCorners(placed(nodes), 'b', [10, 20, 110, 70]);
    expectOnePicture(nodes, 'b');
  });

  it('stand in the corners of a box given by expressions of the pack’s box', () => {
    const nodes = draw([
      brackets('b', {
        x: 4,
        y: 6,
        width: 'box.width / 2',
        height: 'box.height - 30',
        arm: ARM,
        stroke: STROKE,
        colour: WHITE,
      }),
    ]);
    expectCorners(placed(nodes), 'b', [4, 6, 154, 76]);
    expectOnePicture(nodes, 'b');
  });

  it('stand on the edges of a group when the box is its full size (`100%`)', () => {
    const nodes = draw([
      {
        type: 'group',
        id: 'outer',
        x: 30,
        y: 12,
        width: 120,
        height: 60,
        children: [
          brackets('b', { width: '100%', height: '100%', arm: ARM, stroke: STROKE, colour: WHITE }),
        ],
      },
    ]);
    expectCorners(placed(nodes), 'b', [30, 12, 150, 72]);
    expectOnePicture(nodes, 'b');
  });

  it('keep the stroke inside the box whatever its width', () => {
    const nodes = draw([
      brackets('b', { width: 80, height: 40, arm: 9, stroke: 4, colour: WHITE }),
    ]);
    const found = placed(nodes);
    // The outer edge of the 4 px line is the box's: its middle is 2 px in.
    expect(found.get('b-tl')![1]).toEqual([2, 2]);
    expect(found.get('b-br')![1]).toEqual([78, 38]);
  });
});

describe('corner brackets of a group that hugs its content', () => {
  /**
   * A group authored at (100, 50) whose content, a rect 40 by 20 at its origin, is the only thing
   * that sizes it, with `left` px of padding on its left and 10 on its right. A hugging group's
   * box starts where its padding does, so its frame starts `left` px before the authored x.
   */
  function hugging(spec: Parameters<typeof cornerBrackets>[1], left = 0): FrameNode[] {
    return draw([
      {
        type: 'group',
        id: 'tag',
        x: 100,
        y: 50,
        hug: true,
        padding: [0, 10, 0, left],
        children: [
          { type: 'rect', id: 'content', x: 0, y: 0, width: 40, height: 20, fill: WHITE },
          ...cornerBrackets('b', { colour: WHITE, ...spec }),
        ],
      },
    ]);
  }

  it('stand at the group’s edges, `100%` of its size', () => {
    const nodes = hugging({ arm: ARM, stroke: STROKE });
    expectCorners(placed(nodes), 'b', [100, 50, 150, 70]);
    expectOnePicture(nodes, 'b');
  });

  it('do not add to the extent of the group they are in', () => {
    const [group] = hugging({ arm: ARM, stroke: STROKE }, 14);
    expect(group!.width).toBe(64);
    expect(group!.height).toBe(20);
  });

  it('are moved left by the padding that stands left of the content (`padLeft`)', () => {
    const nodes = hugging({ arm: ARM, stroke: STROKE, padLeft: 14 }, 14);
    expectCorners(placed(nodes), 'b', [86, 50, 150, 70]);
    // The same with the height given: the bottom pair is then placed by a number, not by `100%`.
    const known = hugging({ arm: ARM, stroke: STROKE, padLeft: 14, height: 20 }, 14);
    expectCorners(placed(known), 'b', [86, 50, 150, 70]);
  });

  it('take a padding written as an expression', () => {
    // The pack's box is 300 wide, so the expression is 14.
    const nodes = hugging({ arm: ARM, stroke: STROKE, padLeft: 'box.width / 20 - 1' }, 14);
    expectCorners(placed(nodes), 'b', [86, 50, 150, 70]);
  });

  it('stand at a height that is given when the box is taller than the content', () => {
    const nodes = hugging({ arm: ARM, stroke: STROKE, height: 30 });
    expectCorners(placed(nodes), 'b', [100, 50, 150, 80]);
  });

  it('can be the bottom pair only', () => {
    const nodes = hugging({ arm: ARM, stroke: STROKE, bottomOnly: true });
    expectCorners(placed(nodes), 'b', [100, 50, 150, 70], ['bl', 'br']);
    expectOnePicture(nodes, 'b');
  });
});
