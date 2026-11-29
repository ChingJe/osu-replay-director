/**
 * Where the shapes of a frame are drawn, as boxes in the frame's own coordinates: what a node's
 * turning and scaling (about its origin) and its parents' do to its box, and the stroke of a line
 * that runs half a stroke outside it. Text is left out: its width is the font's.
 */
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';

export interface Bounds {
  readonly id: string | null;
  readonly type: FrameNode['type'];
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** A 2-D affine map: x' = a x + c y + e, y' = b x + d y + f. */
interface Map2 {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
}

const IDENTITY: Map2 = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** `outer` after `inner`: the map that applies `inner` first. */
function compose(outer: Map2, inner: Map2): Map2 {
  return {
    a: outer.a * inner.a + outer.c * inner.b,
    b: outer.b * inner.a + outer.d * inner.b,
    c: outer.a * inner.c + outer.c * inner.d,
    d: outer.b * inner.c + outer.d * inner.d,
    e: outer.a * inner.e + outer.c * inner.f + outer.e,
    f: outer.b * inner.e + outer.d * inner.f + outer.f,
  };
}

/** A node's own map into its parent: the box's origin moves to its place, then turn and scale. */
function own(node: FrameNode): Map2 {
  const turn = (node.rotation * Math.PI) / 180;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const a = cos * node.scaleX;
  const b = sin * node.scaleX;
  const c = -sin * node.scaleY;
  const d = cos * node.scaleY;
  // The origin stays at (x + originX, y + originY): the map of the rest is about that point.
  const px = node.x + node.originX;
  const py = node.y + node.originY;
  return {
    a,
    b,
    c,
    d,
    e: px - a * node.originX - c * node.originY,
    f: py - b * node.originX - d * node.originY,
  };
}

function corners(map: Map2, points: readonly (readonly [number, number])[]): Bounds['x0'][] {
  const xs = points.map(([x, y]) => map.a * x + map.c * y + map.e);
  const ys = points.map(([x, y]) => map.b * x + map.d * y + map.f);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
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
  ]) as [number, number, number, number];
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
    if (node.type === 'polygon') {
      points = [];
      for (let at = 0; at < node.points.length; at += 2) {
        points.push([node.points[at]!, node.points[at + 1]!]);
      }
      // A line is centred on its path, so half its width is outside the points; the stroke is
      // scaled with the node (by the larger of the two axes, which bounds a stretched one).
      const scale = Math.max(Math.hypot(map.a, map.b), Math.hypot(map.c, map.d));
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
    const [x0, y0, x1, y1] = corners(map, points) as [number, number, number, number];
    found.push({
      id: node.id,
      type: node.type,
      x0: x0 - grow,
      y0: y0 - grow,
      x1: x1 + grow,
      y1: y1 + grow,
    });
  }
  return found;
}

/**
 * The shapes of `frame` drawn outside `box` (a pack's size, from the origin), one line each with
 * how far out; empty when none is. `tolerance` (px) is float noise that does not count.
 */
export function strays(
  box: { readonly width: number; readonly height: number },
  frame: readonly FrameNode[],
  tolerance = 0.01,
): string[] {
  return shapeBounds(frame)
    .filter(
      (shape) =>
        shape.x0 < -tolerance ||
        shape.y0 < -tolerance ||
        shape.x1 > box.width + tolerance ||
        shape.y1 > box.height + tolerance,
    )
    .map(
      (shape) =>
        `${shape.type}#${shape.id ?? '-'} [${shape.x0.toFixed(2)}, ${shape.y0.toFixed(2)}] to [${shape.x1.toFixed(2)}, ${shape.y1.toFixed(2)}] in ${box.width}x${box.height}`,
    );
}
