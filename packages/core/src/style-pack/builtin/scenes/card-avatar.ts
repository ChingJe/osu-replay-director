/**
 * The player's picture on a card: a ring in the accent colour round a plate, the picture cut to
 * a circle inside them, or, for a player without a picture, a disc in the tone the name gives
 * (the same as on the HUD) with the name's first letter.
 */

import { PLACEHOLDER_TONES } from '../shared.ts';
import { textNode } from './card-text.ts';
import type { StyleNode } from '../../types.ts';

/** The nodes of the avatar in a box of `width` × `height`: a circle as wide as the shorter side. */
export function avatarNodes(key: string, width: number, height: number): StyleNode[] {
  const diameter = Math.min(width, height);
  const ring = Math.max(3, diameter * 0.03);
  const centre = { x: width / 2, y: height / 2 };
  const plate = diameter / 2 - ring;
  const inner = diameter / 2 - ring * 1.6;
  const disc = (id: string, radius: number, fill: string): StyleNode => ({
    type: 'ellipse',
    id,
    x: centre.x - radius,
    y: centre.y - radius,
    width: radius * 2,
    height: radius * 2,
    fill,
  });
  const standIn = 'player.avatar == null';
  return [
    disc(`${key}ring`, diameter / 2, 'var(--accent)'),
    disc(`${key}plate`, plate, 'theme.surfaceSolid'),
    {
      type: 'image',
      id: `${key}picture`,
      src: 'player.avatar',
      fit: 'cover',
      x: centre.x - inner,
      y: centre.y - inner,
      width: inner * 2,
      height: inner * 2,
      radius: inner,
    },
    {
      ...disc(
        `${key}standin`,
        inner,
        `pick(mod(hash(player.name), ${PLACEHOLDER_TONES.length}), ${PLACEHOLDER_TONES.join(', ')})`,
      ),
      visible: standIn,
    },
    textNode({
      id: `${key}initial`,
      visible: standIn,
      text: "{initial(player.name) ?? '?'}",
      x: centre.x,
      y: centre.y,
      align: 'center',
      valign: 'middle',
      size: inner * 0.95,
      weight: 700,
      colour: '#ffffff',
      flat: true,
    }),
  ];
}
