import { isReservedDeviceName, removeForbiddenCharacters } from '@ord/core';

const MAX_ID_CODE_POINTS = 100;

/**
 * Upper bound of an id in UTF-8 bytes: the longest name a single path segment
 * can have on common file systems. An id never has more UTF-16 code units than
 * UTF-8 bytes, so this also bounds its JavaScript string length.
 */
export const MAX_ID_BYTES = 255;

/** Leading/trailing dots and spaces: they make hidden, relative (".", "..") or Windows-invalid names. */
const EDGE_CHARACTERS = /^[.\s]+|[.\s]+$/g;

/** The longest prefix of `text` within the id size limits, never cutting a surrogate pair. */
function truncate(text: string): string {
  let truncated = '';
  let bytes = 0;
  let codePoints = 0;
  for (const character of text) {
    bytes += Buffer.byteLength(character, 'utf-8');
    codePoints += 1;
    if (codePoints > MAX_ID_CODE_POINTS || bytes > MAX_ID_BYTES) break;
    truncated += character;
  }
  return truncated.replace(EDGE_CHARACTERS, '');
}

/**
 * A storage id from a base name without extension: nearly all is kept, so that `Song (TV Size)`
 * and `Song [TV Size]` stay apart; a Windows device name (`CON`, `nul.backup`) gets a `_` after
 * its stem. Null when nothing is left. Safe as a path segment; URL-encode it (spaces, `%`, `#`).
 */
export function sanitizeId(baseName: string): string | null {
  let id = truncate(
    removeForbiddenCharacters(baseName.normalize('NFC')).replace(EDGE_CHARACTERS, ''),
  );
  if (isReservedDeviceName(id)) {
    // The stem is at most a few characters, so truncating again only ever
    // shortens what follows it.
    id = truncate(id.replace(/^[^.]*/, (stem) => `${stem}_`));
  }
  return id === '' ? null : id;
}
