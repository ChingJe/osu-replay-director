import type { StyleNode, StyleParam } from '../types.ts';

/** Nothing of a strain graph shows without strain sections: the beatmap's difficulty is not known. */
export const HAS_SECTIONS = '(length(strains) ?? 0) > 0';

export const DIM_PLAYED: StyleParam = {
  key: 'dimPlayed',
  kind: 'boolean',
  label: 'Dim the part played',
  default: false,
};

/** `colour` (an expression) with `share` of black mixed in while the option is on and `where` holds. */
export function dimmedIf(where: string, colour: string, share: number): string {
  return `(${where} and var(--dimPlayed) ? mix(${colour}, #000000, ${share}) : ${colour})`;
}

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
  readonly visible?: string;
  readonly paint: Partial<Pick<StyleNode, 'fill' | 'stroke'>>;
}): StyleNode {
  const node: StyleNode = {
    type: 'polygon',
    id: spec.id,
    ...(spec.visible === undefined ? {} : { visible: spec.visible }),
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

/**
 * The area under the curve up to `until` when `until` is before the first section's middle: the
 * curve is flat at the first section's height from the left edge, so the area is a rectangle.
 * (A list polygon cut before its first point has no point left, so it draws nothing; this draws
 * the first section alone as the one point at `until`.)
 */
export function leadNode(spec: {
  readonly id: string;
  readonly width: string;
  readonly y: string;
  readonly until: string;
  readonly bottom: string;
  readonly fill: string;
}): StyleNode {
  return {
    type: 'polygon',
    id: spec.id,
    each: 'take(strains, 1)',
    visible: `${spec.until} > 0 and ${spec.until} < 0.5 * ${spec.width} / length(strains)`,
    pointX: spec.until,
    pointY: spec.y,
    before: [
      [0, spec.bottom],
      [0, 'first.y'],
    ],
    after: [
      [spec.until, 'last.y'],
      [spec.until, spec.bottom],
    ],
    fill: spec.fill,
  };
}
