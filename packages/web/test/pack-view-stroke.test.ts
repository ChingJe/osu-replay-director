/**
 * Where a box's stroke is drawn: inside its box, on the edge or outside it. A rectangle with
 * square corners is a Pixi Graphics; a rounded one and an ellipse are drawn smooth on a canvas
 * (the recording canvases of the tests), whose path and line these tests read.
 */
import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { EllipseFrame, RectFrame } from '@ord/core';

type StrokeAlign = NonNullable<RectFrame['stroke']>['align'];
import { PackView } from '../src/render/pack/pack-view.ts';
import type { PackTextMeasurer } from '../src/render/pack/pack-text.ts';
import { canvasOf, covered as canvasCovered, useRecordingCanvases } from './recording-canvas.ts';

useRecordingCanvases();

const CONTEXT = {
  measurer: {} as PackTextMeasurer,
  resolution: 1,
  picture: () => null,
};
const RED = { kind: 'colour', r: 255, g: 0, b: 0, a: 1 } as const;

function base() {
  return {
    id: null,
    x: 0,
    y: 0,
    width: 40,
    height: 30,
    originX: 0,
    originY: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    blend: 'normal',
  } as const;
}

function stroked(
  type: 'rect' | 'ellipse',
  width: number,
  align?: StrokeAlign,
): RectFrame | EllipseFrame {
  const stroke = { width, colour: RED, ...(align === undefined ? {} : { align }) };
  if (type === 'rect') {
    return { ...base(), type: 'rect', radius: [0, 0, 0, 0], fill: null, stroke, shadow: null };
  }
  return { ...base(), type: 'ellipse', fill: null, stroke };
}

/** The box the shape and its stroke cover: left, top, width, height. */
function covered(node: RectFrame | EllipseFrame) {
  const view = new PackView();
  view.update([node], CONTEXT);
  const shape = view.display.children[0]!;
  const smooth = node.type === 'ellipse' || node.radius.some((radius) => radius > 0);
  let box: number[];
  if (smooth) {
    box = canvasCovered(canvasOf(shape));
  } else {
    const { x, y, width, height } = (shape.children[0] as Graphics).getLocalBounds();
    box = [x, y, width, height].map((value) => Math.round(value * 1e6) / 1e6);
  }
  view.destroy();
  return box;
}

describe('the alignment of the stroke of a box', () => {
  for (const type of ['rect', 'ellipse'] as const) {
    it(`covers the box inside, on its edge and outside it, for a ${type}`, () => {
      expect(covered(stroked(type, 4))).toEqual([0, 0, 40, 30]);
      expect(covered(stroked(type, 4, 'inside'))).toEqual([0, 0, 40, 30]);
      expect(covered(stroked(type, 4, 'center'))).toEqual([-2, -2, 44, 34]);
      expect(covered(stroked(type, 4, 'outside'))).toEqual([-4, -4, 48, 38]);
    });
  }

  it('holds an inside stroke to half the short side, and lets the others be as wide as asked', () => {
    // A stroke of 40 inside a box 30 high is held to 15 wide: it fills the box.
    expect(covered(stroked('rect', 40))).toEqual([0, 0, 40, 30]);
    expect(covered(stroked('rect', 40, 'center'))).toEqual([-20, -20, 80, 70]);
  });

  it('grows the corners with an outside stroke and takes them in with an inside one', () => {
    const rounded = (align?: StrokeAlign): RectFrame => ({
      ...(stroked('rect', 4, align) as RectFrame),
      radius: [8, 8, 8, 8],
    });
    const cornerOf = (align?: StrokeAlign): number => {
      const view = new PackView();
      view.update([rounded(align)], CONTEXT);
      const canvas = canvasOf(view.display.children[0]!);
      const stroke = canvas.painted.find((entry) => entry.action === 'stroke')!;
      view.destroy();
      // [x, y, width, height, top left, top right, bottom right, bottom left].
      return stroke.path[0]!.args[4]!;
    };
    expect(cornerOf()).toBe(6);
    expect(cornerOf('center')).toBe(8);
    expect(cornerOf('outside')).toBe(10);
  });

  it('is drawn again when only the alignment changes', () => {
    const view = new PackView();
    view.update([stroked('rect', 4)], CONTEXT);
    const graphics = view.display.children[0]!.children[0] as Graphics;
    expect(graphics.getLocalBounds().width).toBe(40);
    view.update([stroked('rect', 4, 'outside')], CONTEXT);
    expect(graphics.getLocalBounds().width).toBe(48);
    view.update([stroked('rect', 4)], CONTEXT);
    expect(graphics.getLocalBounds().width).toBe(40);
    view.destroy();
  });
});

describe('the shape of a pack ellipse', () => {
  /** The ellipses the shape is drawn with, as [centre x, centre y, radius x, radius y] each. */
  function ellipsesOf(node: EllipseFrame): number[][] {
    const view = new PackView();
    view.update([node], CONTEXT);
    const canvas = canvasOf(view.display.children[0]!);
    view.destroy();
    return canvas.painted.flatMap((paint) =>
      paint.path.filter((op) => op.method === 'ellipse').map((op) => [...op.args].slice(0, 4)),
    );
  }

  const fill = { kind: 'colour', r: 255, g: 255, b: 255, a: 1 } as const;

  it('is drawn with the radii of its box, the same for a circle and an oval', () => {
    const round = { ...(stroked('ellipse', 4) as EllipseFrame), width: 30, fill };
    // The fill, and the stroke on a path 2 inside the edge.
    expect(ellipsesOf(round)).toEqual([
      [15, 15, 15, 15],
      [15, 15, 13, 13],
    ]);
    const oval = { ...round, width: 40 };
    expect(ellipsesOf(oval)).toEqual([
      [20, 15, 20, 15],
      [20, 15, 18, 13],
    ]);
  });

  it('is a circle of the same size with the stroke on its edge or outside it', () => {
    const round = { ...(stroked('ellipse', 4, 'outside') as EllipseFrame), width: 30, fill };
    expect(ellipsesOf(round)).toEqual([
      [15, 15, 15, 15],
      [15, 15, 17, 17],
    ]);
    const view = new PackView();
    view.update([round], CONTEXT);
    const box = canvasCovered(canvasOf(view.display.children[0]!));
    expect([box[0], box[2]]).toEqual([-4, 38]);
    view.destroy();
  });
});

describe('the inward stroke and a box with a clear fill', () => {
  /** The strokes the view draws for `node` (a rounded box or an ellipse): the line and the clip. */
  function strokesOf(node: RectFrame | EllipseFrame) {
    const view = new PackView();
    view.update([node], CONTEXT);
    const canvas = canvasOf(view.display.children[0]!);
    view.destroy();
    return canvas.painted.filter((paint) => paint.action === 'stroke');
  }
  const CLEAR = { kind: 'colour', r: 255, g: 255, b: 255, a: 0 } as const;
  const ROUND: RectFrame['radius'] = [6, 6, 6, 6];

  it('is laid along the box’s own outline, inwards: twice as wide, cut to the box', () => {
    const [stroke, ...more] = strokesOf({
      ...(stroked('rect', 4, 'inward') as RectFrame),
      radius: ROUND,
    });
    expect(more).toEqual([]);
    expect(stroke!.lineWidth).toBe(8);
    // The path is the box itself, not one inset by half the width, and the cut is the box too.
    expect(stroke!.path).toHaveLength(1);
    expect(stroke!.path[0]!.args.slice(0, 2)).toEqual([0, 0]);
    expect(stroke!.path[0]!.args.slice(4)).toEqual([6, 6, 6, 6]);
    expect(stroke!.clip).toEqual(stroke!.path);
    const [ring] = strokesOf(stroked('ellipse', 4, 'inward') as EllipseFrame);
    expect(ring!.lineWidth).toBe(8);
    expect(ring!.clip).toEqual(ring!.path);
  });

  it('keeps the line width of the other alignments, and cuts nothing', () => {
    for (const align of ['inside', 'center', 'outside'] as const) {
      const [stroke] = strokesOf({
        ...(stroked('rect', 4, align) as RectFrame),
        radius: ROUND,
      });
      expect(stroke!.lineWidth, align).toBe(4);
      expect(stroke!.clip, align).toBeNull();
    }
  });

  for (const type of ['rect', 'ellipse'] as const) {
    for (const align of ['inside', 'center', 'outside', 'inward'] as const) {
      it(`strokes a ${type} with a clear fill once, ${align}`, () => {
        const node = {
          ...stroked(type, 4, align),
          fill: CLEAR,
          ...(type === 'rect' ? { radius: ROUND } : {}),
        };
        const strokes = strokesOf(node);
        expect(strokes).toHaveLength(1);
        // The path a fill that is not drawn would have left is not stroked with it.
        expect(strokes[0]!.path).toHaveLength(1);
      });
    }
  }
});
