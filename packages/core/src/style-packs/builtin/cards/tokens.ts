/**
 * The tokens of the built-in card looks (`token-types.ts` says what each token is), one file per
 * look in `looks/`.
 */

import { ARC_CARD_TOKENS } from './looks/arc.ts';
import { ARCADE_CARD_TOKENS } from './looks/arcade.ts';
import { BLOCK_CARD_TOKENS } from './looks/block.ts';
import { FACET_CARD_TOKENS } from './looks/facet.ts';
import { HAIRLINE_CARD_TOKENS } from './looks/hairline.ts';
import { RISO_CARD_TOKENS } from './looks/riso.ts';
import { VISOR_CARD_TOKENS } from './looks/visor.ts';
import type { CardTokens } from './token-types.ts';

/** The looks of the cards, in the order their packs are listed. */
export const CARD_LOOKS: readonly CardTokens[] = [
  ARC_CARD_TOKENS,
  BLOCK_CARD_TOKENS,
  HAIRLINE_CARD_TOKENS,
  ARCADE_CARD_TOKENS,
  RISO_CARD_TOKENS,
  VISOR_CARD_TOKENS,
  FACET_CARD_TOKENS,
];
