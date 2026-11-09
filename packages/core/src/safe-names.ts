/**
 * Rules for file and folder names that must mean the same single entry on Windows, macOS and
 * Linux: names from untrusted sources (archive entries, `ord://` URLs, library folder names),
 * the library's storage ids, and the names of exported videos. The rules are the union of what
 * the three systems reject or treat specially, so a name accepted here is stored and found the
 * same way wherever the library lives.
 */

/**
 * Windows reserved device names. A file whose name is one of these, with or
 * without an extension (`NUL`, `nul.txt`, `COM1 .png`), opens the device
 * instead of a file. The superscript digits are reserved as well.
 */
const RESERVED_DEVICE_NAME = /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[0-9¹²³]|LPT[0-9¹²³])$/i;

/**
 * Characters no name may contain: separators of any platform, `:` (drive
 * letters and NTFS alternate data streams such as `name:stream`), the other
 * characters Windows forbids, the C0 control characters and DEL, and lone
 * surrogates, which UTF-8 file systems cannot store and Node replaces. C1
 * control characters (U+0080–U+009F) are allowed: every system stores them,
 * and archive names that are not UTF-8 are read as Latin-1, which turns the
 * lead bytes of Shift-JIS names into C1 characters.
 */
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point.
const FORBIDDEN_CHARACTER = /[/\\:<>"|?*\u0000-\u001f\u007f\p{Cs}]/u;

/**
 * What names the application makes itself (video names, storage ids) leave out: the
 * characters above and also the C1 control characters, which are allowed but invisible and
 * never wanted in a name it chooses.
 */
const REMOVED_CHARACTERS = /[/\\:<>"|?*\p{Cc}\p{Cs}]/gu;

/**
 * `name` without the characters no name may contain (see {@link isSafeSegment}) and without
 * C1 control characters: for names the application makes itself.
 */
export function removeForbiddenCharacters(name: string): string {
  return name.replace(REMOVED_CHARACTERS, '');
}

/**
 * True when the stem of `name` (the part before the first dot, without
 * trailing spaces) is a Windows reserved device name.
 */
export function isReservedDeviceName(name: string): boolean {
  const stem = name.split('.', 1)[0]!.trimEnd();
  return RESERVED_DEVICE_NAME.test(stem);
}

/**
 * True when `segment` can only name one ordinary entry inside a directory on
 * every platform: not empty, `.` or `..`; no separators, drive or stream
 * designators, Windows-forbidden characters, C0 controls or DEL, or lone surrogates; no trailing dot or
 * space (Windows silently drops them, so `a.` would be `a` and `.. ` would be
 * `..`); and not a Windows device name.
 */
export function isSafeSegment(segment: string): boolean {
  if (segment === '' || segment === '.' || segment === '..') return false;
  if (FORBIDDEN_CHARACTER.test(segment)) return false;
  if (/[. ]$/.test(segment)) return false;
  if (isReservedDeviceName(segment)) return false;
  return true;
}

/** C0 and C1 control characters and DEL. */
const CONTROL_CHARACTER = /\p{Cc}/u;
const ALL_CONTROL_CHARACTERS = /\p{Cc}/gu;
/** The C0 control characters and DEL, which every file system refuses or mishandles. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point.
const C0_CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;
/** Control characters and the marks that reverse the direction of text. */
const CONTROL_AND_BIDI_CHARACTERS = /[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

/** Whether `text` has a control character in it (C0, DEL or C1). */
export function hasControlCharacters(text: string): boolean {
  return CONTROL_CHARACTER.test(text);
}

export interface StripOptions {
  /** What takes the place of each character taken out; nothing by default. */
  replacement?: string;
  /**
   * Also take out the marks that reverse the direction of text, which could make a name read
   * as another one.
   */
  bidiMarks?: boolean;
  /** Leave the C1 control characters (U+0080 to U+009F) alone: only C0 and DEL are taken out. */
  keepC1?: boolean;
}

/** `text` without its control characters (C0, DEL and C1 unless `keepC1`). */
export function stripControlCharacters(text: string, options: StripOptions = {}): string {
  const { replacement = '', bidiMarks = false, keepC1 = false } = options;
  const pattern = bidiMarks
    ? CONTROL_AND_BIDI_CHARACTERS
    : keepC1
      ? C0_CONTROL_CHARACTERS
      : ALL_CONTROL_CHARACTERS;
  return text.replace(pattern, replacement);
}
