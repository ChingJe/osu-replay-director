import { isReservedDeviceName } from './path-safety.ts';

const MAX_ID_CODE_POINTS = 100;

/**
 * Upper bound of an id in UTF-8 bytes: the longest name a single path segment
 * can have on common file systems. An id never has more UTF-16 code units than
 * UTF-8 bytes, so this also bounds its JavaScript string length.
 */
export const MAX_ID_BYTES = 255;

/**
 * Characters that cannot be part of an id: path separators, control
 * characters, the remaining Windows-reserved characters and lone surrogates.
 */
const FORBIDDEN_CHARACTERS = /[/\\<>:"|?*\p{Cc}\p{Cs}]/gu;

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
 * Derives a storage id from an imported file's base name (extension already
 * removed), at most 100 code points and {@link MAX_ID_BYTES} bytes long.
 * Almost everything is kept so that different file names stay different
 * (`Song (TV Size)` and `Song [TV Size]` must not overwrite each other); only
 * forbidden characters and leading/trailing dots and spaces are removed, and
 * a Windows device name (`CON`, `nul.backup`) gets a `_` after its stem.
 * Returns null when nothing is left.
 *
 * The result is a single safe path segment (see `isSafeSegment`), but it may
 * contain spaces, brackets, `%`, `#` and non-ASCII text: always URL-encode it
 * in URLs.
 */
export function sanitizeId(baseName: string): string | null {
  let id = truncate(
    baseName.normalize('NFC').replace(FORBIDDEN_CHARACTERS, '').replace(EDGE_CHARACTERS, ''),
  );
  if (isReservedDeviceName(id)) {
    // The stem is at most a few characters, so truncating again only ever
    // shortens what follows it.
    id = truncate(id.replace(/^[^.]*/, (stem) => `${stem}_`));
  }
  return id === '' ? null : id;
}
