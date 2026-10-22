/**
 * Star rating colours: every difficulty is shown in the colour of its star rating, on every
 * theme. The spectrum is osu!lazer's (MIT; its licence notice goes with the implementation);
 * the text colour on it follows our own contrast rule rather than lazer's.
 */

/**
 * The colour of a star rating, as a CSS hex colour (`#rrggbb`): osu!lazer's spectrum,
 * interpolated between its stops, clamped at both ends. Negative or non-finite ratings take the
 * lowest stop.
 */
export function starColor(_stars: number): string {
  throw new Error('not implemented');
}

/**
 * The text colour to draw on {@link starColor} for the same rating: black below 6.0, white from
 * 6.0 to below 7.0, `#ffd966` from 7.0 (the darkest part of the spectrum).
 */
export function starTextColor(_stars: number): string {
  throw new Error('not implemented');
}
