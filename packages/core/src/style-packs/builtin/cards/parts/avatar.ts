/**
 * The player's picture: a square with rounded corners on a hard shadow, or, for a player without
 * a picture (no osu! API, Auto), a tone the name gives (the same as on the HUD) with the name's
 * first letter.
 */

import type { StyleNode } from '../../../types.ts';
import { PLACEHOLDER_TONES } from '../../shared.ts';
import { ACCENT, cornerRadius, num } from '../expr.ts';
import { cardText, unhandled } from './common.ts';
import type { PartContext } from './common.ts';

/** The frame of paper round a picture (see `avatar`). */
export interface PaperFrame {
  readonly frame: number;
  readonly off: number;
  readonly ink: string;
}

/** The nodes of the picture, `size` px square, at the origin of their group. */
export function avatar(
  context: PartContext,
  id: string,
  size: number,
  /** A frame of paper: how far it reaches past the picture, how far the second ink is in from it, and its colour. */
  paper?: PaperFrame,
): StyleNode[] {
  const { tokens } = context;
  const style = tokens.avatar;
  const radius = cornerRadius(tokens, style.radiusCap);
  const standIn = 'player.avatar == null';
  const tone = `pick(mod(hash(player.name), ${PLACEHOLDER_TONES.length}), ${PLACEHOLDER_TONES.join(', ')})`;
  const initial = (): StyleNode =>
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
    });
  switch (style.kind) {
    case 'rounded':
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
      ];
    case 'framed': {
      if (paper !== undefined) return paperFramedAvatar(id, size, paper, tone, initial());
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
          fill: '#0b0b0c',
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
      return unhandled('avatar', style.kind);
  }
}

/** The picture on a frame of paper with the second ink beside it, in place of the black frame and the accent bar. */
function paperFramedAvatar(
  id: string,
  size: number,
  paper: PaperFrame,
  tone: string,
  initial: StyleNode,
): StyleNode[] {
  const { frame, off } = paper;
  const outer = size + 2 * frame;
  return [
    {
      type: 'rect',
      id: `${id}-ink`,
      x: off - frame,
      y: off - frame,
      width: outer,
      height: outer,
      fill: paper.ink,
    },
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
