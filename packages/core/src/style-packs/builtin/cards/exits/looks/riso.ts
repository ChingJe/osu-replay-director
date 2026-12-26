/** Riso slips its two inks apart, or pulls the sheet away with the second ink late. */

import type { StyleNode } from '../../../../types.ts';
import { idOf, partsOf, topmost, walk } from '../card-parts.ts';
import { moved } from '../writer.ts';
import type { CardExits } from '../writer.ts';

/** What is printed in the second ink, by its id. */
const isSecondInk = (node: StyleNode): boolean => /(-ink|-shadow)($|-)/.test(idOf(node));

export const RISO_EXITS: CardExits = [
  {
    value: 'misprint',
    label: 'Misprint',
    ms: 420,
    write({ kind, card, move }) {
      const slip = { ms: 260, ease: 'out-cubic' } as const;
      for (const part of partsOf(kind, card)) {
        if (!isSecondInk(part)) move(part, { translate: moved(part, -10, -8) }, slip);
      }
      walk(card, (node) => {
        if (isSecondInk(node)) move(node, { translate: moved(node, 16, 14) }, slip);
      });
      for (const node of topmost(card, isSecondInk)) {
        move(node, { opacity: 0 }, { at: 300, ms: 50, ease: 'linear' });
      }
      for (const node of topmost(card, (leaf) => !isSecondInk(leaf))) {
        move(node, { opacity: 0 }, { at: 360, ms: 60, ease: 'linear' });
      }
    },
  },
  {
    value: 'sheetOut',
    label: 'Sheet out',
    ms: 420,
    write({ kind, card, move, vanish }) {
      const dx = kind === 'vertical-results' ? 1150 : 1900;
      const parts = partsOf(kind, card);
      for (const part of parts) {
        move(part, { translate: moved(part, dx, 0) }, { ms: 360 });
        vanish(part);
      }
      walk(card, (node) => {
        if (!isSecondInk(node) || parts.includes(node)) return;
        const behind = { translate: moved(node, -70, 0) };
        const caughtUp = { translate: moved(node, 0, 0) };
        move(node, behind, { ms: 190, ease: 'out-cubic', andThen: caughtUp });
      });
    },
  },
];
