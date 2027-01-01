/** Arc leaves by the way it came in, or sinks where it stands. */

import type { StyleNode } from '../../../../types.ts';
import {
  find,
  idOf,
  isDivider,
  isGrade,
  isGradeFigure,
  isPanel,
  partsOf,
  sideOf,
  sideOfPlayer,
} from '../card-parts.ts';
import type { CardKind } from '../card-parts.ts';
import { moved } from '../writer.ts';
import type { CardExits } from '../writer.ts';

const LEFT_OF_PLAYER = ['avatar', 'name-block', 'avatar-offline', 'off-name-block'];
const RIGHT_OF_PLAYER = ['standing', 'play-info'];

/** What enters on its own inside the banner of a beatmap card. */
const IN_BANNER: Readonly<Record<string, readonly [number, number]>> = {
  titles: [-44, 0],
  'thumb-slot': [-36, 0],
  'stars-slot': [44, 0],
  'mods-slot': [44, 0],
  'ranked-slot': [44, 0],
};

/** The way a part goes back: the opposite of the way it came in. */
function back(kind: CardKind, node: StyleNode): readonly [number, number] {
  if (kind === 'results') {
    const ways = {
      top: [0, -30],
      'top-right': [0, -30],
      left: [-46, 0],
      right: [46, 0],
      middle: [0, idOf(node) === 'grade-mods' ? 26 : 0],
    } as const;
    return ways[sideOf(node)];
  }
  if (kind === 'vertical-results') return isGrade(node) ? [0, 0] : [0, 30];
  if (kind === 'player') {
    if (LEFT_OF_PLAYER.includes(idOf(node))) return [-44, 0];
    if (RIGHT_OF_PLAYER.includes(idOf(node))) return [44, 0];
  }
  const side = sideOfPlayer(node);
  if (side !== null) return side === 'left' ? [-44, 0] : [44, 0];
  if (isDivider(node)) return [0, 0];
  return isPanel(node) ? [0, 36] : [0, -36];
}

export const ARC_EXITS: CardExits = [
  {
    value: 'rewind',
    label: 'Rewind',
    ms: 360,
    write({ kind, card, move }) {
      const travel = { ms: 360, ease: 'ease-in-out' } as const;
      for (const part of partsOf(kind, card)) {
        const [dx, dy] = back(kind, part);
        move(part, { translate: moved(part, dx, dy) }, travel);
        move(part, { opacity: 0 }, { at: 90, ms: 270, ease: 'linear' });
        if (isGradeFigure(part)) move(part, { scale: 0.93 }, travel);
      }
      if (kind !== 'beatmap') return;
      for (const [id, offset] of Object.entries(IN_BANNER)) {
        move(find(card, id), { translate: [...offset] }, travel);
      }
    },
  },
  {
    value: 'sink',
    label: 'Sink',
    ms: 320,
    write({ kind, card, move }) {
      move(card, { translate: [0, 18] }, { ms: 320 });
      for (const part of partsOf(kind, card)) {
        move(part, { opacity: 0 }, { ms: 320, ease: 'linear' });
      }
    },
  },
];
