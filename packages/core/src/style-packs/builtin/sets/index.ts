/**
 * The built-in sets of styles. A set has one pack for each of its thirteen elements,
 * all drawn in the same boxes (`geometry.ts`), named after the set; the sets differ in their
 * tokens (`tokens.ts`) and in how each generator draws its element.
 */

import type { StylePackManifest } from '../../types.ts';
import { ARC_TOKENS } from './arc.ts';
import { ARCADE_TOKENS } from './arcade.ts';
import { BLOCK_TOKENS } from './block.ts';
import { HAIRLINE_TOKENS } from './hairline.ts';
import { RISO_TOKENS } from './riso.ts';
import { accuracySet, bpmSet, scoreSet, starsSet } from './top-row.ts';
import { comboSet, ppSet } from './counters.ts';
import { healthSet } from './health.ts';
import { SET_ELEMENT_TYPES } from './geometry.ts';
import type { SetElementType } from './geometry.ts';
import { hitErrorSet } from './hit-error.ts';
import { keysSet } from './keys.ts';
import { modsSet } from './mods.ts';
import { leaderboardSet } from './leaderboard.ts';
import { playerInfoSet } from './player-info.ts';
import { FACET_TOKENS } from './facet.ts';
import { VISOR_TOKENS } from './visor.ts';
import { strainGraphSet } from './strain-graph.ts';
import type { SetTokens } from './token-types.ts';

/** The sets, in the order their packs are listed. */
export const SETS: readonly SetTokens[] = [
  ARC_TOKENS,
  BLOCK_TOKENS,
  HAIRLINE_TOKENS,
  ARCADE_TOKENS,
  RISO_TOKENS,
  VISOR_TOKENS,
  FACET_TOKENS,
];

/** The generator of each of the elements of a set. */
const GENERATORS: Readonly<Record<SetElementType, (tokens: SetTokens) => StylePackManifest>> = {
  health: healthSet,
  playerInfo: playerInfoSet,
  stars: starsSet,
  bpm: bpmSet,
  score: scoreSet,
  accuracy: accuracySet,
  strainGraph: strainGraphSet,
  leaderboard: leaderboardSet,
  keys: keysSet,
  combo: comboSet,
  hitError: hitErrorSet,
  pp: ppSet,
  mods: modsSet,
};

/** The packs of a set, in the order of the elements. */
export function setManifests(tokens: SetTokens): StylePackManifest[] {
  return SET_ELEMENT_TYPES.map((type) => GENERATORS[type](tokens));
}

/** Every pack of every set. */
export const SET_MANIFESTS: readonly StylePackManifest[] = SETS.flatMap(setManifests);
