/**
 * The built-in cards that are style packs: the same format a user's pack is written in. Each is
 * written from a description of the card's elements (`card-spec.ts`) by `cardPack`.
 */

import type { StylePackManifest } from '../../types.ts';
import { PLAYER_CARD_CLASSIC } from './player-card-classic.ts';
import { PLAYER_CARD_COMPACT } from './player-card-compact.ts';

/** The packs of the cards, in the order their styles are listed. */
export const SCENE_MANIFESTS: readonly StylePackManifest[] = [
  PLAYER_CARD_CLASSIC,
  PLAYER_CARD_COMPACT,
];
