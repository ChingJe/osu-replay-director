/** The tokens most card looks share: their backgrounds, inks, chart, results and banner. */

import { ACCENT } from '../expr.ts';
import type { CardBackground, CardInks, ChartTokens, ResultsTokens } from '../token-types.ts';

/** The flat, dark background of the cards of most looks: near black, blurred and very dark. */
export const FLAT_BACKGROUND: CardBackground = { blur: 32, dim: 0.82, colour: '#0c0c0e' };

/** The colours of the pieces a look picks itself (`CardInks`), as most looks pick them. */
export const PLAIN_INKS: CardInks = {
  scoreTag: { fill: 'theme.text', ink: 'theme.surfaceSolid' },
  gradeLetter: 'play.grade.colour',
  country: { fill: 'alpha(theme.surfaceSolid, 0.92)', ink: 'theme.text' },
  version: ACCENT,
  stars: { fill: 'beatmap.stars.colour', ink: 'beatmap.stars.textColour' },
};

/** The difficulty chart straight on the card, its title a muted caption, as most looks draw it. */
export const PLAIN_CHART: ChartTokens = {
  kind: 'plain',
  scores: { titleY: 330, keyY: 536, chartY: 372 },
  graph: { titleY: 380, keyY: 384, chartY: 446 },
  title: { size: 20, weight: 700, colour: 'theme.muted' },
  key: {
    gap: 14,
    swatch: { width: 18, height: 10, y: 5, radius: 2 },
    name: { size: 17, weight: 700, colour: 'theme.muted' },
  },
};

/** The results' meters and the texts after the pp label, as most looks draw them. */
export const PLAIN_RESULTS: ResultsTokens = {
  meters: { kind: 'tint', radius: 5, alpha: 0.22 },
  ppTrail: { size: 30, gap: 22 },
};

/** The banner of the looks on square plates: no rule and no cut, on a dark tint. */
export const PLATE_BANNER = {
  kind: 'plate',
  rule: 0,
  cut: 0,
  tint: 'alpha(#000000, 0.42)',
} as const;
