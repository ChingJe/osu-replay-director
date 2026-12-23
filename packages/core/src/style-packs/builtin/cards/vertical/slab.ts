import type { StyleNode } from '../../../types.ts';

/** A plate whose sides lean `lean` px to the right, up. */
export function slab(
  id: string,
  {
    width,
    height,
    lean,
  }: { readonly width: number; readonly height: number; readonly lean: number },
  fill: string,
): StyleNode {
  return {
    type: 'polygon',
    id,
    points: [
      [lean, 0],
      [width, 0],
      [width - lean, height],
      [0, height],
    ],
    fill,
  };
}
