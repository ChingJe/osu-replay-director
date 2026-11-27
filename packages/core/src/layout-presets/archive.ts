/**
 * The `.ordlayout` file: a zip archive holding `layout-preset.json`, the files the layout preset
 * packs, each as `assets/<sha256>.<ext>`, and the style packs its elements use, each as
 * `styles/<sha256>.ordstyle` (the `.ordstyle` file as it is), and nothing else. This module holds the rules every reader
 * and writer applies (names, sizes, what must be there); reading and writing the zip itself is
 * the main process's, which already reads zip archives for imports. Reading applies
 * `archiveProblem` to the directory, counts the unpacked bytes of every entry against the same
 * limits, reads `layout-preset.json` with `readLayoutPresetJson`, applies `archiveAssetsProblem`, and checks
 * that each packed file's SHA-256 and leading bytes match its name and kind. Nothing is written
 * until the user imports.
 */

import type { AssetType } from '../asset-refs.ts';
import { MAX_ASSETS } from '../asset-refs.ts';
import { stripControlCharacters } from '../safe-names.ts';
import { LAYOUT_PRESET_LIMITS } from './layout-preset.ts';
import type { LayoutPreset, LayoutPresetAsset } from './layout-preset.ts';

export const LAYOUT_PRESET_FILE_EXTENSION = '.ordlayout';
export const LAYOUT_PRESET_JSON_NAME = 'layout-preset.json';

/** The extension a packed file of each kind is named with. */
const ASSET_EXTENSIONS: Readonly<Record<AssetType, string>> = {
  png: 'png',
  jpeg: 'jpg',
  webp: 'webp',
  gif: 'gif',
  mp4: 'mp4',
  webm: 'webm',
  mov: 'mov',
  mkv: 'mkv',
  m4a: 'm4a',
  mp3: 'mp3',
  ogg: 'ogg',
  wav: 'wav',
  flac: 'flac',
};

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

/** The name a packed file has in the archive. */
export function assetEntryName(asset: Pick<LayoutPresetAsset, 'sha256' | 'type'>): string {
  return `assets/${asset.sha256}.${ASSET_EXTENSIONS[asset.type]}`;
}

/** The name a packed style pack has in the archive. */
export function stylePackEntryName(sha256: string): string {
  return `styles/${sha256}.ordstyle`;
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

const ASSET_ENTRY = new RegExp(
  `^assets/([0-9a-f]{64})\\.(${Object.values(ASSET_EXTENSIONS).join('|')})$`,
);

const STYLE_ENTRY = /^styles\/([0-9a-f]{64})\.ordstyle$/;

/**
 * What is wrong with an archive's directory, before anything is unpacked: an entry that is not
 * a plain file, a name other than `layout-preset.json` and `assets/<sha256>.<ext>` (so no folders,
 * absolute paths, `..`, backslashes or other files), a name listed twice, more entries than a
 * layout preset can need, a `layout-preset.json` larger than its limit, a file larger than its limit or
 * all of them larger than theirs, or an entry that compresses more than
 * {@link MAX_COMPRESSION_RATIO}. Null when none is. Sizes are claimed by the archive; the reader
 * counts the bytes it unpacks and stops at the same limits.
 */
export function archiveProblem(entries: readonly ArchiveEntry[]): string | null {
  const most = 1 + MAX_ASSETS + LAYOUT_PRESET_LIMITS.stylePacks;
  if (entries.length > most) return `the file has more than ${most} entries`;
  const names = new Set<string>();
  let total = 0;
  for (const entry of entries) {
    if (entry.kind !== 'file') return `${shownName(entry.name)} is not a plain file`;
    if (names.has(entry.name)) return `${shownName(entry.name)} is listed twice`;
    names.add(entry.name);
    const isJson = entry.name === LAYOUT_PRESET_JSON_NAME;
    const isStyle = STYLE_ENTRY.test(entry.name);
    if (!isJson && !isStyle && !ASSET_ENTRY.test(entry.name))
      return `${shownName(entry.name)} has no place in a layout preset`;
    const limit = isJson
      ? LAYOUT_PRESET_LIMITS.jsonBytes
      : isStyle
        ? LAYOUT_PRESET_LIMITS.stylePackBytes
        : LAYOUT_PRESET_LIMITS.assetBytes;
    if (!Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > limit) {
      return `${shownName(entry.name)} is larger than ${limit} bytes`;
    }
    if (!Number.isSafeInteger(entry.packedSize) || entry.packedSize < 0) {
      return `${shownName(entry.name)} has no packed size`;
    }
    if (entry.size > MAX_COMPRESSION_RATIO * Math.max(1, entry.packedSize)) {
      return `${shownName(entry.name)} unpacks to more than ${MAX_COMPRESSION_RATIO} times its size`;
    }
    total += entry.size;
    if (total > LAYOUT_PRESET_LIMITS.totalBytes)
      return 'the files are larger than a layout preset may be';
  }
  if (!names.has(LAYOUT_PRESET_JSON_NAME)) return `the file has no ${LAYOUT_PRESET_JSON_NAME}`;
  return null;
}

/**
 * What is wrong between a checked layout preset and the archive's files: a file its `assets` lists
 * as packed that the archive does not have (or of another size), a style pack it lists that
 * the archive does not have, or a file the archive has that the layout preset does not list.
 * Null when they match.
 */
export function archiveAssetsProblem(
  layoutPreset: Pick<LayoutPreset, 'assets' | 'stylePacks'>,
  entries: readonly ArchiveEntry[],
): string | null {
  const files = new Map(
    entries
      .filter((entry) => entry.name !== LAYOUT_PRESET_JSON_NAME)
      .map((entry) => [entry.name, entry]),
  );
  for (const asset of layoutPreset.assets.filter((listed) => listed.packed)) {
    const entry = files.get(assetEntryName(asset));
    if (entry === undefined) return `the file ${shownName(asset.name)} is missing`;
    if (entry.size !== asset.bytes)
      return `the file ${shownName(asset.name)} is not the size listed`;
    files.delete(entry.name);
  }
  for (const pack of layoutPreset.stylePacks) {
    const entry = files.get(stylePackEntryName(pack.sha256));
    if (entry === undefined) return `the style pack ${shownName(pack.id)} is missing`;
    files.delete(entry.name);
  }
  const [extra] = files.keys();
  return extra === undefined ? null : `${shownName(extra)} is not a file the layout preset lists`;
}

/** The hash a packed file's name gives; the reader checks it against the content's. */
export function assetEntryHash(name: string): string | null {
  return ASSET_ENTRY.exec(name)?.[1] ?? null;
}
