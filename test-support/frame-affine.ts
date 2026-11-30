/**
 * Where a frame's nodes are drawn: the 2-D maps of a node's place, turn and scale, composed down
 * the tree, as the renderer puts them (a node turns and scales about its origin, and its
 * `translate` moves what is drawn in its parent's pixels without turning or scaling with it).
 * The checks of a frame (`set-pack-bounds.ts`, `frame-text-boxes.ts`) share them.
 */
import type { FrameNode } from '../packages/core/src/style-packs/run/frame-types.ts';

/** A 2-D affine map: x' = a x + c y + e, y' = b x + d y + f. */
export interface Map2 {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
}

export const IDENTITY: Map2 = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** `outer` after `inner`: the map that applies `inner` first. */
export function compose(outer: Map2, inner: Map2): Map2 {
  return {
    a: outer.a * inner.a + outer.c * inner.b,
    b: outer.b * inner.a + outer.d * inner.b,
    c: outer.a * inner.c + outer.c * inner.d,
    d: outer.b * inner.c + outer.d * inner.d,
    e: outer.a * inner.e + outer.c * inner.f + outer.e,
    f: outer.b * inner.e + outer.d * inner.f + outer.f,
  };
}

/**
 * A node's own map into its parent: the box's origin moves to its place (and by its translation),
 * then turn and scale.
 */
export function own(node: FrameNode): Map2 {
  const turn = (node.rotation * Math.PI) / 180;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const a = cos * node.scaleX;
  const b = sin * node.scaleX;
  const c = -sin * node.scaleY;
  const d = cos * node.scaleY;
  const [moveX, moveY] = node.translate ?? [0, 0];
  // The origin stays at (x + originX, y + originY): the map of the rest is about that point.
  const px = node.x + node.originX + moveX;
  const py = node.y + node.originY + moveY;
  return {
    a,
    b,
    c,
    d,
    e: px - a * node.originX - c * node.originY,
    f: py - b * node.originX - d * node.originY,
  };
}

/** The box that holds `points` after `map`: `[x0, y0, x1, y1]`. */
export function corners(
  map: Map2,
  points: readonly (readonly [number, number])[],
): [number, number, number, number] {
  const xs = points.map(([x, y]) => map.a * x + map.c * y + map.e);
  const ys = points.map(([x, y]) => map.b * x + map.d * y + map.f);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
