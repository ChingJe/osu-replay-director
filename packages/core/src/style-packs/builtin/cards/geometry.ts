/**
 * Where the intro cards stand in the 1920 × 1080 frame, and what is the same in every look: the
 * left edge and width of a card, the right edges its figures are aligned to, and the four bars
 * of the beatmap's difficulty with the colour each has everywhere.
 */

/** The left edge and the width of the banner and panel of a card. */
export const CARD_X = 300;
export const CARD_WIDTH = 1320;
/** The right edge of the figures on a banner, and of the labels over the chart. */
export const BANNER_RIGHT = 1584;
export const PANEL_RIGHT = 1590;

/** The bars of CS, AR, OD and HP, in the order the card lists them, with the value each is full at. */
export const ATTRIBUTE_BARS = [
  { name: 'AR', field: 'ar', detail: 'arMs', colour: '#7ee07a', full: 11 },
  { name: 'OD', field: 'od', detail: 'odMs', colour: '#b98cff', full: 11 },
  { name: 'CS', field: 'cs', detail: 'csPx', colour: '#ff7d7d', full: 10 },
  { name: 'HP', field: 'hp', detail: undefined, colour: '#6f9bff', full: 10 },
] as const;
