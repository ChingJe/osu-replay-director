/** The parameters and the background the built-in cards share. */

import type { StyleParam } from '../../types.ts';
import type { CardBackground } from './card-spec.ts';

/** The accent colour of a card: the theme's, unless the user chooses another. */
export const ACCENT_PARAM: StyleParam = {
  key: 'accent',
  kind: 'colour',
  label: 'Accent',
  default: 'accent',
  help: 'Theme accent follows the project theme (the thumbnail shares it). Custom keeps its own colour.',
};

/**
 * The intro cards' background: the beatmap's, blurred and dimmed, or a dark blue without a
 * picture. A card draws none itself; this is what the background clip under it starts with.
 */
export const CARD_BACKGROUND: CardBackground = { blur: 28, dim: 0.7, colour: '#0c1220' };

/**
 * The flat cards' background: the beatmap's, blurred and dark, or near black without a picture.
 */
export const FLAT_BACKGROUND: CardBackground = { blur: 32, dim: 0.82, colour: '#0c0c0e' };
