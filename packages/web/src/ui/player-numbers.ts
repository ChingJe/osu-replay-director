/**
 * How the numbers of the player values are typed and shown in the inspector's fields: a rank or a
 * place as a whole number (or `none`), a profile figure within its limits, the accuracy in percent.
 */

import { PLAYER_LIMITS } from '@ord/core';
import type { PlayerField } from '@ord/core';

/** How a number field is typed and shown. */
export interface NumberKind {
  /** Typed text as the stored number; null: none (when the field takes none); undefined: not a value of the field. */
  parse(raw: string): number | null | undefined;
  /** The stored number as typed. */
  format(value: number): string;
}

/** `value` to at most two decimals, without trailing zeros. */
const rounded = (value: number): string => String(Math.round(value * 100) / 100);

/** A whole number within `limits`. */
export function wholeNumber(limits: { min: number; max: number }, none: boolean): NumberKind {
  return {
    parse(raw) {
      if (none && /^(none|-|—)$/i.test(raw)) return null;
      const text = raw.replace(/[#,\s]/g, '');
      if (!/^\d+$/.test(text)) return undefined;
      const value = Number(text);
      return value >= limits.min && value <= limits.max ? value : undefined;
    },
    format: String,
  };
}

/** A number within `limits`, typed with `scale` times its stored size (accuracy is typed in percent). */
function decimalNumber(limits: { min: number; max: number }, scale = 1): NumberKind {
  return {
    parse(raw) {
      const text = raw.replace(/[%\s,]/g, '');
      if (!/^\d+(\.\d+)?$/.test(text)) return undefined;
      // To six decimals: 98.71 % is 0.9871, not 0.9871000000000001.
      const value = Math.round((Number(text) / scale) * 1e6) / 1e6;
      return value >= limits.min && value <= limits.max ? value : undefined;
    },
    format: (value) => rounded(value * scale),
  };
}

export const NUMBER_KINDS: Partial<Record<PlayerField, NumberKind>> = {
  globalRank: wholeNumber(PLAYER_LIMITS.rank, true),
  countryRank: wholeNumber(PLAYER_LIMITS.rank, true),
  place: wholeNumber(PLAYER_LIMITS.place, true),
  pp: decimalNumber(PLAYER_LIMITS.pp),
  accuracy: decimalNumber(PLAYER_LIMITS.accuracy, 100),
  level: decimalNumber(PLAYER_LIMITS.level),
  playCount: wholeNumber(PLAYER_LIMITS.playCount, false),
  playTime: wholeNumber(PLAYER_LIMITS.playTime, false),
  ppGain: decimalNumber(PLAYER_LIMITS.ppGain),
};
