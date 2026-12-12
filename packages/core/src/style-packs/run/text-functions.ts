/**
 * The functions of the expression language that work on texts (`length`, `slice`, `ellipsis`,
 * `initial`, `initials`, `upper`, `hash`) and the join of two texts (`a + b`). They are pure,
 * cost time linear in the text, and count characters as Unicode code points (what `[...text]`
 * gives), never as UTF-16 units: a letter outside the basic plane is one character. A sequence
 * of several code points (a flag, an emoji with a skin tone) is several characters.
 *
 * A text an expression gives is never longer than `STYLE_PACK_LIMITS.textValueChars`.
 */

import { groupThousands } from '../../text.ts';
import { STYLE_PACK_LIMITS } from '../../styles/style-pack-limits.ts';

/** `text`, cut to the longest text an expression may give (never in the middle of a pair). */
export function clipText(text: string): string {
  const max = STYLE_PACK_LIMITS.textValueChars;
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

/** The first `max` characters of `text` (code points, so never half of a pair). */
export function cutText(text: string, max: number): string {
  // A text of at most `max` units has at most `max` characters.
  return text.length <= max ? text : characters(text).slice(0, max).join('');
}

/** Two texts joined (`a + b`). */
export function joinTexts(a: string, b: string): string {
  return clipText(a + b);
}

/** The characters of `text`, one code point each. */
function characters(text: string): string[] {
  return Array.from(text);
}

/** How many characters `text` has. */
export function lengthOf(text: string): number {
  return characters(text).length;
}

/**
 * The characters of `text` from `start` up to (not including) `end`, as JavaScript's `slice`
 * takes them: a negative index counts from the end, an index out of range is held to it, a
 * fraction is cut towards zero, and a missing `end` is the end of the text.
 */
export function sliceText(text: string, start: number, end?: number): string {
  return clipText(
    characters(text)
      .slice(Math.trunc(start), end === undefined ? undefined : Math.trunc(end))
      .join(''),
  );
}

/**
 * `text` as it is when it has at most `max` characters, else its first `max - 1` characters
 * and an ellipsis. Null for a `max` below 1.
 */
export function ellipsis(text: string, max: number): string | null {
  const limit = Math.trunc(max);
  if (limit < 1) return null;
  const chars = characters(text);
  if (chars.length <= limit) return text;
  return `${chars.slice(0, limit - 1).join('')}…`;
}

/** The first character of the text without the space round it, in capitals; null when empty. */
export function initial(text: string): string | null {
  const first = characters(text.trim())[0];
  return first === undefined ? null : first.toUpperCase();
}

/**
 * The first character of each of the first `count` words (a word ends at a space), in capitals
 * and joined; null when the text has no word or `count` is not a whole number from 1 to `initialsWords`.
 */
export function initials(text: string, count: number): string | null {
  if (!Number.isInteger(count) || count < 1 || count > STYLE_PACK_LIMITS.initialsWords) return null;
  const trimmed = text.trim();
  if (trimmed === '') return null;
  return trimmed
    .split(/\s+/u)
    .slice(0, count)
    .map((word) => characters(word)[0] ?? '')
    .join('')
    .toUpperCase();
}

/**
 * `text` with every number in it counted up to `progress` (0–1) of its value, written the way
 * the number was: the same decimals, thousands separators if it had them (`#1,284` at half is
 * `#642`, `98.71%` at a quarter is `24.68%`).
 */
export function countUpText(text: string, progress: number): string {
  if (progress >= 1) return text;
  const p = Math.max(0, progress);
  return clipText(
    text.replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g, (number) => {
      const grouped = number.includes(',');
      const decimals = number.includes('.') ? number.length - number.indexOf('.') - 1 : 0;
      const value = Number(number.replaceAll(',', '')) * p;
      const [whole = '0', fraction] = value.toFixed(decimals).split('.');
      const digits = grouped ? groupThousands(whole) : whole;
      return fraction === undefined ? digits : `${digits}.${fraction}`;
    }),
  );
}

/** The text in capitals, as `toUpperCase()` writes them (the same on every computer). */
export function upper(text: string): string {
  return clipText(text.toUpperCase());
}

/**
 * The 32-bit FNV-1a hash of the text, a whole number from 0 to 4294967295. This is a
 * contract of the format (a pack may rely on the number to pick, say, a colour for a name):
 * start from the offset basis 2166136261 (0x811c9dc5); for each UTF-16 code unit of the text, in
 * order, xor it into the hash and multiply by the prime 16777619 (0x01000193), keeping the low
 * 32 bits. The empty text hashes to 2166136261.
 */
export function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at++) {
    hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193);
  }
  return hash >>> 0;
}
