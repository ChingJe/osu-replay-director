/**
 * The grade of the results in its frame: the beatmap's picture in a circle under a dark cover (a
 * red one for a failed play), a light ring round it on a hard shadow, and the grade's letter in
 * its colour on top. The circle pops in and the letter, a little later, grows into place.
 */

import type { StyleNode } from '../../../types.ts';
import { movedExpression } from '../../paper-draw.ts';
import { CLEAR } from '../../shared.ts';
import { ACCENT, RULE_COLOUR, num } from '../expr.ts';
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

/** The radius of a square frame: the square is a little smaller than the circle it replaces. */
const SQUARE_RADIUS = 262;

/** The picture of the beatmap under a dark cover (a red one for a failed play), `size` px square. */
function picture(id: string, size: number, round: boolean): StyleNode[] {
  const shape = round ? { radius: size / 2 } : {};
  return [
    {
      type: 'rect',
      id: `${id}-base`,
      width: size,
      height: size,
      fill: 'theme.surfaceSolid',
      ...shape,
    },
    {
      type: 'image',
      id: `${id}-picture`,
      src: 'beatmap.background',
      fit: 'cover',
      width: size,
      height: size,
      ...shape,
    },
    {
      type: 'rect',
      id: `${id}-cover`,
      width: size,
      height: size,
      fill: 'play.failedAt != null ? alpha(#3c080c, 0.75) : alpha(#080a10, 0.5)',
    },
  ];
}

/** The nodes of the frame, in the coordinates of the card. */
export function gradeFrame(context: PartContext, spec: GradeFrameSpec): StyleNode[] {
  const { tokens, motions } = context;
  const style = tokens.grade;
  const { paper } = tokens;
  const { id, cx, cy } = spec;
  const radius = style.kind === 'square' ? SQUARE_RADIUS : spec.radius;
  const letterFade = motions.progress(spec.letter);
  const letterGrow = motions.progress(spec.letter, 'out-back(1.5)');
  const inside = (at: number, round: boolean): StyleNode => ({
    type: 'group',
    id: `${id}-inside`,
    x: at,
    y: at,
    width: radius * 2,
    height: radius * 2,
    clip: round,
    ...(round ? { radius } : {}),
    children: picture(id, radius * 2, round),
  });
  let outer: number;
  let frame: StyleNode[];
  switch (style.kind) {
    case 'ring':
      outer = radius + style.ring;
      frame = [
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
        inside(style.ring, true),
      ];
      break;
    case 'square':
      outer = radius + style.ring;
      frame =
        paper === undefined
          ? [
              // A black frame all round the picture and a bar of the accent colour under it.
              {
                type: 'rect',
                id: `${id}-frame`,
                width: outer * 2,
                height: outer * 2,
                fill: '#0b0b0c',
              },
              inside(style.ring, false),
              {
                type: 'rect',
                id: `${id}-bar`,
                y: outer * 2,
                width: outer * 2,
                height: 12,
                fill: ACCENT,
              },
            ]
          : [
              // A frame of paper with the second ink beside it.
              {
                type: 'rect',
                id: `${id}-ink`,
                x: paper.results.grade.off,
                y: paper.results.grade.off,
                width: outer * 2,
                height: outer * 2,
                fill: paper.secondInk,
              },
              {
                type: 'rect',
                id: `${id}-frame`,
                width: outer * 2,
                height: outer * 2,
                fill: 'theme.surfaceSolid',
              },
              inside(style.ring, false),
            ];
      break;
    case 'thin':
      // A thin line round the picture, and a fainter one a little way out.
      outer = radius + style.ring;
      frame = [
        {
          type: 'ellipse',
          id: `${id}-outer`,
          width: outer * 2,
          height: outer * 2,
          fill: CLEAR,
          stroke: { width: 1, colour: RULE_COLOUR, align: 'inside' },
        },
        inside(style.ring, true),
        {
          type: 'ellipse',
          id: `${id}-line`,
          x: style.ring,
          y: style.ring,
          width: radius * 2,
          height: radius * 2,
          fill: CLEAR,
          stroke: { width: 1, colour: 'theme.text', align: 'inside' },
        },
      ];
      break;
    case 'thick':
      outer = radius + style.ring;
      frame = [
        {
          type: 'ellipse',
          id: `${id}-shadow`,
          x: 6,
          y: 6,
          width: outer * 2,
          height: outer * 2,
          fill: '#000000',
        },
        {
          type: 'ellipse',
          id: `${id}-ring`,
          width: outer * 2,
          height: outer * 2,
          fill: 'play.failedAt != null ? theme.judgement.miss : var(--accent)',
        },
        inside(style.ring, true),
      ];
      break;
    default:
      return unhandled('grade', style.kind);
  }
  const thick = style.kind === 'thick';
  const letter = cardText(context, {
    id: `${id}-letter`,
    text: '{play.grade}',
    x: cx,
    y: cy,
    align: 'center',
    valign: 'middle',
    size: `${num(radius)} * (${LETTER_SIZE})`,
    weight: 900,
    colour: paper === undefined ? 'play.grade.colour' : 'theme.accent',
    font: 'display',
    // The letter of the thick frame leans and stands on a heavier hard shadow.
    ...(thick ? { shadow: { x: 8, y: 8, alpha: 1 } } : {}),
    extra: {
      opacity: `min(1, ${letterFade} * 3)`,
      scale: `0.6 + 0.4 * ${letterGrow}`,
      ...(thick ? { rotate: -6 } : {}),
    },
  });
  // On paper the letter has the second ink's copy of it before it.
  const printed =
    paper === undefined || style.kind !== 'square'
      ? [letter]
      : [
          {
            ...letter,
            id: `${id}-letter-ink`,
            colour: paper.secondInk,
            x: movedExpression(cx, paper.results.grade.off),
            y: movedExpression(cy, paper.results.grade.off),
          },
          letter,
        ];
  return [
    {
      type: 'group',
      id: `${id}-circle`,
      x: cx - outer,
      y: cy - outer,
      width: outer * 2,
      height: outer * 2,
      ...motions.pop(1.2, spec.circle),
      children: frame,
    },
    ...printed,
  ];
}
