/** Hairline takes its text away and draws its lines back, or closes them to their middles. */

import type { StyleNode } from '../../../../types.ts';
import { topmost, unclipped, walkDrawn } from '../card-parts.ts';
import { moved } from '../writer.ts';
import type { CardExits } from '../writer.ts';

/** A rect this thin or thinner is one of the lines. */
const LINE_PX = 3;

const thin = (size: unknown): boolean => typeof size === 'number' && size <= LINE_PX;

const isRule = (node: StyleNode): boolean =>
  node.type === 'rect' && (thin(node.height) || thin(node.width));

const isCurve = (node: StyleNode): boolean =>
  node.type === 'polygon' && node.close === 'none' && node.stroke !== undefined;

const isRing = (node: StyleNode): boolean => node.type === 'ellipse' && node.stroke !== undefined;

export const HAIRLINE_EXITS: CardExits = [
  {
    value: 'drawBack',
    label: 'Draw back',
    ms: 440,
    write({ card, move }) {
      walkDrawn(card, (node) => {
        if (isCurve(node)) {
          move(node, { trimEnd: 0 }, { at: 110, ms: 330, ease: 'in-out-cubic' });
          move(node, { opacity: 0 }, { at: 360, ms: 80, ease: 'linear' });
        } else if (isRule(node)) {
          const target = thin(node.width) ? { height: 0 } : { width: 0 };
          move(node, target, { at: 140, ms: 300, ease: 'in-out-cubic' });
        } else if (isRing(node)) {
          move(node, { opacity: 0 }, { at: 300, ms: 140, ease: 'linear' });
        }
      });
      for (const node of topmost(
        card,
        (leaf) => !isCurve(leaf) && !isRule(leaf) && !isRing(leaf),
      )) {
        move(node, { opacity: 0 }, { ms: 240, ease: 'in-quad' });
      }
    },
  },
  {
    value: 'closeIn',
    label: 'Close in',
    ms: 380,
    write({ card, move }) {
      walkDrawn(card, (node) => {
        if (!isRule(node)) return;
        const to = { scale: thin(node.width) ? [1, 0] : [0, 1] };
        move(node, to, { ms: 380, ease: 'in-out-cubic' });
      });
      for (const node of topmost(card, (leaf) => !isRule(leaf), unclipped)) {
        move(node, { translate: moved(node, 0, -22) }, { ms: 300 });
        move(node, { opacity: 0 }, { ms: 300, ease: 'linear' });
      }
    },
  },
];
