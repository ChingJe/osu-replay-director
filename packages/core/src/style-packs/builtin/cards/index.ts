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
import { ARCADE_CARD_TOKENS } from './looks/arcade.ts';
import { BLOCK_CARD_TOKENS } from './looks/block.ts';
import { HAIRLINE_CARD_TOKENS } from './looks/hairline.ts';
import { CARD_LOOKS } from './tokens.ts';
import { BLOCKS_BEATMAP } from './vertical/blocks-beatmap.ts';
import { BLOCKS_RESULTS } from './vertical/blocks-results.ts';
import { verticalBeatmapCard, verticalResultsCard } from './vertical/cards.ts';
import { LINES_BEATMAP } from './vertical/lines-beatmap.ts';
import { LINES_RESULTS } from './vertical/lines-results.ts';
import { PLAIN_BEATMAP } from './vertical/plain-beatmap.ts';
import { PLAIN_RESULTS } from './vertical/plain-results.ts';
import { SLABS_BEATMAP } from './vertical/slabs-beatmap.ts';
import { SLABS_RESULTS } from './vertical/slabs-results.ts';

/** The looks with cards for vertical videos. */
const VERTICAL_LOOKS = [
  { tokens: ARC_CARD_TOKENS, beatmap: PLAIN_BEATMAP, results: PLAIN_RESULTS },
  { tokens: BLOCK_CARD_TOKENS, beatmap: BLOCKS_BEATMAP, results: BLOCKS_RESULTS },
  { tokens: HAIRLINE_CARD_TOKENS, beatmap: LINES_BEATMAP, results: LINES_RESULTS },
  { tokens: ARCADE_CARD_TOKENS, beatmap: SLABS_BEATMAP, results: SLABS_RESULTS },
] as const;

/** The packs of the cards, a kind after the other and in each the looks in their order. */
export const CARD_MANIFESTS: readonly StylePackManifest[] = [
  ...CARD_LOOKS.map(playerCard),
  ...CARD_LOOKS.map(beatmapCard),
  ...CARD_LOOKS.map(resultsCard),
  ...VERTICAL_LOOKS.flatMap(({ tokens, beatmap, results }) => [
    verticalBeatmapCard(tokens, beatmap),
    verticalResultsCard(tokens, results),
  ]),
];
