/**
 * The inks of the Riso look, written once for its sets, cards and thumbnail: the black ink and
 * what follows the paper come from the theme, the print's own colours are fixed.
 */

// Not simply the text and the paper: a theme with light text on dark would swap them.
const DARK_TEXT = 'luma(theme.text) < luma(theme.surfaceSolid)';
export const RISO_DARKER = `(${DARK_TEXT} ? theme.text : theme.surfaceSolid)`;
export const RISO_LIGHTER = `(${DARK_TEXT} ? theme.surfaceSolid : theme.text)`;

export const RISO_INKS = Object.freeze({
  /** The black ink of small text on paper. */
  ink: 'theme.text',
  /** The blue slipped beside every plate, under the pink print. */
  secondInk: '#2f5bea',
  /** Text drawn straight on the picture, and its quieter form. */
  picture: {
    ink: `mix(${RISO_LIGHTER}, #ffffff, 0.28)`,
    muted: `mix(${RISO_LIGHTER}, ${RISO_DARKER}, 0.185)`,
  },
  /** The flat paper of the plates that carry no second ink, and of the bars that are spent. */
  flat: 'mix(theme.surfaceSolid, theme.text, 0.145)',
  /** Between the cells of a panel. */
  divider: 'alpha(theme.text, 0.15)',
  /** A miss printed on the picture. */
  miss: '#ff5a4f',
});
