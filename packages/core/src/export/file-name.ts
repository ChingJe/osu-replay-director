/**
 * Video file names from a template (`OutputSettings.fileNameTemplate`), shared by the settings'
 * preview, the export dialog and the export queue, so that what the user sees is what is
 * written.
 */

import type { FileNameToken } from './job.ts';
import { isReservedDeviceName, removeForbiddenCharacters } from '../safe-names.ts';
import { formatTemplate } from '../text-template.ts';
import { trimBothOf, trimEndOf, utf8Length } from '../text.ts';

/** A piece of a name: the template's own text, or what a token with a value wrote. */
interface Piece {
  readonly text: string;
  readonly literal: boolean;
}

const SPACE_OR_DOT = /[\s.]/;
const SEPARATOR_AT_END = /[\s\-–—_]+$/;
const SEPARATORS_AT_START = /^[\s\-–—_]+/;

/**
 * `template` filled in, except that a token without a value takes with it the separator of the
 * template's own text that it stood against: `{title} - {range}` is `Song`, not `Song - `, and
 * `{title} - {range} - {mods}` is `Song - HDDT`, not `Song -  - HDDT`. Only the template's text is
 * trimmed, never what a token wrote: a title `-Dream-` keeps its dashes, and so does a template
 * that writes `Song - - Remix` or `_{title}` with no empty token near.
 */
function withoutLeftovers(template: string, values: FileNameValues): string {
  const out: Piece[] = [];
  let gap = false;
  const lastText = (): Piece | undefined => out.findLast((piece) => piece.text !== '');
  const push = (piece: Piece): void => {
    let { text } = piece;
    if (gap && piece.literal) {
      const before = lastText();
      if (before === undefined) text = text.replace(SEPARATORS_AT_START, '');
      else if (before.literal && /[-–—_]\s*$/.test(before.text)) {
        text = text.replace(/^\s*[-–—_]+\s*/, '');
      }
    }
    gap = false;
    out.push({ text, literal: piece.literal });
  };
  let end = 0;
  for (const match of template.matchAll(/\{([^{}]*)\}/g)) {
    if (match.index > end) push({ text: template.slice(end, match.index), literal: true });
    end = match.index + match[0].length;
    const name = match[1]!;
    const value = Object.hasOwn(values, name) ? values[name as FileNameToken] : undefined;
    if (value === undefined) push({ text: match[0], literal: true });
    else if (value === '') gap = true;
    else push({ text: value, literal: false });
  }
  if (end < template.length) push({ text: template.slice(end), literal: true });
  if (gap) {
    const last = out.findLastIndex((piece) => piece.text !== '');
    const piece = out[last];
    if (piece?.literal) out[last] = { ...piece, text: piece.text.replace(SEPARATOR_AT_END, '') };
  }
  return out.map((piece) => piece.text).join('');
}

/** The text of each token for one video (see `FILE_NAME_TOKENS` for what each holds). */
export type FileNameValues = Readonly<Record<FileNameToken, string>>;

export interface FormattedFileName {
  /** The file name without its extension; never empty. */
  name: string;
  /** `{…}` groups of the template that are not tokens, in order (left in the name as written). */
  unknownTokens: string[];
  /** Whether characters not allowed in file names were removed. */
  removedCharacters: boolean;
  /** Whether the name was longer than file names may be here and lost its end. */
  shortened: boolean;
}

/** Longest name produced, in characters (room is left for ` (12)`, `.mp4` and `.part`). */
export const MAX_FILE_NAME_LENGTH = 180;

/**
 * Longest name produced, in bytes of UTF-8: Linux allows a file name 255, and ` (10000)`,
 * `.mp4` and `.part` need 17 of them. Only a name of mostly other than Latin letters reaches it.
 */
export const MAX_FILE_NAME_BYTES = 238;

/** The first characters of `name` that fit both limits (never half a surrogate pair). */
function cutToLimits(name: string): string {
  let bytes = 0;
  let kept = '';
  for (const character of Array.from(name).slice(0, MAX_FILE_NAME_LENGTH)) {
    bytes += utf8Length(character);
    if (bytes > MAX_FILE_NAME_BYTES) break;
    kept += character;
  }
  return kept;
}

/**
 * Fills in `template` (see `formatTemplate`; file names do not escape braces): each `{token}`
 * (exact case) becomes its value; other `{…}` groups stay and are reported. The result is then
 * made a valid file name on every system: the characters no name may hold (`safe-names.ts`:
 * those Windows forbids, control characters and lone surrogates) are removed, runs of white
 * space become one space, spaces and dots are trimmed from both ends (and the separator of the
 * template's text that a token without a value stood against, see `withoutLeftovers`), a name whose stem Windows
 * reserves (`CON`, `NUL.txt`, `COM¹`, …) gets a leading `_`, and it is cut to
 * {@link MAX_FILE_NAME_LENGTH} characters and {@link MAX_FILE_NAME_BYTES} bytes. An empty result
 * becomes `video`.
 */
export function formatFileName(template: string, values: FileNameValues): FormattedFileName {
  const { unknownTokens } = formatTemplate(template, values, { purpose: 'fileName' });
  const filled = withoutLeftovers(template, values);
  const cleaned = removeForbiddenCharacters(filled);
  const removedCharacters = cleaned !== filled;
  let name = trimBothOf(cleaned.replace(/\s+/g, ' '), SPACE_OR_DOT);
  if (isReservedDeviceName(name)) name = `_${name}`;
  const cut = cutToLimits(name);
  const shortened = cut !== name;
  if (shortened) name = trimEndOf(cut, SPACE_OR_DOT);
  return { name: name === '' ? 'video' : name, unknownTokens, removedCharacters, shortened };
}

/** A time as the `{range}` token writes it: whole minutes and seconds, `1m05s`. */
function rangeTime(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}m${String(seconds % 60).padStart(2, '0')}s`;
}

/**
 * The value of the `{range}` token for a video that writes only video ms `range`: `0m12s-0m45s`;
 * empty for the whole video.
 */
export function rangeToken(range: Readonly<{ start: number; end: number }> | null): string {
  return range === null ? '' : `${rangeTime(range.start)}-${rangeTime(range.end)}`;
}
