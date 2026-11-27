/**
 * The banner at the top of a card: a picture under a tint of the surface colour, with a rule in
 * the accent colour along its foot. It is a clipped group that grows from the left (`wipe`), so
 * the picture, the tint and the rule are all uncovered together.
 */

import { ACCENT, cornerRadius, num } from '../expr.ts';
import type { Timing } from '../motion.ts';
import type { StyleNode } from '../../../types.ts';
import { unhandled } from './common.ts';
import type { PartContext } from './common.ts';

export interface BannerSpec {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** An expression that gives the picture (an image value); no value leaves the base colour. */
  readonly image: string;
  readonly wipe: Timing;
}

/** A triangle in the colour of the background, laid over a corner of a plate to cut it. */
export function cornerCut(
  context: PartContext,
  spec: {
    readonly id: string;
    readonly x: number | string;
    readonly y: number | string;
    readonly size: number;
    readonly corner: 'top-left' | 'bottom-right';
  },
): StyleNode {
  const { size } = spec;
  const points =
    spec.corner === 'top-left'
      ? [
          [0, 0],
          [size, 0],
          [0, size],
        ]
      : [
          [num(-size), 0],
          [0, 0],
          [0, num(-size)],
        ];
  return {
    type: 'polygon',
    id: spec.id,
    x: spec.x,
    y: spec.y,
    points,
    fill: context.tokens.background.colour,
  };
}

/** The banner of `spec`. */
export function banner(context: PartContext, spec: BannerSpec): StyleNode {
  const { tokens, motions } = context;
  const { id, width, height } = spec;
  const style = tokens.banner;
  const radius = cornerRadius(tokens);
  const upper = style.kind === 'plate' ? [radius, radius, 0, 0] : 0;
  const picture: StyleNode[] = [
    { type: 'rect', id: `${id}-base`, width, height, radius: upper, fill: 'theme.surfaceSolid' },
    {
      type: 'image',
      id: `${id}-image`,
      src: spec.image,
      fit: 'cover',
      width,
      height,
      radius: upper,
    },
    { type: 'rect', id: `${id}-tint`, width, height, radius: upper, fill: style.tint },
  ];
  switch (style.kind) {
    case 'plate':
    case 'cut': {
      const rule: StyleNode[] =
        style.rule > 0
          ? [
              {
                type: 'rect',
                id: `${id}-rule`,
                y: num(height - style.rule),
                width,
                height: style.rule,
                fill: ACCENT,
              },
            ]
          : [];
      const node: StyleNode = {
        type: 'group',
        id,
        x: spec.x,
        y: spec.y,
        height,
        clip: true,
        ...motions.wipe(width, spec.wipe),
        children: [...picture, ...rule],
      };
      if (style.kind === 'plate') return node;
      // The corner is cut after the wipe: a group that holds both.
      return {
        type: 'group',
        id: `${id}-cut`,
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        children: [
          node,
          cornerCut(context, {
            id: `${id}-corner`,
            x: spec.x,
            y: spec.y,
            size: style.cut,
            corner: 'top-left',
          }),
        ],
      };
    }
    case 'lines': {
      // The picture between a line over it and the panel's line under it; the group reaches above
      // the picture so that the line over it is not clipped.
      const above = 20;
      return {
        type: 'group',
        id,
        x: spec.x,
        y: num(Number(spec.y) - above),
        height: height + above,
        clip: true,
        ...motions.wipe(width, spec.wipe),
        children: [
          {
            type: 'group',
            id: `${id}-at`,
            x: 0,
            y: above,
            width: 0,
            height: 0,
            children: [
              ...picture,
              { type: 'rect', id: `${id}-rule`, y: -14, width, height: 1, fill: 'theme.text' },
            ],
          },
        ],
      };
    }
    default:
      return unhandled('banner', style.kind);
  }
}
