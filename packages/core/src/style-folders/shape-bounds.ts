/**
 * Where the shapes of a frame are drawn, as boxes in the frame's own coordinates: what a node's
 * turning and scaling (about its origin) and its parents' do to its box, and the stroke of a line
 * that runs half a stroke outside it. Text is left out: its width is the font's.
 */
import type { FrameNode } from '../style-packs/run/frame-types.ts';
import { IDENTITY, compose, corners, own } from './frame-affine.ts';
import type { Map2 } from './frame-affine.ts';

export interface Bounds {
  readonly id: string | null;
  readonly type: FrameNode['type'];
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  /** How much the node is scaled in the frame, by the larger of its two axes. */
  readonly scale: number;
  /** How far the line of a polygon reaches past its points, px of the frame (0 without a line). */
  readonly reach: number;
}

/**
 * `shapes` as a group that clips its children shows them: the part of each inside the group's own
 * box (`map` takes the group's coordinates into the frame's), none for a shape wholly outside it.
 * Only for a group that is not turned.
 */
function cutTo(shapes: Bounds[], map: Map2, group: FrameNode): Bounds[] {
  const [x0, y0, x1, y1] = corners(map, [
    [0, 0],
    [group.width, 0],
    [group.width, group.height],
    [0, group.height],
  ]);
  return shapes.flatMap((shape) => {
    const cut = {
      ...shape,
      x0: Math.max(shape.x0, x0),
      y0: Math.max(shape.y0, y0),
      x1: Math.min(shape.x1, x1),
      y1: Math.min(shape.y1, y1),
    };
    return cut.x0 < cut.x1 && cut.y0 < cut.y1 ? [cut] : [];
  });
}

/** The boxes of the shapes in `nodes`, with `parent` the map of the group they are in. */
export function shapeBounds(nodes: readonly FrameNode[], parent: Map2 = IDENTITY): Bounds[] {
  const found: Bounds[] = [];
  for (const node of nodes) {
    const map = compose(parent, own(node));
    if (node.type === 'group') {
      const inside = shapeBounds(node.children, map);
      found.push(...(node.clip && node.rotation === 0 ? cutTo(inside, map, node) : inside));
      continue;
    }
    if (node.type === 'text') continue;
    let points: [number, number][];
    let grow = 0;
    const scale = Math.max(Math.hypot(map.a, map.b), Math.hypot(map.c, map.d));
    if (node.type === 'polygon') {
      points = [];
      for (let at = 0; at < node.points.length; at += 2) {
        points.push([node.points[at]!, node.points[at + 1]!]);
      }
      // A line is centred on its path, so half its width is outside the points; the stroke is
      // scaled with the node (by the larger of the two axes, which bounds a stretched one).
      grow = node.stroke === null ? 0 : (node.stroke.width / 2) * scale;
    } else {
      points = [
        [0, 0],
        [node.width, 0],
        [node.width, node.height],
        [0, node.height],
      ];
    }
    if (points.length === 0) continue;
    const [x0, y0, x1, y1] = corners(map, points);
    found.push({
      id: node.id,
      type: node.type,
      x0: x0 - grow,
      y0: y0 - grow,
      x1: x1 + grow,
      y1: y1 + grow,
      scale,
      reach: grow,
    });
  }
  return found;
}

/** A side of a box. */
export type Edge = 'left' | 'top' | 'right' | 'bottom';

/**
 * How far `shape` reaches out of `box` (a pack's size, from the origin), px, and past which edge
 * it reaches farthest; 0 or less when it is inside.
 */
export function outsideBy(
  box: { readonly width: number; readonly height: number },
  shape: Bounds,
): { by: number; edge: Edge } {
  const sides: [Edge, number][] = [
    ['left', -shape.x0],
    ['top', -shape.y0],
    ['right', shape.x1 - box.width],
    ['bottom', shape.y1 - box.height],
  ];
  let [edge, by] = sides[0]!;
  for (const [side, out] of sides) {
    if (out > by) [edge, by] = [side, out];
  }
  return { by, edge };
}

/** How far out a shape may be before it is outside: float noise does not count, px. */
export const OUTSIDE_TOLERANCE = 0.01;

/**
 * The shapes of `frame` drawn outside `box` (a pack's size, from the origin), one line each with
 * how far out; empty when none is. `tolerance` (px) is float noise that does not count.
 */
/** @internal The checks of the built-in looks list what they find with it. */
export function strays(
  box: { readonly width: number; readonly height: number },
  frame: readonly FrameNode[],
  tolerance = OUTSIDE_TOLERANCE,
): string[] {
  return shapeBounds(frame)
    .filter((shape) => outsideBy(box, shape).by > tolerance)
    .map(
      (shape) =>
        `${shape.type}#${shape.id ?? '-'} [${shape.x0.toFixed(2)}, ${shape.y0.toFixed(2)}] to [${shape.x1.toFixed(2)}, ${shape.y1.toFixed(2)}] in ${box.width}x${box.height}`,
    );
}
