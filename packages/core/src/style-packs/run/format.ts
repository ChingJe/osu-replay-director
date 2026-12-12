/** The functions that write a number as text (`fixed`, `thousands`, `pad`). */

import { STYLE_PACK_LIMITS } from '../../styles/style-pack-limits.ts';

/** `value` with `digits` decimals (0–20). */
export function fixed(value: number, digits: number): string {
  const n = Math.min(20, Math.max(0, Math.round(digits)));
  const text = value.toFixed(n);
  // `-0.00` is how the engine writes a small negative; a score shows no such sign.
  return /^-0(?:\.0*)?$/.test(text) ? text.slice(1) : text;
}

/**
 * `value` rounded to a whole number, with `separator` (a comma unless given) between thousands.
 * A separator of more than `STYLE_PACK_LIMITS.separatorChars` characters (code points) gives
 * null: a separator is a mark, not a text to build.
 */
export function thousands(value: number, separator = ','): string | null {
  if (Array.from(separator).length > STYLE_PACK_LIMITS.separatorChars) return null;
  const rounded = Math.round(value);
  const digits = String(Math.abs(rounded));
  let grouped = '';
  for (let at = 0; at < digits.length; at++) {
    if (at > 0 && (digits.length - at) % 3 === 0) grouped += separator;
    grouped += digits[at];
  }
  return rounded < 0 ? `-${grouped}` : grouped;
}

/** `value` rounded to a whole number, with zeros in front up to `width` digits (at most 20). */
export function pad(value: number, width: number): string {
  const rounded = Math.round(value);
  const digits = String(Math.abs(rounded)).padStart(
    Math.min(20, Math.max(0, Math.round(width))),
    '0',
  );
  return rounded < 0 ? `-${digits}` : digits;
}
