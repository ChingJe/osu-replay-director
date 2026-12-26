/** Facet parts along the cut of its corners, or slides off along it. */

import { inUpperHalf, isGradeFigure, isPanel, partsOf, sideOf } from '../card-parts.ts';
import type { ExitScene } from '../writer.ts';
import { moved } from '../writer.ts';
import type { CardExits } from '../writer.ts';

/** How far along the cut each half goes, px along either axis. */
const HALF = 110;

function upperHalf({ kind, card }: ExitScene, part: Parameters<typeof sideOf>[0]): boolean {
  if (kind === 'results') return ['right', 'top-right', 'top'].includes(sideOf(part));
  if (kind === 'vertical-results') return inUpperHalf(card, part);
  return !isPanel(part);
}

export const FACET_EXITS: CardExits = [
  {
    value: 'split',
    label: 'Split',
    ms: 380,
    write(scene) {
      const { kind, card, move } = scene;
      for (const part of partsOf(kind, card)) {
        if (isGradeFigure(part)) {
          move(part, { scale: 0.6 }, { ms: 380 });
          move(part, { opacity: 0 }, { at: 120, ms: 260, ease: 'linear' });
          continue;
        }
        const d = upperHalf(scene, part) ? HALF : -HALF;
        move(part, { translate: moved(part, d, -d) }, { ms: 380, ease: 'ease-in-out' });
        move(part, { opacity: 0 }, { at: 100, ms: 280, ease: 'linear' });
      }
    },
  },
  {
    value: 'slideOut',
    label: 'Slide out',
    ms: 360,
    write({ kind, card, move }) {
      const travel = { ms: 360, ease: 'ease-in-out' } as const;
      for (const part of partsOf(kind, card)) {
        if (isGradeFigure(part)) move(part, { scale: 0.6 }, travel);
        move(part, { translate: moved(part, 100, -100) }, travel);
        move(part, { opacity: 0 }, { at: 80, ms: 270, ease: 'linear' });
      }
    },
  },
];
