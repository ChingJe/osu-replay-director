/**
 * The built-in sets of styles. A set has one pack for each of the twelve information elements,
 * all drawn in the same boxes (`geometry.ts`), named after the set; the sets differ in their
 * tokens (`tokens.ts`) and in how each generator draws its element.
 */

import type { StylePackManifest } from '../../types.ts';
import { ARC_TOKENS } from './arc.ts';
import { BLOCK_TOKENS } from './block.ts';
import { accuracySet, bpmSet, scoreSet, starsSet } from './top-row.ts';
import { comboSet, ppSet } from './counters.ts';
import { healthSet } from './health.ts';
import { hitErrorSet } from './hit-error.ts';
import { keysSet } from './keys.ts';
import { leaderboardSet } from './leaderboard.ts';
import { playerInfoSet } from './player-info.ts';
import { strainGraphSet } from './strain-graph.ts';
import type { SetTokens } from './tokens.ts';

/** The sets, in the order their packs are listed. */
export const SETS: readonly SetTokens[] = [ARC_TOKENS, BLOCK_TOKENS];

/** The generators of the twelve elements, in the order the elements are listed. */
const GENERATORS: readonly ((tokens: SetTokens) => StylePackManifest)[] = [
  healthSet,
  playerInfoSet,
  starsSet,
  bpmSet,
  scoreSet,
  accuracySet,
  strainGraphSet,
  leaderboardSet,
  keysSet,
  comboSet,
  hitErrorSet,
  ppSet,
];

/** The twelve packs of a set. */
export function setManifests(tokens: SetTokens): StylePackManifest[] {
  return GENERATORS.map((generate) => generate(tokens));
}

/** Every pack of every set. */
export const SET_MANIFESTS: readonly StylePackManifest[] = SETS.flatMap(setManifests);
