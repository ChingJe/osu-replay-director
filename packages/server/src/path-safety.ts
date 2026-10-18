/**
 * Rules for file and folder names that come from untrusted sources (archive
 * entries, `ord://` URLs, library folder names), and the name folding used to
 * look them up case-insensitively.
 *
 * The rules are the union of what Windows, macOS and Linux reject or treat
 * specially, so a name accepted here means the same single entry on every
 * platform, and the library looks the same wherever it is stored.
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
 * characters Windows forbids, and control characters.
 */
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point.
const FORBIDDEN_CHARACTERS = /[/\\:<>"|?*\u0000-\u001f\u007f]/;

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
 * designators, Windows-forbidden or control characters; no trailing dot or
 * space (Windows silently drops them, so `a.` would be `a` and `.. ` would be
 * `..`); and not a Windows device name.
 */
export function isSafeSegment(segment: string): boolean {
  if (segment === '' || segment === '.' || segment === '..') return false;
  if (FORBIDDEN_CHARACTERS.test(segment)) return false;
  if (/[. ]$/.test(segment)) return false;
  if (isReservedDeviceName(segment)) return false;
  return true;
}

/**
 * The form in which names are compared: Unicode NFC (macOS may store names
 * decomposed) and lower case (osu! content comes from case-insensitive
 * Windows and often differs from the real names in case). Two names that fold
 * to the same string are the same name for the library.
 */
export function foldName(name: string): string {
  return name.normalize('NFC').toLowerCase();
}

/**
 * Normalises a file reference to the key format of a `FileIndex`: `/`
 * separators, no leading `./`, folded with {@link foldName}. References in
 * beatmaps and skins often use backslashes or differ from the real names in
 * case.
 */
export function fileIndexKey(name: string): string {
  return foldName(name.replaceAll('\\', '/').replace(/^(?:\.\/+)+/, ''));
}
