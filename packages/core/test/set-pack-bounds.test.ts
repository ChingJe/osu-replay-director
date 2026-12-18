/**
 * The checker of where a pack's shapes are drawn (`shape-bounds.ts`), on frames made by hand
 * with boxes worked out on paper: turning and scaling about an origin, parents' transforms, the
 * stroke of a line, and a shape found outside its pack's box.
 */
import { describe, expect, it } from 'vitest';
import type {
  FrameBase,
  FrameNode,
  GroupFrame,
  PolygonFrame,
  RectFrame,
} from '../src/style-packs/run/frame-types.ts';
import { shapeBounds, strays } from '../src/style-folders/shape-bounds.ts';

const BASE: Omit<FrameBase, 'x' | 'y' | 'width' | 'height'> = {
  id: null,
  originX: 0,
  originY: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
  blend: 'normal',
};

const WHITE = { kind: 'colour', r: 255, g: 255, b: 255, a: 1 } as const;

function rect(
  box: Pick<RectFrame, 'x' | 'y' | 'width' | 'height'> & Partial<RectFrame>,
): RectFrame {
  return {
    ...BASE,
    type: 'rect',
    radius: [0, 0, 0, 0],
    fill: WHITE,
    stroke: null,
    shadow: null,
    ...box,
  };
}

function group(box: Pick<GroupFrame, 'x' | 'y' | 'children'> & Partial<GroupFrame>): GroupFrame {
  return {
    ...BASE,
    type: 'group',
    width: 0,
    height: 0,
    clip: false,
    radius: [0, 0, 0, 0],
    ...box,
  };
}

function line(box: Pick<PolygonFrame, 'x' | 'y' | 'points'> & Partial<PolygonFrame>): PolygonFrame {
  return {
    ...BASE,
    type: 'polygon',
    width: 0,
    height: 0,
    closed: false,
    fill: null,
    stroke: null,
    ...box,
  };
}

/** The boxes of `nodes` as `[x0, y0, x1, y1]`, rounded so that float noise does not show. */
function boxes(nodes: readonly FrameNode[]): number[][] {
  return shapeBounds(nodes).map((shape) =>
    [shape.x0, shape.y0, shape.x1, shape.y1].map((value) => Math.round(value * 1000) / 1000),
  );
}

describe('the boxes of shapes', () => {
  it('are the node’s own box when nothing turns or scales', () => {
    expect(boxes([rect({ x: 100, y: 50, width: 10, height: 20 })])).toEqual([[100, 50, 110, 70]]);
  });

  it('turn clockwise about the origin, which stays where it is', () => {
    // Origin at the corner: the box swings down from (100, 50) into x < 100.
    expect(boxes([rect({ x: 100, y: 50, width: 10, height: 20, rotation: 90 })])).toEqual([
      [80, 50, 100, 60],
    ]);
    // Origin at the centre (105, 60): 10 by 20 becomes 20 by 10 about the same centre.
    expect(
      boxes([
        rect({ x: 100, y: 50, width: 10, height: 20, rotation: 90, originX: 5, originY: 10 }),
      ]),
    ).toEqual([[95, 55, 115, 65]]);
    // A quarter turn the other way swings the box up instead.
    expect(boxes([rect({ x: 100, y: 50, width: 10, height: 20, rotation: -90 })])).toEqual([
      [100, 40, 120, 50],
    ]);
  });

  it('grow away from the origin when scaled', () => {
    // Origin at the bottom right corner: doubling grows the box up and to the left.
    expect(
      boxes([
        rect({ x: 0, y: 0, width: 10, height: 10, scaleX: 2, scaleY: 2, originX: 10, originY: 10 }),
      ]),
    ).toEqual([[-10, -10, 10, 10]]);
    expect(boxes([rect({ x: 0, y: 0, width: 10, height: 10, scaleX: 2, scaleY: 0.5 })])).toEqual([
      [0, 0, 20, 5],
    ]);
  });

  it('follow the transforms of every group they are under', () => {
    const scaled = group({
      x: 100,
      y: 100,
      scaleX: 2,
      scaleY: 2,
      children: [rect({ x: 10, y: 20, width: 5, height: 5 })],
    });
    expect(boxes([scaled])).toEqual([[120, 140, 130, 150]]);
    // A turned group over a scaled one: the rectangle (0..5) is doubled and moved 10 right in
    // the inner group, then the outer one turns it a quarter about (200, 0).
    const nested = group({
      x: 200,
      y: 0,
      rotation: 90,
      children: [
        group({
          x: 10,
          y: 0,
          scaleX: 2,
          scaleY: 2,
          children: [rect({ x: 0, y: 0, width: 5, height: 5 })],
        }),
      ],
    });
    expect(boxes([nested])).toEqual([[190, 10, 200, 20]]);
  });

  it('are cut to the box of a group that clips, and gone when wholly outside it', () => {
    const window = group({
      x: 100,
      y: 100,
      width: 50,
      height: 40,
      clip: true,
      children: [
        // Half above the group's top edge and half in; one wholly below; one wholly in.
        rect({ x: 10, y: -20, width: 20, height: 40 }),
        rect({ x: 10, y: 60, width: 20, height: 10 }),
        rect({ x: 0, y: 10, width: 10, height: 10 }),
      ],
    });
    expect(boxes([window])).toEqual([
      [110, 100, 130, 120],
      [100, 110, 110, 120],
    ]);
    // A group that does not clip leaves them as they are.
    expect(boxes([{ ...window, clip: false }])).toHaveLength(3);
  });

  it('take half a stroke of a line outside its points, scaled with its parents', () => {
    const stroke = { width: 8, colour: WHITE };
    expect(boxes([line({ x: 10, y: 10, points: [0, 0, 100, 0], stroke })])).toEqual([
      [6, 6, 114, 14],
    ]);
    const doubled = group({
      x: 0,
      y: 0,
      scaleX: 2,
      scaleY: 2,
      children: [line({ x: 5, y: 5, points: [0, 0, 50, 0], stroke: { width: 4, colour: WHITE } })],
    });
    expect(boxes([doubled])).toEqual([[6, 6, 114, 14]]);
  });

  it('leave out a stroke on a rectangle, a line with no points and text', () => {
    expect(
      boxes([
        rect({ x: 0, y: 0, width: 10, height: 10, stroke: { width: 6, colour: WHITE } }),
        line({ x: 0, y: 0, points: [] }),
      ]),
    ).toEqual([[0, 0, 10, 10]]);
  });

  it('keep the id and the type of a shape', () => {
    const [found] = shapeBounds([
      group({ x: 0, y: 0, children: [rect({ id: 'bar', x: 1, y: 2, width: 3, height: 4 })] }),
    ]);
    expect(found).toMatchObject({ id: 'bar', type: 'rect', x0: 1, y0: 2, x1: 4, y1: 6 });
  });
});

describe('the shapes outside a pack’s box', () => {
  const box = { width: 100, height: 50 };

  it('are none when every shape is inside, edges included', () => {
    expect(strays(box, [rect({ x: 0, y: 0, width: 100, height: 50 })])).toEqual([]);
  });

  it('are named with how far out they are', () => {
    const moved = rect({ id: 'bar', x: 95, y: 0, width: 10, height: 10 });
    expect(strays(box, [moved])).toEqual(['rect#bar [95.00, 0.00] to [105.00, 10.00] in 100x50']);
    // Below the box counts too, and a shape under a turned group is judged where it ends up.
    const below = rect({ id: 'bar', x: 10, y: 45, width: 10, height: 10 });
    expect(strays(box, [below])).toHaveLength(1);
    const turned = group({
      x: 50,
      y: 25,
      rotation: 90,
      children: [rect({ x: 0, y: 0, width: 20, height: 10 })],
    });
    expect(strays(box, [turned])).toEqual([]);
    expect(strays(box, [{ ...turned, y: 45 }])).toHaveLength(1);
    // A stroke that reaches out counts, a hair (float noise) does not.
    const edge = line({ x: 0, y: 0, points: [0, 1, 100, 1], stroke: { width: 4, colour: WHITE } });
    expect(strays(box, [edge])).toHaveLength(1);
    expect(strays(box, [rect({ x: 0, y: 0, width: 100.005, height: 50 })])).toEqual([]);
  });
});
