/**
 * Where the score, the accuracy and the song progress pie sit: the top right
 * corner, the accuracy below the score and the pie left of the accuracy.
 *
 * The layout follows osu!lazer's legacy HUD components (`LegacyScoreCounter`,
 * `LegacyAccuracyCounter`, `LegacySongProgress` and their placement in
 * `LegacySkin`) (Copyright (c) ppy Pty Ltd, MIT Licence; see
 * THIRD_PARTY_NOTICES.md).
 */

import { SCORE_DIGITS, formatScore } from '../font-layout.ts';
import type { HudState } from '../types.ts';
import type { GlyphMap } from '../skin-textures.ts';
import { textHeight } from '../sprite-text.ts';

export const SCORE_SCALE = 0.96;
export const ACCURACY_SCALE = 0.6 * SCORE_SCALE;
/**
 * Margins as lazer writes them (score: horizontal 10; accuracy: horizontal
 * 17, vertical 9). osu!framework applies a drawable's margin in its own
 * space, so it is scaled by the drawable's scale; the constants below are in
 * skin pixels after that scaling. Checked against stable footage at
 * 1920x1080 with a real skin: score and accuracy digits and the pie centre within a
 * pixel or so. The score has a horizontal margin only: its top is the top of
 * the frame.
 */
export const SCORE_MARGIN = 10 * SCORE_SCALE;
export const ACCURACY_MARGIN_X = 17 * ACCURACY_SCALE;
const ACCURACY_MARGIN_Y = 9 * ACCURACY_SCALE;

/**
 * The top of the accuracy, in skin pixels: just below the score, whose
 * height depends on the font and on the digits it shows.
 */
export function accuracyTop(scoreFont: GlyphMap, score: number): number {
  return textHeight(scoreFont, formatScore(score, SCORE_DIGITS)) * SCORE_SCALE + ACCURACY_MARGIN_Y;
}

/**
 * The score as the skin's counter shows it: a whole number, never negative, and where the playback
 * keeps the roll-up of the play, the number it has rolled to.
 */
export function shownScore(state: Pick<HudState, 'score' | 'counters'>): number {
  return Math.max(0, Math.round(state.counters?.score ?? state.score));
}
