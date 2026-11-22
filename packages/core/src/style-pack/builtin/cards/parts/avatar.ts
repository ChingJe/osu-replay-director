/**
 * The player's picture: a square with rounded corners on a hard shadow, or, for a player without
 * a picture (no osu! API, Auto), a tone the name gives (the same as on the HUD) with the name's
 * first letter.
 */

import type { StyleNode } from '../../../types.ts';
import { PLACEHOLDER_TONES } from '../../shared.ts';
import { cornerRadius, num } from '../expr.ts';
import { cardText, unhandled } from './common.ts';
import type { PartContext } from './common.ts';

/** The nodes of the picture, `size` px square, at the origin of their group. */
export function avatar(context: PartContext, id: string, size: number): StyleNode[] {
  const style = context.tokens.avatar;
  switch (style.kind) {
    case 'rounded': {
      const radius = cornerRadius(context.tokens, style.radiusCap);
      const standIn = 'player.avatar == null';
      return [
        {
          type: 'rect',
          id: `${id}-base`,
          width: size,
          height: size,
          radius,
          fill: 'theme.surfaceSolid',
          shadow: { x: 0, y: style.drop, blur: 0, colour: 'alpha(#000000, 0.45)' },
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
          fill: `pick(mod(hash(player.name), ${PLACEHOLDER_TONES.length}), ${PLACEHOLDER_TONES.join(', ')})`,
        },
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
        }),
      ];
    }
    default:
      return unhandled('avatar', style.kind);
  }
}
