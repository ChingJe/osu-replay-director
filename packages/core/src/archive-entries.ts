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
