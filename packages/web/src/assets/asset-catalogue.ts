/**
 * The files of the library's asset folder as the page knows them (`assets.list`): their names
 * and kinds by hash, for the inspector's picture fields, the export job's list of files and the
 * layout presets' (which name each file). Kept once per page and read again when a file is
 * added or removed.
 */

import { jobAssetTypes, partsAssetHashes, planPacking } from '@ord/core';
import type {
  AssetInfo,
  AssetRef,
  AssetType,
  AssetUsers,
  LayoutPresetAsset,
  LayoutPresetParts,
  MediaStatus,
} from '@ord/core';
import { timelineAssets } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { call } from '../ipc.ts';
import { assetContentChanged } from '../render/media/asset-content.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';

let known = new Map<string, AssetInfo>();
/** How the files the library points to are now (`media.status`), by key. A file not listed is taken as there. */
let statuses = new Map<string, MediaStatus>();
/** The names files had, by hash, in this session: a file taken out of the library is still named. */
const names = new Map<string, string>();
/** The kinds files had, by hash, in this session (see {@link names}). */
const kinds = new Map<string, AssetType>();
/** Lengths the page measured by decoding, ms, for sound files whose header does not tell. */
const measured = new Map<string, number>();
let loading: Promise<void> | null = null;
/** Files that were moved to the trash while a listing was under way: that listing still has them. */
let trashedWhileLoading = new Set<string>();
/** Counts the changes of the files known, for panels that show them. */
let version = 0;
const listeners = new Set<() => void>();

/** Calls `listener` whenever a file is taken out of the library (moved to the trash). */
export function onAssetsChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Notes that a file left the library: `assetsVersion` moves on and the listeners are called. */
function changed(): void {
  version++;
  for (const listener of listeners) listener();
}

/** A number that changes whenever the files known do. */
export function assetsVersion(): number {
  return version;
}

/** Remembers the names of `assets`. */
function rememberNames(assets: readonly { sha256: string; name: string; type: AssetType }[]): void {
  for (const { sha256, name, type } of assets) {
    names.set(sha256, name);
    kinds.set(sha256, type);
  }
}

/** Reads the asset folder again (once at a time); keeps what was known when it cannot. */
export function refreshAssets(): Promise<ReadonlyMap<string, AssetInfo>> {
  if (loading === null) trashedWhileLoading = new Set();
  loading ??= call('assets.list', {})
    .then(
      (assets) => {
        const before = JSON.stringify([...known.values()]);
        known = new Map(
          assets
            .filter((asset) => !trashedWhileLoading.has(asset.sha256))
            .map((asset) => [asset.sha256, asset]),
        );
        version++;
        rememberNames(assets);
        // What shows the files (the Media tab, the timeline) is told when the list is another.
        if (JSON.stringify([...known.values()]) !== before) changed();
      },
      (error: unknown) => console.warn('The files of the library could not be listed.', error),
    )
    // The files that are only pointed to are looked at too, so that none is taken for there when it is not.
    .then(async () => {
      await refreshLinkStatus();
    })
    .finally(() => {
      loading = null;
    });
  return loading.then(() => known);
}

/** The keys of the files the library only points to (as last read). */
function linkedKeys(): string[] {
  return [...known.values()].filter((asset) => asset.linked === true).map((asset) => asset.sha256);
}

/**
 * Asks how the files the library points to are now, and tells the listeners when one differs
 * from what was known (`assetsVersion` moves on); resolves to whether one did. Never rejects.
 */
export function refreshLinkStatus(): Promise<boolean> {
  // One look at a time: a drive that does not answer must not pile up questions behind it.
  asking ??= lookAtLinks().finally(() => {
    asking = null;
  });
  return asking;
}

/** The look in progress, if any. */
let asking: Promise<boolean> | null = null;

async function lookAtLinks(): Promise<boolean> {
  const keys = linkedKeys();
  const before = statuses;
  let found: MediaStatus[];
  try {
    found = keys.length === 0 ? [] : await call('media.status', { keys });
  } catch (error) {
    console.warn('The state of the linked files could not be read.', error);
    return false;
  }
  statuses = new Map(found.map((status) => [status.key, status]));
  // A file that is another or is not there as it was: what the page holds of its key is dropped
  // (before the listeners are told, so that what they draw again reads the file again).
  for (const status of statuses.values()) {
    const was = before.get(status.key);
    if (was !== undefined && contentDiffers(was, status)) assetContentChanged(status.key);
  }
  const differs =
    statuses.size !== before.size ||
    [...statuses].some(([key, status]) => {
      const was = before.get(key);
      return was === undefined || was.state !== status.state || was.indexed !== status.indexed;
    });
  if (differs) changed();
  return differs;
}

/**
 * Whether the content behind a linked key may be another than at the last look: it is not as it
 * was (a state that changed: it went away or was changed, and may be back, accepted or relinked)
 * or what it holds (`MediaStatus.version`) differs.
 */
function contentDiffers(was: MediaStatus, now: MediaStatus): boolean {
  return was.state !== now.state || was.version !== now.version;
}

/** What the linked file `key` holds as last read (see `MediaStatus.version`); null when it is not known. */
export function linkVersion(key: string): string | null {
  return statuses.get(key)?.version ?? null;
}

/** How the linked file `key` is as last read; null for a file the library holds or one not asked about yet. */
export function linkStatus(key: string): MediaStatus | null {
  return statuses.get(key) ?? null;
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

/** Forgets the file `sha256`, which was moved to the trash (a listing begun before still has it). */
export function forgetAsset(sha256: string): void {
  trashedWhileLoading.add(sha256);
  if (!known.has(sha256)) return;
  known = new Map(known);
  known.delete(sha256);
  changed();
}

/**
 * Whether the library has the file `sha256` to use (as last read): a file it only points to is
 * not to use while its original is not there as it was linked (offline, or changed and not yet
 * accepted): the clips that use it are Media offline, as for a file the library lost.
 */
export function hasAsset(sha256: string): boolean {
  return known.has(sha256) && (statuses.get(sha256)?.state ?? 'ok') === 'ok';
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
 * The files the elements of the layout and the cards of the scenes of `users` name (a hidden
 * element's file too, since a clip can show it), and the files the sound clips of `timeline` play (when given), as an export job lists
 * them: each by its hash, kind and name. A file the page does not know (removed from the library
 * meanwhile) is still listed, so that the export finds it missing and says so: with the name and
 * kind it had in this session, else named by its hash and of the first kind its options take (a
 * video element's file is a video, which a job checks); a sound clip's file as the clip names it.
 */
export function layoutAssets(
  users: AssetUsers,
  assets: ReadonlyMap<string, AssetInfo> = known,
  timeline: Pick<EditTimeline, 'audio'> | null = null,
): AssetRef[] {
  const sounds = new Map(
    (timeline === null ? [] : timelineAssets(timeline)).map((a) => [a.sha256, a]),
  );
  const accepted = jobAssetTypes(users, currentStyles());
  const hashes = new Set([...accepted.keys(), ...sounds.keys()]);
  return [...hashes].sort().map((sha256) => {
    const asset = assets.get(sha256);
    if (asset !== undefined) return { sha256, type: asset.type, name: asset.name };
    const sound = sounds.get(sha256);
    if (sound !== undefined) return sound;
    const takes = accepted.get(sha256) ?? [];
    const seen = kinds.get(sha256);
    const type = seen !== undefined && takes.includes(seen) ? seen : (takes[0] ?? 'png');
    return { sha256, type, name: assetName(sha256) };
  });
}

/**
 * The files `parts` name (the layout's, the saved sound tracks' and the thumbnail's), as a style
 * layout preset lists them (with their sizes, and whether the file is packed or, being too large for
 * a layout preset file, or left out by the user, only named: `planPacking`); null when one is not in the library (the layout preset
 * cannot be saved then).
 */
export function layoutPresetAssets(
  parts: Readonly<LayoutPresetParts>,
  assets: ReadonlyMap<string, AssetInfo> = known,
  /** Files the user chose not to pack (they are only named, like those over the limits). */
  unpacked: ReadonlySet<string> = new Set(),
): LayoutPresetAsset[] | null {
  const listed: LayoutPresetAsset[] = [];
  for (const sha256 of [...partsAssetHashes(parts, currentStyles())].sort()) {
    const asset = assets.get(sha256);
    if (asset === undefined) return null;
    listed.push({ sha256, type: asset.type, name: asset.name, bytes: asset.bytes, packed: true });
  }
  const { named } = planPacking(listed, { exclude: unpacked });
  return listed.map((asset) => ({ ...asset, packed: !named.has(asset.sha256) }));
}
