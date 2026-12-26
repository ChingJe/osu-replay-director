/**
 * The `.ordstyle` file: a zip archive of `style.json` and the pack's images and fonts, and
 * nothing else (see the format's documentation for the folder layout). This module holds the
 * rules every reader applies to the archive's directory before anything is unpacked: which
 * names are allowed, that every entry is a plain file, the number and size of entries, and how
 * far an entry may compress. Reading the zip itself is the main process's.
 */

import { entryProblem } from '../archive-entries.ts';
import type { ArchiveEntry } from '../archive-entries.ts';
import { isPlainObject } from '../field-checks.ts';
import { STYLE_PACK_LIMITS } from '../styles/style-pack-limits.ts';
import { FORMAT_VERSION_6 } from './types.ts';

export const STYLE_PACK_FILE_EXTENSION = '.ordstyle';
export const STYLE_PACK_JSON_NAME = 'style.json';

/** What kind of file an entry of a style pack is, by its name; null when the name has no place. */
export type StyleEntryKind = 'json' | 'image' | 'font' | 'license' | 'preview';

/** A file name Windows reserves for devices, whatever its extension (`con.png`, `com1.ttf`). */
const NOT_RESERVED = '(?!(?:con|prn|aux|nul|com[0-9]|lpt[0-9])\\.)';

/** The path of a picture and of a font inside a pack. */
export const IMAGE_FILE = new RegExp(`^images/${NOT_RESERVED}[a-z0-9-]+\\.(png|webp|jpg)$`);
export const FONT_FILE = new RegExp(`^fonts/${NOT_RESERVED}[a-z0-9-]+\\.(woff2|ttf|otf)$`);

export function styleEntryKind(name: string): StyleEntryKind | null {
  if (name === STYLE_PACK_JSON_NAME) return 'json';
  if (name === 'LICENSE.txt') return 'license';
  if (name === 'preview.png') return 'preview';
  if (IMAGE_FILE.test(name)) return 'image';
  if (FONT_FILE.test(name)) return 'font';
  return null;
}

/** The most unpacked bytes of one entry of each kind. */
export const STYLE_ENTRY_LIMITS: Readonly<Record<StyleEntryKind, number>> = {
  json: STYLE_PACK_LIMITS.jsonBytes,
  image: STYLE_PACK_LIMITS.imageBytes,
  preview: STYLE_PACK_LIMITS.imageBytes,
  font: STYLE_PACK_LIMITS.fontBytes,
  license: STYLE_PACK_LIMITS.licenseBytes,
};

/** The most bytes of the `style.json` whose value is `json`, by the format version it says. */
export function styleJsonLimit(json: unknown): number {
  const version = isPlainObject(json) ? json.formatVersion : undefined;
  return typeof version === 'number' && version < FORMAT_VERSION_6
    ? STYLE_PACK_LIMITS.jsonBytesBefore6
    : STYLE_PACK_LIMITS.jsonBytes;
}

/**
 * What is wrong with an archive's directory, before anything is unpacked: more entries than a
 * pack may have, an entry that is not a plain file, a name a pack may not have (anything other
 * than the files listed, so no folders, absolute paths, `..` or backslashes), a name listed
 * twice, more images or fonts than allowed, an entry larger than its limit or all of them
 * larger than theirs, an entry that unpacks to more than 100 times
 * its packed size, or no `style.json`. Null when none is. Sizes are claimed by the archive;
 * the reader counts the bytes it unpacks and stops at the same limits. `jsonLimit` is the most
 * bytes of `style.json` (see `styleJsonLimit`).
 */
export function styleArchiveProblem(
  entries: readonly ArchiveEntry[],
  jsonLimit: number = STYLE_ENTRY_LIMITS.json,
): string | null {
  if (entries.length > STYLE_PACK_LIMITS.entries) {
    return `the file has more than ${STYLE_PACK_LIMITS.entries} entries`;
  }
  const names = new Set<string>();
  const counts = { image: 0, font: 0 };
  let total = 0;
  for (const entry of entries) {
    const problem = entryProblem(entry, names, {
      limitOf: (name) => {
        const kind = styleEntryKind(name);
        if (kind === 'json') return jsonLimit;
        return kind === null ? null : STYLE_ENTRY_LIMITS[kind];
      },
      place: 'a style pack',
    });
    if (problem !== null) return problem;
    const kind = styleEntryKind(entry.name)!;
    if (kind === 'image') counts.image++;
    if (kind === 'font') counts.font++;
    total += entry.size;
    if (total > STYLE_PACK_LIMITS.unpackedBytes)
      return 'the files are larger than a style pack may be';
  }
  if (counts.image > STYLE_PACK_LIMITS.images) {
    return `the file has more than ${STYLE_PACK_LIMITS.images} images`;
  }
  if (counts.font > STYLE_PACK_LIMITS.fonts) {
    return `the file has more than ${STYLE_PACK_LIMITS.fonts} fonts`;
  }
  if (!names.has(STYLE_PACK_JSON_NAME)) return `the file has no ${STYLE_PACK_JSON_NAME}`;
  return null;
}

/** Whether the first bytes of a font file are those of its kind (`woff2`, `ttf` or `otf`). */
export function fontBytesMatch(extension: string, head: Uint8Array): boolean {
  const text = String.fromCharCode(...head.slice(0, 4));
  switch (extension) {
    case 'woff2':
      return text === 'wOF2';
    case 'otf':
      return text === 'OTTO';
    case 'ttf':
      return text === '\u0000\u0001\u0000\u0000' || text === 'true';
    default:
      return false;
  }
}
