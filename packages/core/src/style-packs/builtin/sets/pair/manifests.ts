import type { StylePackManifest } from '../../../types.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairTokens } from '../variant-token-types.ts';
import { pairFigures, pairPlayer, pairSong } from './around.ts';
import { comparisonStyle } from './comparison.ts';

/** The styles of a look for videos of two plays, those of either shape. */
export function pairManifests(tokens: SetTokens, pair: PairTokens): StylePackManifest[] {
  return (['horizontal', 'vertical'] as const).flatMap((shape) =>
    [comparisonStyle, pairPlayer, pairFigures, pairSong].map((style) => style(tokens, pair, shape)),
  );
}
