/**
 * The grade of the results in its frame: the beatmap's picture in a circle under a dark cover (a
 * red one for a failed play), a light ring round it on a hard shadow, and the grade's letter in
 * its colour on top. The circle pops in and the letter, a little later, grows into place.
 */

import type { StyleNode } from '../../../types.ts';
import { inkCopy, rectInk } from '../../paper-draw.ts';
import { CLEAR, onChip } from '../../shared.ts';
import { brackets } from '../../bracket-draw.ts';
import { CUT_COLOURS } from '../../cut-draw.ts';
import { gemBezel, whenFlat, whenGem } from '../../gem-draw.ts';
import { tickHeight } from '../../tick-scale.ts';
import { ACCENT, RULE_COLOUR, num } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { cardText, unhandled } from './common.ts';
import type { PartContext } from './common.ts';
import type { CardTokens } from '../token-types.ts';

export interface GradeFrameSpec {
  readonly id: string;
  /** The circle's centre and radius, px of the frame. */
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  readonly circle: Timing;
  readonly letter: Timing;
}

/** Whether a look can draw its grade's frame and its pp as gems. */
export const drawsGems = (tokens: CardTokens): boolean => tokens.grade.kind === 'diamond';

/** The gem's setting round a diamond of half diagonal `middle`, its centre that far in. */
const bezelOf = (middle: number) => ({
  middle,
  line: middle + 14,
  outer: middle + 6,
  ridge: middle - 9,
  inner: middle - 26,
  claw: 30,
  reach: 26,
  glint: [0.28, 0.7] as const,
});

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
  const radius = style.kind === 'square' || style.kind === 'diamond' ? SQUARE_RADIUS : spec.radius;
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
    case 'square': {
      outer = radius + style.ring;
      const paperFrame: StyleNode = {
        type: 'rect',
        id: `${id}-frame`,
        width: outer * 2,
        height: outer * 2,
        fill: 'theme.surfaceSolid',
      };
      frame =
        paper.kind === 'none'
          ? [
              // A black frame all round the picture and a bar of the accent colour under it.
              {
                type: 'rect',
                id: `${id}-frame`,
                width: outer * 2,
                height: outer * 2,
                fill: 'theme.surfaceSolid',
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
              rectInk(
                paperFrame,
                paper.secondInk,
                paper.results.grade.off,
                'position',
                `${id}-ink`,
              ),
              paperFrame,
              inside(style.ring, false),
            ];
      break;
    }
    case 'diamond': {
      outer = radius + style.ring;
      const side = outer * 2;
      const middle = outer;
      // The picture is a square turned on its corner: as wide as the diamond inside the frame's
      // ring, and straightened again inside its group, which clips it.
      const inner = radius * 2;
      const turned = Math.floor(inner / Math.SQRT2);
      const at = (side - turned) / 2;
      const back = -(inner - turned) / 2;
      const diamond = (inset: number): (number | string)[][] => [
        [middle, inset],
        [side - inset, middle],
        [middle, side - inset],
        [inset, middle],
      ];
      const gem = gemBezel(`${id}-gem`, bezelOf(middle), ACCENT);
      frame = [
        whenFlat({
          type: 'polygon',
          id: `${id}-frame`,
          points: diamond(0),
          fill: 'theme.surfaceSolid',
          stroke: { width: 3, colour: CUT_COLOURS.light, join: 'miter' },
        }),
        ...gem.under.map(whenGem),
        {
          type: 'group',
          id: `${id}-inside`,
          x: at,
          y: at,
          width: turned,
          height: turned,
          rotate: 45,
          origin: ['50%', '50%'],
          clip: true,
          children: [
            {
              type: 'group',
              id: `${id}-straight`,
              x: back,
              y: back,
              width: inner,
              height: inner,
              rotate: -45,
              origin: ['50%', '50%'],
              children: picture(id, inner, false),
            },
          ],
        },
        whenFlat({
          type: 'polygon',
          id: `${id}-inner`,
          points: diamond(style.ring),
          stroke: { width: 1.5, colour: CUT_COLOURS.outline, join: 'miter' },
        }),
        ...gem.over.map(whenGem),
      ];
      break;
    }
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
    case 'reticle': {
      // A square picture in long brackets, a ring of ticks round the letter.
      const { reticle, frame: line, tag } = style;
      outer = radius + style.ring;
      const side = outer * 2;
      frame = [
        {
          type: 'group',
          id: `${id}-inside`,
          x: 0,
          y: 0,
          width: side,
          height: side,
          clip: true,
          radius: 0,
          children: picture(id, side, false),
        },
        {
          type: 'ellipse',
          id: 'reticle',
          x: outer - reticle.radius,
          y: outer - reticle.radius,
          width: 2 * reticle.radius,
          height: 2 * reticle.radius,
          fill: 'alpha(#000000, 0)',
          stroke: { width: 2, colour: 'alpha(theme.accent, 0.85)', align: 'inside' },
        },
        {
          type: 'repeat',
          id: 'reticle-ticks',
          count: reticle.ticks,
          max: reticle.ticks,
          x: outer,
          y: outer,
          width: 0,
          height: 0,
          item: {
            type: 'group',
            id: 'reticle-tick',
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            rotate: `index * ${360 / reticle.ticks}`,
            origin: [0, 0],
            children: [
              {
                type: 'rect',
                id: 'reticle-mark',
                x: -1,
                y: -(reticle.radius + 14),
                width: 2,
                height: tickHeight(reticle.ticks / 4, reticle.long, reticle.short),
                fill: 'theme.accent',
              },
            ],
          },
        },
        cardText(context, {
          id: `${id}-tag`,
          text: 'grade',
          x: tag.x,
          y: tag.y,
          size: tag.size,
          weight: 500,
          colour: 'theme.muted',
          flat: true,
          caption: true,
        }),
        brackets(`${id}-frame`, {
          x: -line.reach,
          y: -line.reach,
          width: side + 2 * line.reach,
          height: side + 2 * line.reach,
          arm: line.arm,
          stroke: line.stroke,
        }),
      ];
      break;
    }
    default:
      return unhandled('grade', style);
  }
  const thick = style.kind === 'thick';
  // The letter stands on the frame of the grade.
  const letter = onChip(
    cardText(context, {
      id: `${id}-letter`,
      text: '{play.grade}',
      x: cx,
      y: cy,
      align: 'center',
      valign: 'middle',
      size: `${num(style.kind === 'reticle' ? style.letterSize : radius)} * (${LETTER_SIZE})`,
      weight: 900,
      colour: tokens.inks.gradeLetter,
      font: 'display',
      // The letter of the thick frame leans and stands on a heavier hard shadow.
      ...(thick ? { shadow: { x: 8, y: 8, alpha: 1 } } : {}),
      extra: {
        opacity: `min(1, ${letterFade} * 3)`,
        scale: `0.6 + 0.4 * ${letterGrow}`,
        ...(thick ? { rotate: -6 } : {}),
      },
    }),
  );
  // On paper the letter has the second ink's copy of it before it.
  const printed =
    paper.kind === 'none' || style.kind !== 'square'
      ? [letter]
      : [inkCopy(letter, paper.results.grade.off, 'position', { colour: paper.secondInk }), letter];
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
