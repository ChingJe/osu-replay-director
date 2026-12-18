/**
 * The faces a look draws its texts in, from its theme's fonts and its own weights and slant, and
 * what those faces measure (`theme/font-measures.ts`).
 */

import { ascent, figureWidths, nameGlyph } from '../../../theme/font-measures.ts';
import type { FigureWidths, FontFace } from '../../../theme/font-measures.ts';
import type { FontRole } from '../../../theme/theme.ts';
import type { CardTokens } from './token-types.ts';

/** The weight a text written at `weight` in the font of `role` is drawn at by the look. */
export function lookWeight(tokens: CardTokens, role: FontRole, weight: number): number {
  if (tokens.flatWeights !== undefined) return tokens.flatWeights[role];
  const own = role === 'display' || role === 'numbers' ? tokens.weights[role] : null;
  return own !== null && weight >= 800 ? own : weight;
}

function faceOf(tokens: CardTokens, role: FontRole, weight: number): FontFace {
  return {
    font: tokens.theme.fonts[role],
    weight: lookWeight(tokens, role, weight),
    italic: role === 'display' && tokens.displayItalic,
  };
}

/** The weight the cards write their figures (counts, scores, ranks) and names at. */
const HEAVY = 900;

/** The widths of the look's figures: its numbers font, heavy, or its own. */
export function lookFigures(tokens: CardTokens): FigureWidths {
  const figures = tokens.figures;
  switch (figures.kind) {
    case 'face':
      return figureWidths(faceOf(tokens, 'numbers', HEAVY));
    case 'own':
      return figures.widths;
  }
}

/** The average letter of a name on the look's player card. */
export function lookNameGlyph(tokens: CardTokens): number {
  const glyph = tokens.nameGlyph;
  switch (glyph.kind) {
    case 'face':
      return nameGlyph(faceOf(tokens, 'display', HEAVY));
    case 'own':
      return glyph.share;
  }
}

/** How far the letters of a body text written at `weight` rise above their baseline. */
export function lookAscent(tokens: CardTokens, weight: number): number {
  return ascent(faceOf(tokens, 'body', weight));
}
