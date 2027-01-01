/**
 * The player's picture: a square with rounded corners on a hard shadow, or, for a player without
 * a picture (no osu! API, Auto), a tone the name gives (the same as on the HUD) with the name's
 * first letter.
 */

import type { StyleNode } from '../../../types.ts';
import { brackets } from '../../bracket-draw.ts';
import { CUT_COLOURS, CUT_INSET, CUT_STROKE, cutPoints } from '../../cut-draw.ts';
import { inkRect } from '../../paper-draw.ts';
import { PLACEHOLDER_TONES, onChip } from '../../shared.ts';
import { ACCENT, cornerRadius, num } from '../expr.ts';
import { cardText, unhandled } from './common.ts';
import type { PartContext } from './common.ts';
import type { BracketFrame } from '../card-bracket-tokens.ts';

/** How far the cut frame of a picture reaches round it. */
export const CUT_FRAME = 6;
/** The cut of a frame is this share of its side, to whole pixels: it grows with the picture. */
const CUT_SHARE = 0.15;

/** The cut of the frame round a picture of `size` px. */
export const cutOfFrame = (size: number): number => Math.round((size + 2 * CUT_FRAME) * CUT_SHARE);

/**
 * The frame of paper round a picture (see `avatar`): how far it reaches past the picture, how far
 * the second ink is in from it, and its colour; `none` for a look not on paper.
 */
export type PaperFrame =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'paper';
      readonly frame: number;
      readonly off: number | readonly [number, number];
      readonly ink: string;
    };

/** The nodes of the picture, `size` px square, at the origin of their group. */
export function avatar(
  context: PartContext,
  id: string,
  size: number,
  paper: PaperFrame,
  /** The brackets a look with them draws round the picture, when not its card's own size of them. */
  bracketFrame?: BracketFrame,
): StyleNode[] {
  const { tokens } = context;
  const style = tokens.avatar;
  const radius = cornerRadius(tokens, style.radiusCap);
  const standIn = 'player.avatar == null';
  const tone = `pick(mod(hash(player.name), ${PLACEHOLDER_TONES.length}), ${PLACEHOLDER_TONES.join(', ')})`;
  // The letter stands on the tone of the player's name.
  const initial = (): StyleNode =>
    onChip(
      cardText(context, {
        id: `${id}-initial`,
        visible: standIn,
        text: "{initial(player.name) ?? '?'}",
        x: num(size / 2),
        y: num(size / 2),
        align: 'center',
        valign: 'middle',
        size: Math.round(size * 0.5),
        weight: 900,
        colour: '#ffffff',
        font: 'display',
        flat: true,
        ...(tokens.displayItalic ? { italic: true } : {}),
      }),
    );
  switch (style.kind) {
    case 'rounded':
    case 'bracket': {
      const frame = bracketFrame ?? (style.kind === 'bracket' ? style.frame : undefined);
      return [
        {
          type: 'rect',
          id: `${id}-base`,
          width: size,
          height: size,
          radius,
          fill: 'theme.surfaceSolid',
          ...(style.drop > 0
            ? { shadow: { x: 0, y: style.drop, blur: 0, colour: 'alpha(#000000, 0.45)' } }
            : {}),
        },
        {
          type: 'image',
          id: `${id}-picture`,
          src: 'player.avatar',
          fit: 'cover',
          width: size,
          height: size,
          radius,
        },
        {
          type: 'rect',
          id: `${id}-standin`,
          visible: standIn,
          width: size,
          height: size,
          radius,
          fill: tone,
        },
        initial(),
        ...(style.kind === 'bracket' && frame !== undefined
          ? [
              brackets(`${id}-frame`, {
                x: -frame.reach,
                y: -frame.reach,
                width: size + 2 * frame.reach,
                height: size + 2 * frame.reach,
                arm: frame.arm,
                stroke: frame.stroke,
              }),
            ]
          : []),
      ];
    }
    case 'cut': {
      const outer = size + 2 * CUT_FRAME;
      const cut = cutOfFrame(size);
      return [
        {
          type: 'polygon',
          id: `${id}-frame`,
          x: -CUT_FRAME,
          y: -CUT_FRAME,
          points: cutPoints(outer, outer, cut, 'tl br', CUT_INSET),
          fill: 'theme.surfaceSolid',
          stroke: { width: CUT_STROKE, colour: CUT_COLOURS.outline, join: 'miter' },
        },
        {
          type: 'image',
          id: `${id}-picture`,
          src: 'player.avatar',
          fit: 'cover',
          width: size,
          height: size,
        },
        {
          type: 'rect',
          id: `${id}-standin`,
          visible: standIn,
          width: size,
          height: size,
          fill: tone,
        },
        initial(),
        {
          type: 'polygon',
          id: `${id}-bar`,
          x: -CUT_FRAME,
          y: -CUT_FRAME,
          points: [
            [0, 0],
            [cut - 6, 0],
            [0, cut - 6],
          ],
          fill: ACCENT,
        },
      ];
    }
    case 'framed': {
      if (paper.kind === 'paper') return paperFramedAvatar(id, size, paper, tone, initial());
      const frame = 6;
      const bar = 10;
      return [
        {
          type: 'rect',
          id: `${id}-frame`,
          x: -frame,
          y: -frame,
          width: size + 2 * frame,
          height: size + 2 * frame,
          fill: 'theme.surfaceSolid',
        },
        {
          type: 'image',
          id: `${id}-picture`,
          src: 'player.avatar',
          fit: 'cover',
          width: size,
          height: size,
        },
        {
          type: 'rect',
          id: `${id}-standin`,
          visible: standIn,
          width: size,
          height: size,
          fill: tone,
        },
        initial(),
        {
          type: 'rect',
          id: `${id}-bar`,
          x: -frame,
          y: size + frame,
          width: size + 2 * frame,
          height: bar,
          fill: ACCENT,
        },
      ];
    }
    case 'ring': {
      const ring = 4;
      const inset = 6;
      const inner = size - 2 * inset;
      return [
        {
          type: 'ellipse',
          id: `${id}-shadow`,
          x: -ring + style.drop,
          y: -ring + style.drop,
          width: size + 2 * ring,
          height: size + 2 * ring,
          fill: '#000000',
        },
        {
          type: 'ellipse',
          id: `${id}-ring`,
          x: -ring,
          y: -ring,
          width: size + 2 * ring,
          height: size + 2 * ring,
          fill: ACCENT,
        },
        {
          type: 'ellipse',
          id: `${id}-base`,
          x: inset,
          y: inset,
          width: inner,
          height: inner,
          fill: 'theme.surfaceSolid',
        },
        {
          type: 'image',
          id: `${id}-picture`,
          src: 'player.avatar',
          fit: 'cover',
          x: inset,
          y: inset,
          width: inner,
          height: inner,
          radius: inner / 2,
        },
        {
          type: 'ellipse',
          id: `${id}-standin`,
          visible: standIn,
          x: inset,
          y: inset,
          width: inner,
          height: inner,
          fill: tone,
        },
        initial(),
      ];
    }
    default:
      return unhandled('avatar', style);
  }
}

/** The picture on a frame of paper with the second ink beside it, in place of the black frame and the accent bar. */
function paperFramedAvatar(
  id: string,
  size: number,
  paper: Extract<PaperFrame, { readonly kind: 'paper' }>,
  tone: string,
  initial: StyleNode,
): StyleNode[] {
  const { frame, off } = paper;
  const outer = size + 2 * frame;
  return [
    inkRect(`${id}-ink`, { x: -frame, y: -frame, width: outer, height: outer }, paper.ink, off),
    {
      type: 'rect',
      id: `${id}-frame`,
      x: -frame,
      y: -frame,
      width: outer,
      height: outer,
      fill: 'theme.surfaceSolid',
    },
    {
      type: 'image',
      id: `${id}-picture`,
      src: 'player.avatar',
      fit: 'cover',
      width: size,
      height: size,
    },
    {
      type: 'rect',
      id: `${id}-standin`,
      visible: 'player.avatar == null',
      width: size,
      height: size,
      fill: tone,
    },
    initial,
  ];
}
