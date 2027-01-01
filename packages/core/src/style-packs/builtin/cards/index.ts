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
import { FACET_CARD_TOKENS } from './looks/facet.ts';
import { HAIRLINE_CARD_TOKENS } from './looks/hairline.ts';
import { RISO_CARD_TOKENS } from './looks/riso.ts';
import { VISOR_CARD_TOKENS } from './looks/visor.ts';
import { ARC_PAIR } from './pair/arc.ts';
import { ARCADE_PAIR } from './pair/arcade.ts';
import { BLOCK_PAIR } from './pair/block.ts';
import { HAIRLINE_PAIR } from './pair/hairline.ts';
import { pairCards } from './pair/cards.ts';
import { RISO_PAIR } from './pair/riso.ts';
import { FACET_PAIR } from './pair/facet.ts';
import { VISOR_PAIR } from './pair/visor.ts';
import type { CardTokens } from './token-types.ts';
import { CARD_LOOKS } from './tokens.ts';
import { BLOCKS_BEATMAP } from './vertical/blocks-beatmap.ts';
import { BLOCKS_RESULTS } from './vertical/blocks-results.ts';
import { BRACKET_BEATMAP } from './vertical/bracket-beatmap.ts';
import { BRACKET_RESULTS } from './vertical/bracket-results.ts';
import { verticalBeatmapCard, verticalResultsCard } from './vertical/cards.ts';
import { CUT_BEATMAP } from './vertical/cut-beatmap.ts';
import { CUT_RESULTS } from './vertical/cut-results.ts';
import type { VerticalCardDrawing } from './vertical/drawing.ts';
import { LINES_BEATMAP } from './vertical/lines-beatmap.ts';
import { LINES_RESULTS } from './vertical/lines-results.ts';
import { PAPER_BEATMAP } from './vertical/paper-beatmap.ts';
import { PAPER_RESULTS } from './vertical/paper-results.ts';
import { PLAIN_BEATMAP } from './vertical/plain-beatmap.ts';
import { PLAIN_RESULTS } from './vertical/plain-results.ts';
import { SLABS_BEATMAP } from './vertical/slabs-beatmap.ts';
import { SLABS_RESULTS } from './vertical/slabs-results.ts';

const VERTICAL_CARDS: readonly (readonly [
  tokens: CardTokens,
  beatmap: VerticalCardDrawing,
  results: VerticalCardDrawing,
])[] = [
  [ARC_CARD_TOKENS, PLAIN_BEATMAP, PLAIN_RESULTS],
  [BLOCK_CARD_TOKENS, BLOCKS_BEATMAP, BLOCKS_RESULTS],
  [HAIRLINE_CARD_TOKENS, LINES_BEATMAP, LINES_RESULTS],
  [ARCADE_CARD_TOKENS, SLABS_BEATMAP, SLABS_RESULTS],
  [RISO_CARD_TOKENS, PAPER_BEATMAP, PAPER_RESULTS],
  [VISOR_CARD_TOKENS, BRACKET_BEATMAP, BRACKET_RESULTS],
  [FACET_CARD_TOKENS, CUT_BEATMAP, CUT_RESULTS],
];

/** The packs of the cards, a kind after the other and in each the looks in their order. */
export const CARD_MANIFESTS: readonly StylePackManifest[] = [
  ...CARD_LOOKS.map(playerCard),
  ...CARD_LOOKS.map(beatmapCard),
  ...CARD_LOOKS.map(resultsCard),
  ...VERTICAL_CARDS.flatMap(([tokens, beatmap, results]) => [
    verticalBeatmapCard(tokens, beatmap),
    verticalResultsCard(tokens, results),
  ]),
  ...pairCards(ARC_CARD_TOKENS, ARC_PAIR),
  ...pairCards(BLOCK_CARD_TOKENS, BLOCK_PAIR),
  ...pairCards(HAIRLINE_CARD_TOKENS, HAIRLINE_PAIR),
  ...pairCards(ARCADE_CARD_TOKENS, ARCADE_PAIR),
  ...pairCards(RISO_CARD_TOKENS, RISO_PAIR),
  ...pairCards(VISOR_CARD_TOKENS, VISOR_PAIR),
  ...pairCards(FACET_CARD_TOKENS, FACET_PAIR),
];
