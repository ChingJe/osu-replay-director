/**
 * The files of the library's asset folder as the page knows them (`assets.list`): their names
 * and kinds by hash, for the inspector's picture fields, the export job's list of files and the
 * style profiles' (which name each file). Kept once per page and read again when a file is
 * added or removed.
 */

import { BUILTIN_STYLES, jobAssetHashes, partsAssetHashes } from '@ord/core';
import type {
  AssetInfo,
  AssetRef,
  AssetType,
  ProfileAsset,
  ProfileParts,
  VideoLayout,
} from '@ord/core';
import { timelineAssets } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { call } from '../ipc.ts';

let known = new Map<string, AssetInfo>();
/** The names files had, by hash, kept between sessions: a file that is gone is still named. */
const NAMES_KEY = 'ord.assetNames';
/** Most names kept. */
const MAX_NAMES = 400;
const names = loadNames();
/** Lengths the page measured by decoding, ms, for sound files whose header does not tell. */
const measured = new Map<string, number>();
let loading: Promise<void> | null = null;
/** Counts the changes of the files known, for panels that show them. */
let version = 0;

/** A number that changes whenever the files known do. */
export function assetsVersion(): number {
  return version;
}

function loadNames(): Map<string, string> {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(NAMES_KEY) ?? '[]');
    if (!Array.isArray(stored)) return new Map();
    return new Map(
      stored.filter(
        (entry): entry is [string, string] =>
          Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'string',
      ),
    );
  } catch {
    return new Map();
  }
}

/** Remembers the names of `assets`, the most recent last; the oldest are forgotten. */
function rememberNames(assets: readonly { sha256: string; name: string }[]): void {
  let changed = false;
  for (const { sha256, name } of assets) {
    if (names.get(sha256) === name) continue;
    names.delete(sha256);
    names.set(sha256, name);
    changed = true;
  }
  if (!changed) return;
  while (names.size > MAX_NAMES) names.delete(names.keys().next().value as string);
  try {
    window.localStorage.setItem(NAMES_KEY, JSON.stringify([...names]));
  } catch {
    // The names are only for showing: kept for this session.
  }
}

/** Reads the asset folder again (once at a time); keeps what was known when it cannot. */
export function refreshAssets(): Promise<ReadonlyMap<string, AssetInfo>> {
  loading ??= call('assets.list', {})
    .then(
      (assets) => {
        known = new Map(assets.map((asset) => [asset.sha256, asset]));
        version++;
        rememberNames(assets);
      },
      (error: unknown) => console.warn('The files of the library could not be listed.', error),
    )
    .finally(() => {
      loading = null;
    });
  return loading.then(() => known);
}

/** The files of the library as last read (before the first read: none). */
export function knownAssets(): ReadonlyMap<string, AssetInfo> {
  return known;
}

/** Adds a file the page was just given (`dialog.pickAsset`). */
export function rememberAsset(asset: AssetInfo): void {
  known = new Map(known).set(asset.sha256, asset);
  version++;
  rememberNames([asset]);
}

/** Whether the library has the file `sha256` (as last read). */
export function hasAsset(sha256: string): boolean {
  return known.has(sha256);
}

/** Remembers that the sound file `sha256` plays for `durationMs` (measured by decoding it). */
export function rememberLength(sha256: string, durationMs: number): void {
  measured.set(sha256, durationMs);
  version++;
}

/**
 * How long each file of the library plays, ms, by hash: the files that play for a time (a video,
 * a sound, a picture animated a number of times); the others are not listed. What edits read to
 * keep a clip within its file.
 */
export function mediaLengths(): ReadonlyMap<string, number> {
  const lengths = new Map(measured);
  for (const asset of known.values()) {
    if (asset.durationMs !== null) lengths.set(asset.sha256, asset.durationMs);
  }
  return lengths;
}

/** The kind of the file `sha256`; null when the page does not know it. */
export function assetType(sha256: string): AssetType | null {
  return known.get(sha256)?.type ?? null;
}

/**
 * The name the page shows for the file `sha256`: its own, the one it had when it was last seen
 * (a file taken out of the library), or the start of its hash.
 */
export function assetName(sha256: string): string {
  return known.get(sha256)?.name ?? names.get(sha256) ?? `${sha256.slice(0, 12)}…`;
}

/**
 * The files the elements of `layout` name (a hidden element's file too, since a clip can show
 * it), and the files the sound clips of `timeline` play (when given), as an export job lists
 * them: each by its hash, kind and name. A file the page does not know (removed from the library
 * meanwhile) is still listed, as a PNG named by its hash (a sound clip's file: as the clip names
 * it), so that the export finds it missing and says so.
 */
export function layoutAssets(
  layout: Readonly<VideoLayout>,
  assets: ReadonlyMap<string, AssetInfo> = known,
  timeline: Pick<EditTimeline, 'audio'> | null = null,
): AssetRef[] {
  const sounds = new Map(
    (timeline === null ? [] : timelineAssets(timeline)).map((a) => [a.sha256, a]),
  );
  const hashes = new Set([...jobAssetHashes(layout, BUILTIN_STYLES), ...sounds.keys()]);
  return [...hashes].sort().map((sha256) => {
    const asset = assets.get(sha256);
    if (asset !== undefined) return { sha256, type: asset.type, name: asset.name };
    return sounds.get(sha256) ?? { sha256, type: 'png', name: assetName(sha256) };
  });
}

/**
 * The files `parts` name (the layout's and the thumbnail's), as a style profile packs them (with
 * their sizes); null when one is not in the library (the profile cannot be saved then).
 */
export function profileAssets(
  parts: Readonly<ProfileParts>,
  assets: ReadonlyMap<string, AssetInfo> = known,
): ProfileAsset[] | null {
  const listed: ProfileAsset[] = [];
  for (const sha256 of [...partsAssetHashes(parts, BUILTIN_STYLES)].sort()) {
    const asset = assets.get(sha256);
    if (asset === undefined) return null;
    listed.push({ sha256, type: asset.type, name: asset.name, bytes: asset.bytes });
  }
  return listed;
}
