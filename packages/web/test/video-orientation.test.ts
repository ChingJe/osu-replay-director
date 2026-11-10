import { groupD8Of } from '../../core/src/media/orientation.ts';
import { Texture, groupD8 } from 'pixi.js';
import { expect, it } from 'vitest';

/** The matrix `[a, b, c, d]` of each orientation (a stored point `(x, y)` is shown at `(a x + c y, b x + d y)`). */
const MATRICES = [
  [1, 0, 0, 1],
  [-1, 0, 0, 1],
  [-1, 0, 0, -1],
  [1, 0, 0, -1],
  [0, 1, 1, 0],
  [0, 1, -1, 0],
  [0, -1, -1, 0],
  [0, -1, 1, 0],
] as const;

/**
 * Where the corners of a texture of `rotate` (top left, top right, bottom right, bottom left of
 * the screen) sample it, from the texture's own coordinates, as PixiJS works them out.
 */
function sampledCorners(rotate: number): [number, number][] {
  const texture = new Texture({ source: Texture.EMPTY.source, rotate });
  const { x0, y0, x1, y1, x2, y2, x3, y3 } = texture.uvs;
  // Corners of the whole texture: 0 to 1, made -1 to 1.
  return [
    [x0, y0],
    [x1, y1],
    [x2, y2],
    [x3, y3],
  ].map(([x, y]) => [Math.round(x! * 2 - 1), Math.round(y! * 2 - 1)] as [number, number]);
}

it('maps every orientation to the groupD8 value that draws it upright', () => {
  const screen = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  for (const [orientation, [a, b, c, d]] of MATRICES.entries()) {
    const rotate = groupD8Of(orientation as 0);
    expect(Object.values(groupD8).includes(rotate), `value ${rotate}`).toBe(true);
    const sampled = sampledCorners(rotate);
    // The stored corner sampled at a screen corner is shown there.
    for (const [index, [x, y]] of sampled.entries()) {
      expect([a * x + c * y, b * x + d * y], `orientation ${orientation}, corner ${index}`).toEqual(
        screen[index],
      );
    }
  }
});
