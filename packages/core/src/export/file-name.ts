/**
 * Video file names from a template (`OutputSettings.fileNameTemplate`), shared by the settings'
 * preview, the export dialog and the export queue, so that what the user sees is what is
 * written.
 */

import type { FileNameToken } from './job.ts';
import { isReservedDeviceName, removeForbiddenCharacters } from '../safe-names.ts';
import { formatTemplate } from '../text-template.ts';

/** The text of each token for one video (see `FILE_NAME_TOKENS` for what each holds). */
export type FileNameValues = Readonly<Record<FileNameToken, string>>;

export interface FormattedFileName {
  /** The file name without its extension; never empty. */
  name: string;
  /** `{…}` groups of the template that are not tokens, in order (left in the name as written). */
  unknownTokens: string[];
  /** Whether characters not allowed in file names were removed. */
  removedCharacters: boolean;
}

/** Longest name produced, in characters (room is left for ` (12)`, `.mp4` and `.part`). */
export const MAX_FILE_NAME_LENGTH = 180;

/**
 * Fills in `template` (see `formatTemplate`; file names do not escape braces): each `{token}`
 * (exact case) becomes its value; other `{…}` groups stay and are reported. The result is then
 * made a valid file name on every system: the characters no name may hold (`safe-names.ts`:
 * those Windows forbids, control characters and lone surrogates) are removed, runs of white
 * space become one space, spaces, dots and the dashes and underscores that a token without a value
 * leaves at an end (or doubled between two spaces) are trimmed, a name whose stem Windows
 * reserves (`CON`, `NUL.txt`, `COM¹`, …) gets a leading `_`, and it is cut to
 * {@link MAX_FILE_NAME_LENGTH} characters (never inside a surrogate pair). An empty result
 * becomes `video`.
 */
export function formatFileName(template: string, values: FileNameValues): FormattedFileName {
  const { text: filled, unknownTokens } = formatTemplate(template, values, {
    purpose: 'fileName',
  });
  const cleaned = removeForbiddenCharacters(filled);
  const removedCharacters = cleaned !== filled;
  // A separator left standing by a token with no value (`Auto - Song - ` from `{range}`) goes too:
  // dashes and underscores at the ends, and a separator doubled in the middle (` - - `).
  let name = cleaned
    .replace(/\s+/g, ' ')
    .replace(/( [-–—_])( [-–—_])+(?= )/g, '$1')
    .replace(/^[\s.\-–—_]+|[\s.\-–—_]+$/g, '');
  if (isReservedDeviceName(name)) name = `_${name}`;
  const characters = Array.from(name);
  if (characters.length > MAX_FILE_NAME_LENGTH) {
    name = characters
      .slice(0, MAX_FILE_NAME_LENGTH)
      .join('')
      .replace(/[\s.]+$/, '');
  }
  return { name: name === '' ? 'video' : name, unknownTokens, removedCharacters };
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
