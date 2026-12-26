/** Hairline takes its text away and draws its lines back, or closes them to their middles. */

import type { StyleNode } from '../../../../types.ts';
import { num } from '../../expr.ts';
import { topmost, unclipped, walkDrawn, walkDrawnIn } from '../card-parts.ts';
import { moved } from '../writer.ts';
import type { CardExits } from '../writer.ts';

/** A rect this thin or thinner is one of the lines. */
const LINE_PX = 3;

const thin = (size: unknown): boolean => typeof size === 'number' && size <= LINE_PX;

const isRule = (node: StyleNode): boolean =>
  node.type === 'rect' && (thin(node.height) || thin(node.width));

/** A ring narrower than this is an icon beside its words: what stays behind is the large rings. */
const LARGE_PX = 156;

const isStrokedLine = (node: StyleNode): boolean =>
  node.type === 'polygon' && node.close === 'none' && node.stroke !== undefined;

const isRing = (node: StyleNode): boolean =>
  node.type === 'ellipse' && node.stroke !== undefined && Number(node.width) >= LARGE_PX;

/** The curves of the charts, which a group reveals: a small icon is drawn so too, under none. */
function chartCurves(card: StyleNode): Map<StyleNode, StyleNode> {
  const found = new Map<StyleNode, StyleNode>();
  walkDrawnIn(card, (node, groups) => {
    const clip = groups.findLast((group) => group.clip === true);
    if (clip !== undefined && isStrokedLine(node)) found.set(node, clip);
  });
  return found;
}

/**
 * How far the middle of a rule `size` long moves to keep its start where it is while the rule
 * shrinks to nothing about its middle. A share is of `parent`'s width.
 */
function halfBack(size: unknown, parent: StyleNode): number | string {
  if (typeof size === 'number') return -size / 2;
  const share = /^([\d.]+)%$/.exec(String(size));
  const length = share
    ? `${num(Number(share[1]) / 100)} * (${String(parent.width)})`
    : String(size);
  return `(0 - (${length}) / 2)`;
}

export const HAIRLINE_EXITS: CardExits = [
  {
    value: 'drawBack',
    label: 'Draw back',
    ms: 440,
    write({ card, move }) {
      // A line is taken back by what is drawn of it once: a rule is scaled about its middle and
      // moved back, and a curve's group closes over it as it opened.
      const curves = chartCurves(card);
      const draw = { at: 110, ms: 330, ease: 'in-out-cubic' } as const;
      walkDrawnIn(card, (node, groups) => {
        if (curves.has(node)) {
          move(node, { opacity: 0 }, { at: 360, ms: 80, ease: 'linear' });
        } else if (isRule(node)) {
          const parent = groups.at(-1)!;
          const tall = thin(node.width);
          const target = {
            scale: tall ? [1, 0] : [0, 1],
            translate: tall
              ? moved(node, 0, halfBack(node.height, parent))
              : moved(node, halfBack(node.width, parent), 0),
          };
          move(node, target, { at: 140, ms: 300, ease: 'in-out-cubic' });
        } else if (isRing(node)) {
          move(node, { opacity: 0 }, { at: 300, ms: 140, ease: 'linear' });
        }
      });
      for (const clip of new Set(curves.values())) move(clip, { width: 0 }, draw);
      for (const node of topmost(
        card,
        (leaf) => !curves.has(leaf) && !isRule(leaf) && !isRing(leaf),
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
