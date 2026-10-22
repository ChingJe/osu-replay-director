/**
 * Video file names from a template (`OutputSettings.fileNameTemplate`), shared by the settings'
 * preview, the export dialog and the export queue, so that what the user sees is what is
 * written.
 */

import type { FileNameToken } from './job.ts';
import { FILE_NAME_TOKENS } from './job.ts';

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

/** Characters no file name may hold on Windows (the strictest of the three systems), and controls. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it removes.
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f\u007f]/g;
/** Device names Windows reserves, with or without an extension. */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/**
 * Fills in `template`: each `{token}` (exact case) becomes its value; other `{…}` groups stay
 * and are reported. The result is then made a valid file name on every system: characters
 * Windows forbids and control characters are removed, runs of white space become one space,
 * spaces and dots are trimmed from both ends, a name Windows reserves (`CON`, `NUL`, …) gets a
 * leading `_`, and it is cut to {@link MAX_FILE_NAME_LENGTH} characters (never inside a
 * surrogate pair). An empty result becomes `video`.
 */
export function formatFileName(template: string, values: FileNameValues): FormattedFileName {
  const unknownTokens: string[] = [];
  const filled = template.replace(/\{([^{}]*)\}/g, (group, name: string) => {
    if ((FILE_NAME_TOKENS as readonly string[]).includes(name)) {
      return values[name as FileNameToken];
    }
    unknownTokens.push(group);
    return group;
  });
  const cleaned = filled.replace(FORBIDDEN, '');
  const removedCharacters = cleaned !== filled;
  let name = cleaned.replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '');
  if (RESERVED.test(name)) name = `_${name}`;
  const characters = Array.from(name);
  if (characters.length > MAX_FILE_NAME_LENGTH) {
    name = characters
      .slice(0, MAX_FILE_NAME_LENGTH)
      .join('')
      .replace(/[\s.]+$/, '');
  }
  return { name: name === '' ? 'video' : name, unknownTokens, removedCharacters };
}
