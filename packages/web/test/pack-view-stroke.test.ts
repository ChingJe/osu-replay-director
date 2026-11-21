/** Where a box's stroke is drawn: inside its box, on the edge or outside it. */
import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { EllipseFrame, RectFrame } from '@ord/core';

type StrokeAlign = NonNullable<RectFrame['stroke']>['align'];
import { PackView } from '../src/render/pack/pack-view.ts';
import type { PackTextMeasurer } from '../src/render/pack/pack-text.ts';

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
  const graphics = view.display.children[0]!.children[0] as Graphics;
  const { x, y, width, height } = graphics.getLocalBounds();
  view.destroy();
  return [x, y, width, height].map((value) => Math.round(value * 1e6) / 1e6);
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
      const graphics = view.display.children[0]!.children[0] as Graphics;
      const stroke = graphics.context.instructions.find((entry) => entry.action === 'stroke')!;
      const { shape } = (
        stroke.data as unknown as {
          path: { shapePath: { shapePrimitives: { shape: { radius: number } }[] } };
        }
      ).path.shapePath.shapePrimitives[0]!;
      view.destroy();
      return shape.radius;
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
  /** The primitives the shape is drawn with, by kind. */
  function primitivesOf(node: EllipseFrame): string[] {
    const view = new PackView();
    view.update([node], CONTEXT);
    const graphics = view.display.children[0]!.children[0] as Graphics;
    const kinds = graphics.context.instructions.flatMap((entry) => {
      const { path } = entry.data as unknown as {
        path: { shapePath: { shapePrimitives: { shape: { type: string } }[] } };
      };
      return path.shapePath.shapePrimitives.map((primitive) => primitive.shape.type);
    });
    view.destroy();
    return kinds;
  }

  const fill = { kind: 'colour', r: 255, g: 255, b: 255, a: 1 } as const;

  it('is a circle when its width and height are equal, and an ellipse otherwise', () => {
    const round = { ...(stroked('ellipse', 4) as EllipseFrame), width: 30, fill };
    expect(primitivesOf(round)).toEqual(['circle', 'circle']);
    const oval = { ...round, width: 40 };
    expect(primitivesOf(oval)).toEqual(['ellipse', 'ellipse']);
  });

  it('is a circle of the same size with the stroke on its edge or outside it', () => {
    const round = { ...(stroked('ellipse', 4, 'outside') as EllipseFrame), width: 30, fill };
    expect(primitivesOf(round)).toEqual(['circle', 'circle']);
    const view = new PackView();
    view.update([round], CONTEXT);
    const bounds = (view.display.children[0]!.children[0] as Graphics).getLocalBounds();
    expect([bounds.x, bounds.width]).toEqual([-4, 38]);
    view.destroy();
  });
});

describe('the inward stroke and a box with a clear fill', () => {
  /** The strokes the view draws for `node`: the style, and how many outlines the path has. */
  function strokesOf(node: RectFrame | EllipseFrame) {
    const view = new PackView();
    view.update([node], CONTEXT);
    const graphics = view.display.children[0]!.children[0] as Graphics;
    const found = graphics.context.instructions
      .filter((entry) => entry.action === 'stroke')
      .map((entry) => {
        const data = entry.data as unknown as {
          style: { alignment: number; width: number };
          path: { shapePath: { shapePrimitives: { shape: { x: number; width: number } }[] } };
        };
        return {
          style: data.style,
          outlines: data.path.shapePath.shapePrimitives.map((p) => p.shape),
        };
      });
    view.destroy();
    return found;
  }
  const CLEAR = { kind: 'colour', r: 255, g: 255, b: 255, a: 0 } as const;

  it('is laid by the renderer along the box’s own outline, inwards', () => {
    const [stroke, ...more] = strokesOf(stroked('rect', 4, 'inward'));
    expect(more).toEqual([]);
    expect(stroke!.style.alignment).toBe(1);
    // The path is the box itself, not one inset by half the width.
    expect(stroke!.outlines.map(({ x, width }) => [x, width])).toEqual([[0, 40]]);
    expect(covered(stroked('rect', 4, 'inward'))).toEqual([0, 0, 40, 30]);
    const [ring] = strokesOf(stroked('ellipse', 4, 'inward'));
    expect(ring!.style.alignment).toBe(1);
  });

  it('keeps the middle alignment of the other alignments', () => {
    for (const align of ['inside', 'center', 'outside'] as const) {
      const [stroke] = strokesOf(stroked('rect', 4, align));
      expect(stroke!.style.alignment, align).toBe(0.5);
    }
  });

  for (const type of ['rect', 'ellipse'] as const) {
    for (const align of ['inside', 'center', 'outside', 'inward'] as const) {
      it(`strokes a ${type} with a clear fill once, ${align}`, () => {
        const node = { ...stroked(type, 4, align), fill: CLEAR };
        const strokes = strokesOf(node);
        expect(strokes).toHaveLength(1);
        // The path a fill that is not drawn would have left is not stroked with it.
        expect(strokes[0]!.outlines).toHaveLength(1);
      });
    }
  }
});
