import { describe, expect, it } from 'vitest';
import { groupD8Of, orientationMatrix } from '@ord/core';
import type { Orientation } from '@ord/core';
import { Rectangle, Texture, TextureSource } from 'pixi.js';
import { orientTransform, shownSize } from '../src/render/media/orient.ts';

/** Where the transform takes the point (x, y). */
function apply(t: readonly number[], x: number, y: number): [number, number] {
  return [t[0]! * x + t[2]! * y + t[4]!, t[1]! * x + t[3]! * y + t[5]!];
}

describe('orientTransform', () => {
  it('keeps a frame inside the rectangle of its shown size, whatever the turn', () => {
    for (const orientation of [0, 1, 2, 3, 4, 5, 6, 7] as const) {
      const t = orientTransform(orientation, 40, 10);
      const shown = shownSize(orientation, 40, 10);
      const corners = [apply(t, 0, 0), apply(t, 40, 0), apply(t, 0, 10), apply(t, 40, 10)];
      expect(Math.min(...corners.map(([x]) => x)), `${orientation}`).toBe(0);
      expect(Math.min(...corners.map(([, y]) => y)), `${orientation}`).toBe(0);
      expect(Math.max(...corners.map(([x]) => x)), `${orientation}`).toBe(shown.width);
      expect(Math.max(...corners.map(([, y]) => y)), `${orientation}`).toBe(shown.height);
    }
  });

  it('puts the stored top left corner where each turn puts it', () => {
    const where = (orientation: Orientation): [number, number] =>
      apply(orientTransform(orientation, 40, 10), 0, 0);
    expect(where(0)).toEqual([0, 0]);
    // A mirror across the vertical axis: it goes to the right.
    expect(where(1)).toEqual([40, 0]);
    // A half turn: to the bottom right.
    expect(where(2)).toEqual([40, 10]);
    // A quarter turn counter-clockwise (the tag of a phone held with its right side down): to the bottom left of a frame that is now tall.
    expect(where(7)).toEqual([0, 40]);
    // A quarter turn clockwise: to the top right.
    expect(where(5)).toEqual([10, 0]);
  });

  it('swaps the sides for the turns of a quarter', () => {
    expect(shownSize(5, 40, 10)).toEqual({ width: 10, height: 40 });
    expect(shownSize(2, 40, 10)).toEqual({ width: 40, height: 10 });
  });
});

describe('the rotation of a texture (PixiJS groupD8)', () => {
  it('shows the stored picture as the matrix of each orientation says, mirrors included', () => {
    const w = 8;
    const h = 2;
    for (const orientation of [0, 1, 2, 3, 4, 5, 6, 7] as const) {
      const shown = shownSize(orientation, w, h);
      const texture = new Texture({
        source: new TextureSource({ width: w, height: h }),
        frame: new Rectangle(0, 0, w, h),
        orig: new Rectangle(0, 0, shown.width, shown.height),
        rotate: groupD8Of(orientation),
      });
      // The stored point the texture's coordinates give at each corner of the shown rectangle
      // (top left, top right, bottom right, bottom left).
      const { uvs } = texture;
      const got = [
        [uvs.x0, uvs.y0],
        [uvs.x1, uvs.y1],
        [uvs.x2, uvs.y2],
        [uvs.x3, uvs.y3],
      ].map(([u, v]) => [Math.round(u! * w), Math.round(v! * h)]);
      // The matrix takes a stored point to where it is shown (then moved to be inside the shown
      // rectangle); inverted, it takes each shown corner to its stored point.
      const [a, b, c, d] = orientationMatrix(orientation);
      const moved = (x: number, y: number): [number, number] => [a * x + c * y, b * x + d * y];
      const stored = [
        [0, 0],
        [w, 0],
        [w, h],
        [0, h],
      ] as const;
      const places = stored.map(([x, y]) => moved(x, y));
      const minX = Math.min(...places.map(([x]) => x));
      const minY = Math.min(...places.map(([, y]) => y));
      const expected = [
        [0, 0],
        [shown.width, 0],
        [shown.width, shown.height],
        [0, shown.height],
      ].map(([sx, sy]) => {
        const found = stored.find(([x, y]) => {
          const [px, py] = moved(x, y);
          return px - minX === sx && py - minY === sy;
        })!;
        return [...found];
      });
      expect(got, `orientation ${orientation}`).toEqual(expected);
    }
  });
});
