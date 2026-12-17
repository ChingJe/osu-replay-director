/**
 * What the built-in thumbnail styles share: the player's avatar, a picture in a frame with a
 * ring, or a disc with the name's initial when there is no picture.
 */

import type { StyleNode } from '../../types.ts';
import { cutPoints } from '../cut-draw.ts';
import { PLACEHOLDER_TONES } from '../shared.ts';

const ROUNDED = 'nunito';

function text(spec: Record<string, unknown>): StyleNode {
  return { type: 'text', ...spec };
}

/**
 * The player's picture in a frame (`radius` px at the corners; half the size is a circle) with a
 * ring `ring` px wide in the accent, or a disc with the name's initial in a tone of the name.
 */
export function avatar(spec: {
  visible: string;
  x: number | string;
  y: number | string;
  size: number;
  radius: number;
  ring: number;
  /** The ring's colour (the accent when left out) and where its line falls (centred when left out). */
  ringColour?: string;
  ringAlign?: 'center' | 'inside';
  /** The ring is a square with its top left corner cut by this much (a ring with no round corners). */
  cut?: number;
  /** Nodes drawn first, under the picture's own (a frame). */
  under?: readonly StyleNode[];
  /** Nodes drawn last, over the ring (brackets). */
  over?: readonly StyleNode[];
}): StyleNode {
  const { size, radius } = spec;
  const standIn = 'player.avatar == null';
  const tone = `pick(mod(hash(token.player ?? ''), ${PLACEHOLDER_TONES.length}), ${PLACEHOLDER_TONES.join(', ')})`;
  const round = radius >= size / 2;
  return {
    type: 'group',
    id: 'avatar',
    visible: spec.visible,
    x: spec.x,
    y: spec.y,
    width: size,
    height: size,
    children: [
      ...(spec.under ?? []),
      {
        type: round ? 'ellipse' : 'rect',
        id: 'avatar-disc',
        visible: standIn,
        width: size,
        height: size,
        ...(round ? {} : { radius }),
        fill: tone,
      },
      text({
        id: 'avatar-initial',
        visible: standIn,
        text: "{initials(token.player ?? '?', 2)}",
        x: 0,
        y: 0,
        width: size,
        height: size,
        align: 'center',
        valign: 'middle',
        font: ROUNDED,
        size: Math.floor(size * 0.34),
        weight: 800,
        colour: '#ffffff',
      }),
      {
        type: 'image',
        id: 'avatar-picture',
        src: 'player.avatar',
        fit: 'cover',
        width: size,
        height: size,
        radius,
      },
      ...(spec.ring > 0
        ? [
            {
              type: round ? 'ellipse' : spec.cut === undefined ? 'rect' : 'polygon',
              id: 'avatar-ring',
              ...(spec.cut === undefined
                ? { width: size, height: size, ...(round ? {} : { radius }) }
                : { points: cutPoints(size, size, spec.cut, 'tl', spec.ring / 2) }),
              stroke: {
                width: spec.ring,
                colour: spec.ringColour ?? 'var(--accent)',
                // A polygon's line is always centred on its edge.
                ...(spec.cut === undefined
                  ? { align: spec.ringAlign ?? 'center' }
                  : { join: 'miter' }),
              },
            } as StyleNode,
          ]
        : []),
      ...(spec.over ?? []),
    ],
  };
}
