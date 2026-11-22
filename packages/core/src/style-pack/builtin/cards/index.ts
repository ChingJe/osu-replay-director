/**
 * The built-in cards in the new looks: the same format a user's pack is written in, one pack for
 * each kind of card and look (`builtin:playerCard.arc`…), each written from the look's tokens by
 * the parts in `parts/`.
 */

import type { StylePackManifest } from '../../types.ts';
import { BEATMAP_CARD_ARC } from './beatmap-card.ts';
import { PLAYER_CARD_ARC } from './player-card.ts';
import { RESULTS_ARC } from './results.ts';

/** The packs of the cards, in the order their styles are listed. */
export const CARD_MANIFESTS: readonly StylePackManifest[] = [
  PLAYER_CARD_ARC,
  BEATMAP_CARD_ARC,
  RESULTS_ARC,
];
