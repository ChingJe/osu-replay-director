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
import { entryProblem, shownName } from '../archive-entries.ts';
import type { ArchiveEntry } from '../archive-entries.ts';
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

/** The name a packed file has in the archive. */
export function assetEntryName(asset: Pick<LayoutPresetAsset, 'sha256' | 'type'>): string {
  return `assets/${asset.sha256}.${ASSET_EXTENSIONS[asset.type]}`;
}

/** The name a packed style pack has in the archive. */
export function stylePackEntryName(sha256: string): string {
  return `styles/${sha256}.ordstyle`;
}

const ASSET_ENTRY = new RegExp(
  `^assets/([0-9a-f]{64})\\.(${Object.values(ASSET_EXTENSIONS).join('|')})$`,
);

const STYLE_ENTRY = /^styles\/([0-9a-f]{64})\.ordstyle$/;

/** The most unpacked bytes of the entry named, or null when a layout preset has no place for it. */
function layoutPresetEntryLimit(name: string): number | null {
  if (name === LAYOUT_PRESET_JSON_NAME) return LAYOUT_PRESET_LIMITS.jsonBytes;
  if (STYLE_ENTRY.test(name)) return LAYOUT_PRESET_LIMITS.stylePackBytes;
  return ASSET_ENTRY.test(name) ? LAYOUT_PRESET_LIMITS.assetBytes : null;
}

/**
 * What is wrong with an archive's directory, before anything is unpacked: an entry that is not
 * a plain file, a name other than `layout-preset.json` and `assets/<sha256>.<ext>` (so no folders,
 * absolute paths, `..`, backslashes or other files), a name listed twice, more entries than a
 * layout preset can need, a `layout-preset.json` larger than its limit, a file larger than its limit or
 * all of them larger than theirs, or an entry that compresses more than
 * 100 times its packed size (but `layout-preset.json`, which is text and may repeat itself a
 * lot, and is bounded by its size limit). Null when none is. Sizes are claimed by the archive; the reader
 * counts the bytes it unpacks and stops at the same limits.
 */
export function archiveProblem(entries: readonly ArchiveEntry[]): string | null {
  const most = 1 + MAX_ASSETS + LAYOUT_PRESET_LIMITS.stylePacks;
  if (entries.length > most) return `the file has more than ${most} entries`;
  const names = new Set<string>();
  let total = 0;
  for (const entry of entries) {
    const problem = entryProblem(entry, names, {
      limitOf: layoutPresetEntryLimit,
      place: 'a layout preset',
      // layout-preset.json is text and may repeat itself a lot (every clip carries its own
      // theme). The ratio rule guards against a file that unpacks to something huge, and its
      // size limit already bounds what it unpacks to.
      exemptFromRatio: entry.name === LAYOUT_PRESET_JSON_NAME,
    });
    if (problem !== null) return problem;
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
