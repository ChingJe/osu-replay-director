/**
 * Star rating colours: every difficulty is shown in the colour of its star rating, on every
 * theme. The spectrum is osu!lazer's (MIT; its licence notice goes with the implementation);
 * the text colour on it follows our own contrast rule rather than lazer's.
 *
 * The spectrum's stops and the way it is sampled (rating as displayed, linear
 * interpolation of the sRGB channels between neighbouring stops, the first stop below the
 * lowest rating and the last one from the highest) are ported from osu!lazer's
 * `OsuColour.ForStarDifficulty` and osu!framework's `ColourUtils.SampleFromLinearGradient`.
 * Copyright (c) ppy Pty Ltd <contact@ppy.sh>, MIT licence (see THIRD_PARTY_NOTICES.md).
 */

/**
 * A star rating as osu!lazer shows it: rounded down to two decimals (5.999 is 5.99, so a map of
 * 6.9999 stars never shows 7.00), never below 0. The colour of the rating is taken from this
 * number, so the text and the colour always agree.
 */
export function shownStars(stars: number): number {
  // The small allowance keeps a value like 4.35 (434.999... after scaling) at 4.35.
  return Math.floor(Math.max(0, stars) * 100 + 1e-9) / 100;
}

/**
 * A star rating as text with two decimals, rounded down (see {@link shownStars}). Every text that
 * shows a star rating is written by this, so that one map never shows two ratings.
 */
export function formatStars(stars: number): string {
  return shownStars(stars).toFixed(2);
}

/** The spectrum's stops: rating → `[r, g, b]`. Two stops at 0.1 make a hard step to blue. */
const SPECTRUM: readonly (readonly [number, readonly [number, number, number]])[] = [
  [0.1, [0xaa, 0xaa, 0xaa]],
  [0.1, [0x42, 0x90, 0xfb]],
  [1.25, [0x4f, 0xc0, 0xff]],
  [2.0, [0x4f, 0xff, 0xd5]],
  [2.5, [0x7c, 0xff, 0x4f]],
  [3.3, [0xf6, 0xf0, 0x5c]],
  [4.2, [0xff, 0x80, 0x68]],
  [4.9, [0xff, 0x4e, 0x6f]],
  [5.8, [0xc6, 0x45, 0xb8]],
  [6.7, [0x65, 0x63, 0xde]],
  [7.7, [0x18, 0x15, 0x8e]],
  [9.0, [0x00, 0x00, 0x00]],
];

/** Text on the spectrum: dark ratings get white, the darkest ones a warm yellow. */
const TEXT_BLACK = '#000000';
const TEXT_WHITE = '#ffffff';
const TEXT_ON_DARK = '#ffd966';

/**
 * The rating as both functions see it: the number the text shows (rounded down to two decimals,
 * see `shownStars`), with negative and non-finite ratings taken as 0 so that they land on the
 * lowest stop.
 */
function displayed(stars: number): number {
  if (!Number.isFinite(stars) || stars < 0) return 0;
  return shownStars(stars);
}

function hex(channels: readonly number[]): string {
  return `#${channels.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The colour of a star rating, as a CSS hex colour (`#rrggbb`): osu!lazer's spectrum,
 * interpolated between its stops, clamped at both ends. Negative or non-finite ratings take the
 * lowest stop.
 */
export function starColor(stars: number): string {
  const rating = displayed(stars);
  const first = SPECTRUM[0]!;
  if (rating < first[0]) return hex(first[1]);
  for (let i = 0; i < SPECTRUM.length - 1; i++) {
    const [start, from] = SPECTRUM[i]!;
    const [end, to] = SPECTRUM[i + 1]!;
    if (rating >= start && rating < end) {
      const t = (rating - start) / (end - start);
      return hex(from.map((value, channel) => value + (to[channel]! - value) * t));
    }
  }
  return hex(SPECTRUM[SPECTRUM.length - 1]![1]);
}

/**
 * The text colour to draw on {@link starColor} for the same rating: black below 6.0, white from
 * 6.0 to below 7.0, `#ffd966` from 7.0 (the darkest part of the spectrum).
 */
export function starTextColor(stars: number): string {
  const rating = displayed(stars);
  if (rating < 6) return TEXT_BLACK;
  if (rating < 7) return TEXT_WHITE;
  return TEXT_ON_DARK;
}
