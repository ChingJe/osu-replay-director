/**
 * The flags the application has, one for each country a player can have (the files of the
 * flag-icons package), and what a style pack reads of the flag of a country.
 */

import { COUNTRY_CODES } from '../../country-codes.ts';
import type { ImageRef, Value } from './values.ts';

const FLAG_CODES: ReadonlySet<string> = new Set(COUNTRY_CODES);

/** Width over height of the flags that are not 4:3: Switzerland's square, Nepal's own outline. */
const RATIOS: Readonly<Record<string, number>> = { CH: 1, NP: 393 / 480 };

/** The flag of `code` (ISO 3166-1 alpha-2, in capitals as osu! writes it); null when there is none. */
export function flagValue(code: unknown): ImageRef | null {
  return typeof code === 'string' && FLAG_CODES.has(code)
    ? { kind: 'image', source: 'flag', id: code }
    : null;
}

/** Width over height of the flag of `code`; 1 when there is none, so that a size made of it stays sound. */
export function flagRatio(code: unknown): number {
  return flagValue(code) === null ? 1 : (RATIOS[code as string] ?? 4 / 3);
}

/** What a HUD's values say of the player's country `code`. */
export function countryValues(code: string | null): Record<string, Value> {
  return {
    'player.country': code,
    'player.flag': flagValue(code),
    'player.flag.ratio': flagRatio(code),
  };
}
