/**
 * Where a layer of the plan goes in the frame, as one 2D affine map: the clip's own scale, turn
 * and offset about the centre of its box, then its group's about the group's pivot. Plain
 * arithmetic on numbers, so that a frame is the same on every computer. Angles are degrees,
 * clockwise, y down; the plan's lengths are reference pixels (the 1920x1080 frame), the map's
 * are the output frame's (`scale` pixels per reference pixel).
 */

import type { Placement } from '@ord/core/edit';

/** The map `x' = a·x + c·y + tx`, `y' = b·x + d·y + ty` (PixiJS's `Matrix` order). */
export interface Affine {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly tx: number;
  readonly ty: number;
}

/** @internal Used by the tests of the maps only. */
export const IDENTITY: Affine = Object.freeze({ a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 });

/** `second` after `first`. */
export function chain(first: Affine, second: Affine): Affine {
  return {
    a: second.a * first.a + second.c * first.b,
    b: second.b * first.a + second.d * first.b,
    c: second.a * first.c + second.c * first.d,
    d: second.b * first.c + second.d * first.d,
    tx: second.a * first.tx + second.c * first.ty + second.tx,
    ty: second.b * first.tx + second.d * first.ty + second.ty,
  };
}

/**
 * Scales by `scale` and turns by `degrees` about `centre`, then moves by `offset`:
 * `p' = centre + offset + scale · R(degrees) · (p − centre)`.
 */
export function about(
  centre: readonly [number, number],
  scale: number,
  degrees: number,
  offset: readonly [number, number],
): Affine {
  const radians = (degrees * Math.PI) / 180;
  const cos = degrees === 0 ? 1 : Math.cos(radians);
  const sin = degrees === 0 ? 0 : Math.sin(radians);
  const a = scale * cos;
  const b = scale * sin;
  const c = 0 - scale * sin;
  const d = scale * cos;
  return {
    a,
    b,
    c,
    d,
    tx: centre[0] + offset[0] - (a * centre[0] + c * centre[1]),
    ty: centre[1] + offset[1] - (b * centre[0] + d * centre[1]),
  };
}

/** The point `p` after `m`. */
export function apply(m: Affine, p: readonly [number, number]): [number, number] {
  return [m.a * p[0] + m.c * p[1] + m.tx, m.b * p[0] + m.d * p[1] + m.ty];
}

/** The map that undoes `m`; null when `m` flattens the plane (a scale of 0). */
export function invert(m: Affine): Affine | null {
  const det = m.a * m.d - m.b * m.c;
  if (!(Math.abs(det) > 1e-12)) return null;
  const a = m.d / det;
  const b = -m.b / det;
  const c = -m.c / det;
  const d = m.a / det;
  return { a, b, c, d, tx: -(a * m.tx + c * m.ty), ty: -(b * m.tx + d * m.ty) };
}

/** Whether a placement draws its layer as it would outside any transform (no map is needed). */
export function isRest(placement: Readonly<Placement>): boolean {
  const { position, scale, rotation, crop, group } = placement;
  return (
    position[0] === 0 &&
    position[1] === 0 &&
    scale === 1 &&
    rotation === 0 &&
    crop[0] === 0 &&
    crop[1] === 0 &&
    crop[2] === 0 &&
    crop[3] === 0 &&
    group === null
  );
}

/**
 * The map of a layer with `placement` whose box has centre `centre` (reference pixels): the
 * layer's own scale, turn and position about the box's centre, then its group's about the pivot.
 * `perReference` is the frame's pixels per reference pixel; the result maps the layer's frame
 * pixels to the frame's.
 */
export function placementMap(
  placement: Readonly<Placement>,
  centre: readonly [number, number],
  perReference: number,
): Affine {
  const own = about(
    [centre[0] * perReference, centre[1] * perReference],
    placement.scale,
    placement.rotation,
    [placement.position[0] * perReference, placement.position[1] * perReference],
  );
  const { group } = placement;
  if (group === null) return own;
  const grouped = about(
    [group.pivot[0] * perReference, group.pivot[1] * perReference],
    group.scale,
    group.rotation,
    [group.position[0] * perReference, group.position[1] * perReference],
  );
  return chain(own, grouped);
}

/**
 * Where `placement` puts a layer whose box is `box` (reference pixels): the box's centre moved, its
 * size scaled and its turn (degrees), by the same map the export draws the layer with. A group's
 * similarity is included; a crop is not.
 */
export function placedBox(
  box: Readonly<{ x: number; y: number; width: number; height: number }>,
  placement: Readonly<Placement>,
): { rect: { x: number; y: number; width: number; height: number }; rotation: number } {
  const centre: [number, number] = [box.x + box.width / 2, box.y + box.height / 2];
  const map = placementMap(placement, centre, 1);
  const [x, y] = apply(map, centre);
  const scale = Math.hypot(map.a, map.b);
  const width = box.width * scale;
  const height = box.height * scale;
  return {
    rect: { x: x - width / 2, y: y - height / 2, width, height },
    rotation: (Math.atan2(map.b, map.a) * 180) / Math.PI,
  };
}

/**
 * The part of a box `{x, y, width, height}` (reference pixels) a crop `[left, top, right,
 * bottom]` (fractions of the box) leaves, in frame pixels; null when nothing is cropped.
 */
export function croppedBox(
  box: { x: number; y: number; width: number; height: number },
  crop: readonly [number, number, number, number],
  perReference: number,
): { x: number; y: number; width: number; height: number } | null {
  if (crop[0] === 0 && crop[1] === 0 && crop[2] === 0 && crop[3] === 0) return null;
  return {
    x: (box.x + crop[0] * box.width) * perReference,
    y: (box.y + crop[1] * box.height) * perReference,
    width: box.width * (1 - crop[0] - crop[2]) * perReference,
    height: box.height * (1 - crop[1] - crop[3]) * perReference,
  };
}
