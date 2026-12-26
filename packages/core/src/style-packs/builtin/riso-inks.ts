/** The inks of Riso for its sets, cards and thumbnail: from the theme, or the print's own. */

// Not simply the text and the paper: a theme with light text on dark would swap them.
const DARK_TEXT = 'luma(theme.text) < luma(theme.surfaceSolid)';
export const RISO_DARKER = `(${DARK_TEXT} ? theme.text : theme.surfaceSolid)`;
export const RISO_LIGHTER = `(${DARK_TEXT} ? theme.surfaceSolid : theme.text)`;

const SECOND_INK = '#2a55e6';
// The blue reads better than the pink on a light plate only (WCAG luminance above 0.18).
const LIGHT_PLATE = `${DARK_TEXT} and luma(theme.surfaceSolid) > 0.18`;

/** `ink`, or `floor` where a picked plate colour makes it darker than that. */
const notBelow = (ink: string, floor: string) =>
  `(luma(${ink}) > luma(${floor}) ? ${ink} : ${floor})`;

export const RISO_INKS = Object.freeze({
  /** The black ink of small text on paper. */
  ink: 'theme.text',
  /** The blue slipped beside every plate, under the pink print. */
  secondInk: SECOND_INK,
  /** A unit that stands after a counter. */
  unit: `${LIGHT_PLATE} ? ${SECOND_INK} : theme.accent`,
  /** Text drawn straight on the picture, and its quieter form. */
  picture: {
    ink: notBelow(`mix(${RISO_LIGHTER}, #ffffff, 0.28)`, '#e8ebed'),
    muted: notBelow(`mix(${RISO_LIGHTER}, ${RISO_DARKER}, 0.185)`, '#b9bdc1'),
  },
  /** The flat paper of the plates that carry no second ink, and of the bars that are spent. */
  flat: 'mix(theme.surfaceSolid, theme.text, 0.145)',
  /** Between the cells of a panel. */
  divider: 'alpha(theme.text, 0.15)',
  /** A miss printed on the picture. */
  miss: '#ff5a4f',
});
