/**
 * What every archive reader shares: how a directory entry is described, how far entries may
 * compress and how a name is shown in a message. The archive formats built on it (layout presets,
 * style packs, projects) each add their own rules.
 */

import { stripControlCharacters } from './safe-names.ts';

/**
 * How far the archive's entries may compress: an entry that unpacks to more than this many
 * times its packed size is refused (a zip bomb), whatever its headers claim.
 */
export const MAX_COMPRESSION_RATIO = 100;

/** Longest name a message shows, characters; a longer one is cut. */
const SHOWN_NAME_LENGTH = 100;

/**
 * `name` (of a file in an archive, or one a layout preset gives) as a message may show it: without
 * control characters or the marks that reverse the direction of text (which could make a name
 * read as another), and cut to {@link SHOWN_NAME_LENGTH} characters.
 */
export function shownName(name: string): string {
  const plain = stripControlCharacters(name, { bidiMarks: true });
  const characters = [...plain];
  return characters.length > SHOWN_NAME_LENGTH
    ? `${characters.slice(0, SHOWN_NAME_LENGTH - 1).join('')}…`
    : plain;
}

/** One entry of an archive as its directory lists it. */
export interface ArchiveEntry {
  /** As stored (forward slashes). */
  name: string;
  kind: 'file' | 'directory' | 'symlink' | 'other';
  /** The unpacked size the entry claims, bytes (checked again while it is read). */
  size: number;
  /** Its packed size, bytes. */
  packedSize: number;
}

/** How an archive format sees one entry of its directory (see {@link entryProblem}). */
export interface EntryRules {
  /**
   * The most unpacked bytes the entry named may have, or null when the format has no place for
   * that name (nothing but the names it lists: no folders, absolute paths, `..` or backslashes).
   */
  limitOf(name: string): number | null;
  /** What the format is, for the message of a name that has no place ("a style pack"). */
  place: string;
  /** Whether the entry may compress further than {@link MAX_COMPRESSION_RATIO} (a text manifest). */
  exemptFromRatio?: boolean;
}

/**
 * What is wrong with one entry of an archive's directory, or null: it is not a plain file, its
 * name is one already seen in `names` (which takes the name), its name has no place in the format,
 * its claimed size is not a size or is larger than its limit, its packed size is not a size, or
 * it unpacks to more than {@link MAX_COMPRESSION_RATIO} times its packed size. The checks run in
 * this order, so the message is the same whatever else is wrong. Sizes are claimed by the
 * archive; the reader counts the bytes it unpacks and stops at the same limits.
 */
export function entryProblem(
  entry: ArchiveEntry,
  names: Set<string>,
  rules: EntryRules,
): string | null {
  const shown = shownName(entry.name);
  if (entry.kind !== 'file') return `${shown} is not a plain file`;
  if (names.has(entry.name)) return `${shown} is listed twice`;
  names.add(entry.name);
  const limit = rules.limitOf(entry.name);
  if (limit === null) return `${shown} has no place in ${rules.place}`;
  if (!Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > limit) {
    return `${shown} is larger than ${limit} bytes`;
  }
  if (!Number.isSafeInteger(entry.packedSize) || entry.packedSize < 0) {
    return `${shown} has no packed size`;
  }
  if (
    rules.exemptFromRatio !== true &&
    entry.size > MAX_COMPRESSION_RATIO * Math.max(1, entry.packedSize)
  ) {
    return `${shown} unpacks to more than ${MAX_COMPRESSION_RATIO} times its size`;
  }
  return null;
}
