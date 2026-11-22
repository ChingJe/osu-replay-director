/**
 * The grade of the results in its frame: the beatmap's picture in a circle under a dark cover (a
 * red one for a failed play), a light ring round it on a hard shadow, and the grade's letter in
 * its colour on top. The circle pops in and the letter, a little later, grows into place.
 */

import type { StyleNode } from '../../../types.ts';
import { num } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { cardText, unhandled } from './common.ts';
import type { PartContext } from './common.ts';

export interface GradeFrameSpec {
  readonly id: string;
  /** The circle's centre and radius, px of the frame. */
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  readonly circle: Timing;
  readonly letter: Timing;
}

/** The size of the letter as a share of the radius: SS is wider than the other grades. */
const LETTER_SIZE = "play.grade == 'SS' ? 1 : 1.36";

/** The nodes of the frame, in the coordinates of the card. */
export function gradeFrame(context: PartContext, spec: GradeFrameSpec): StyleNode[] {
  const { tokens, motions } = context;
  const style = tokens.grade;
  switch (style.kind) {
    case 'ring': {
      const { id, radius, cx, cy } = spec;
      const outer = radius + style.ring;
      const letterFade = motions.progress(spec.letter);
      const letterGrow = motions.progress(spec.letter, 'out-back(1.5)');
      return [
        {
          type: 'group',
          id: `${id}-circle`,
          x: cx - outer,
          y: cy - outer,
          width: outer * 2,
          height: outer * 2,
          ...motions.pop(1.2, spec.circle),
          children: [
            // The hard shadow of the ring: the same disc, lower and dark.
            {
              type: 'ellipse',
              id: `${id}-shadow`,
              y: style.ring,
              width: outer * 2,
              height: outer * 2,
              fill: 'alpha(#000000, 0.35)',
            },
            {
              type: 'ellipse',
              id: `${id}-ring`,
              width: outer * 2,
              height: outer * 2,
              fill: 'alpha(theme.text, 0.9)',
            },
            {
              type: 'group',
              id: `${id}-inside`,
              x: style.ring,
              y: style.ring,
              width: radius * 2,
              height: radius * 2,
              clip: true,
              radius: radius,
              children: [
                {
                  type: 'rect',
                  id: `${id}-base`,
                  width: radius * 2,
                  height: radius * 2,
                  fill: 'theme.surfaceSolid',
                },
                {
                  type: 'image',
                  id: `${id}-picture`,
                  src: 'beatmap.background',
                  fit: 'cover',
                  width: radius * 2,
                  height: radius * 2,
                },
                {
                  type: 'rect',
                  id: `${id}-cover`,
                  width: radius * 2,
                  height: radius * 2,
                  fill: 'play.failedAt != null ? alpha(#3c080c, 0.75) : alpha(#080a10, 0.5)',
                },
              ],
            },
          ],
        },
        cardText(context, {
          id: `${id}-letter`,
          text: '{play.grade}',
          x: cx,
          y: cy,
          align: 'center',
          valign: 'middle',
          size: `${num(radius)} * (${LETTER_SIZE})`,
          weight: 900,
          colour: 'play.grade.colour',
          font: 'display',
          extra: {
            opacity: `min(1, ${letterFade} * 3)`,
            scale: `0.6 + 0.4 * ${letterGrow}`,
          },
        }),
      ];
    }
    default:
      return unhandled('grade', style.kind);
  }
}
