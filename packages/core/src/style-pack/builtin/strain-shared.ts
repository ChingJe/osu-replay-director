import type { StyleNode } from '../types.ts';

/** Nothing of a strain graph shows without strain sections: the beatmap's difficulty is not known. */
export const HAS_SECTIONS = '(length(strains) ?? 0) > 0';

/**
 * A polygon over the strain sections, `width` wide (an expression): one point per section at its
 * middle, `y` the point's height. With `bottom` (the y of the baseline) it is the area under the
 * curve, from its left edge to `until` (the curve's own width when left out, else cut where it
 * crosses it), closed along the baseline; without it, the curve alone as an open line. `paint`
 * is the polygon's `fill` or `stroke`.
 */
export function curveNode(spec: {
  readonly id: string;
  readonly width: string;
  readonly y: string;
  readonly until?: string;
  readonly bottom?: string;
  readonly paint: Partial<Pick<StyleNode, 'fill' | 'stroke'>>;
}): StyleNode {
  const node: StyleNode = {
    type: 'polygon',
    id: spec.id,
    each: 'strains',
    pointX: `(index + 0.5) * ${spec.width} / count`,
    pointY: spec.y,
    ...(spec.until === undefined ? {} : { untilX: spec.until }),
    ...spec.paint,
  };
  if (spec.bottom === undefined) return { ...node, close: 'none' };
  const right = spec.until ?? spec.width;
  return {
    ...node,
    before: [
      [0, spec.bottom],
      [0, 'first.y'],
    ],
    after: [
      [right, 'last.y'],
      [right, spec.bottom],
    ],
  };
}
