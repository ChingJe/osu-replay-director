/** Arcade pulls its plates off along their slant, to both sides or all up to the right. */

import type { StyleNode } from '../../../../types.ts';
import {
  find,
  idOf,
  inUpperHalf,
  isGrade,
  isPanel,
  partsOf,
  sideOf,
  sideOfPlayer,
} from '../card-parts.ts';
import type { ExitScene, Step } from '../writer.ts';
import { moved } from '../writer.ts';
import type { CardExits } from '../writer.ts';

/** How much a plate rises for each px it travels to the side. */
const SLANT = 0.13;

/** Takes `node` `dx` px to the side and up the slant. */
function away(move: ExitScene['move'], node: StyleNode, dx: number, step: Step): void {
  move(node, { translate: moved(node, dx, Math.round(-dx * SLANT)) }, step);
}

/** The grade shrinks where it stands. */
function shrink(move: ExitScene['move'], node: StyleNode): void {
  move(node, { scale: 0.7 }, { at: 60, ms: 320 });
  move(node, { opacity: 0 }, { at: 160, ms: 220, ease: 'linear' });
}

/**
 * Far enough for a title as long as it may be to leave from the top left, and for the stars, at
 * the left end of the top right block, to leave to the right.
 */
const RESULTS_TRAVEL = { top: -1200, left: -900, right: 900, 'top-right': 1100 } as const;
/** As `top`, for the song in the middle of a results card of two plays: it has further to go. */
const CENTRED_TOP_TRAVEL = -1300;

function split({ kind, card, move, vanish }: ExitScene): void {
  const top = find(card, 'middle-table') === null ? RESULTS_TRAVEL.top : CENTRED_TOP_TRAVEL;
  const travel = { ...RESULTS_TRAVEL, top };
  for (const part of partsOf(kind, card)) {
    const pull = (dx: number, at: number) => {
      away(move, part, dx, { at, ms: 380 - at });
      vanish(part);
    };
    if (kind === 'results') {
      const side = sideOf(part);
      if (side === 'middle' && idOf(part) !== 'stars-plate') shrink(move, part);
      else {
        const dx = travel[side === 'middle' ? 'right' : side];
        pull(dx, side === 'left' || side === 'right' ? 40 : 0);
      }
    } else if (kind === 'vertical-results') {
      if (isGrade(part)) shrink(move, part);
      else {
        const upper = inUpperHalf(card, part);
        pull(upper ? 1150 : -1150, upper ? 0 : 60);
      }
    } else {
      // A long name of the left of two players starts too far left to be out by the usual way.
      const out = sideOfPlayer(part) === null ? 1700 : 1900;
      pull(isPanel(part) ? -1700 : out, isPanel(part) ? 60 : 0);
    }
  }
}

const RESULTS_DELAY = { right: 0, 'top-right': 0, middle: 50, top: 100, left: 100 } as const;

export const ARCADE_EXITS: CardExits = [
  { value: 'split', label: 'Split', ms: 380, write: split },
  {
    value: 'slideOut',
    label: 'Slide out',
    ms: 400,
    write({ kind, card, move, vanish }) {
      const dx = kind === 'vertical-results' ? 1150 : 1900;
      partsOf(kind, card).forEach((part, i) => {
        let at = isPanel(part) ? 80 : 0;
        if (kind === 'results') at = RESULTS_DELAY[sideOf(part)];
        else if (kind === 'vertical-results') at = Math.min(140, i * 14);
        away(move, part, dx, { at, ms: 400 - at });
        vanish(part);
      });
    },
  },
];
