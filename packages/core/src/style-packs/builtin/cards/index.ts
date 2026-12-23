/**
 * The built-in cards in the new looks: the same format a user's pack is written in, one pack for
 * each kind of card and look (`builtin:playerCard.arc`, `builtin:results.hairline`…), each
 * written from the look's tokens by the parts in `parts/`.
 */

import type { StylePackManifest } from '../../types.ts';
import { beatmapCard } from './beatmap-card.ts';
import { playerCard } from './player-card.ts';
import { resultsCard } from './results.ts';
import { ARC_CARD_TOKENS } from './looks/arc.ts';
import { CARD_LOOKS } from './tokens.ts';
import { verticalBeatmapCard, verticalResultsCard } from './vertical/cards.ts';
import { PLAIN_BEATMAP } from './vertical/plain-beatmap.ts';
import { PLAIN_RESULTS } from './vertical/plain-results.ts';

/** The packs of the cards, a kind after the other and in each the looks in their order. */
export const CARD_MANIFESTS: readonly StylePackManifest[] = [
  ...CARD_LOOKS.map(playerCard),
  ...CARD_LOOKS.map(beatmapCard),
  ...CARD_LOOKS.map(resultsCard),
  verticalBeatmapCard(ARC_CARD_TOKENS, PLAIN_BEATMAP),
  verticalResultsCard(ARC_CARD_TOKENS, PLAIN_RESULTS),
];
