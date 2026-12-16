/**
 * The inks of the Riso look, written once for its sets, cards and thumbnail: the black ink is the
 * theme's text colour (`RISO_THEME`), the rest are the colours the print adds to it.
 */

import { RISO_THEME } from '../../theme/theme.ts';

export const RISO_INKS = Object.freeze({
  /** The black ink of small text on paper. */
  ink: RISO_THEME.colours.text,
  /** The blue slipped beside every plate, under the pink print. */
  secondInk: '#2f5bea',
  /** Text drawn straight on the picture, and its quieter form. */
  onVideo: '#f1e9da',
  onVideoMuted: '#cdbfaa',
  /** The flat paper of the plates that carry no second ink, and of the bars that are spent. */
  flat: '#d3c8b2',
  /** A miss printed on the picture. */
  miss: '#ff5a4f',
});
