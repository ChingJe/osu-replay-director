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

/** The banner of `spec`. */
export function banner(context: PartContext, spec: BannerSpec): StyleNode {
  const { tokens, motions } = context;
  const { id, width, height } = spec;
  const style = tokens.banner;
  switch (style.kind) {
    case 'plate': {
      const radius = cornerRadius(tokens);
      const upper = [radius, radius, 0, 0];
      return {
        type: 'group',
        id,
        x: spec.x,
        y: spec.y,
        height,
        clip: true,
        ...motions.wipe(width, spec.wipe),
        children: [
          {
            type: 'rect',
            id: `${id}-base`,
            width,
            height,
            radius: upper,
            fill: 'theme.surfaceSolid',
          },
          {
            type: 'image',
            id: `${id}-image`,
            src: spec.image,
            fit: 'cover',
            width,
            height,
            radius: upper,
          },
          {
            type: 'rect',
            id: `${id}-tint`,
            width,
            height,
            radius: upper,
            fill: 'alpha(theme.surfaceSolid, 0.58)',
          },
          {
            type: 'rect',
            id: `${id}-rule`,
            y: num(height - style.rule),
            width,
            height: style.rule,
            fill: ACCENT,
          },
        ],
      };
    }
    default:
      return unhandled('banner', style.kind);
  }
}
