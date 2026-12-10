/**
 * How the numbers of a play are written as the values of the text tokens (`{pp}`, `{combo}`,
 * `{bpm}`…): the one set of formatters that the video's live text, the thumbnail and the file
 * name all use, so that the three write a value the same way. A number that is not known is
 * written as nothing (an empty text), never as a made-up figure. The accuracy, the grade, the
 * mods and the date have their own writers (`formatAccuracy`, `gradeLetter`, `modsToken`,
 * `zonedDateToken`).
 */

import { formatStars } from './star-colors.ts';

/** The pp as the token writes it: rounded, without `pp`; nothing where it is not known. */
export function ppToken(pp: number | null | undefined): string {
  return typeof pp === 'number' ? String(Math.round(pp)) : '';
}

/** A count (combo, misses, slider breaks) as the token writes it; nothing where it is not known. */
export function countToken(count: number | null | undefined): string {
  return typeof count === 'number' ? String(count) : '';
}

/** The BPM as the token writes it: rounded; nothing where it is not known. */
export function bpmToken(bpm: number | null | undefined): string {
  return typeof bpm === 'number' ? String(Math.round(bpm)) : '';
}

/** The star rating as the token writes it; nothing where it is not known. */
export function starsToken(stars: number | null | undefined): string {
  return typeof stars === 'number' ? formatStars(stars) : '';
}

/** The place on the leaderboard as the token writes it, without `#`; nothing where it is not known. */
export function placeToken(place: number | null | undefined): string {
  return typeof place === 'number' ? String(place) : '';
}
