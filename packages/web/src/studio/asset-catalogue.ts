/**
 * The files of the library's asset folder as the page knows them (`assets.list`): their names
 * and kinds by hash, for the inspector's picture fields, the export job's list of files and the
 * style profiles' (which name each file). Kept once per page and read again when a file is
 * added or removed.
 */

import { BUILTIN_STYLES, IMAGE_TYPES, layoutAssetHashes } from '@ord/core';
import type {
  AssetInfo,
  AssetRef,
  AssetType,
  ImageType,
  ProfileAsset,
  VideoLayout,
} from '@ord/core';
import { IpcCallError, call } from '../ipc.ts';
import { describeError } from '../messages.ts';
import type { ToastKind } from '../ui/toast.ts';
import type { FileChooser } from './options-form.ts';

let known = new Map<string, AssetInfo>();
let loading: Promise<void> | null = null;

/** Reads the asset folder again (once at a time); keeps what was known when it cannot. */
export function refreshAssets(): Promise<ReadonlyMap<string, AssetInfo>> {
  loading ??= call('assets.list', {})
    .then(
      (assets) => {
        known = new Map(assets.map((asset) => [asset.sha256, asset]));
      },
      (error: unknown) => console.warn('The files of the library could not be listed.', error),
    )
    .finally(() => {
      loading = null;
    });
  return loading.then(() => known);
}

/** Adds a file the page was just given (`dialog.pickAsset`). */
export function rememberAsset(asset: AssetInfo): void {
  known = new Map(known).set(asset.sha256, asset);
}

/** The name the page shows for the file `sha256`: its own, or the start of its hash. */
export function assetName(sha256: string): string {
  return known.get(sha256)?.name ?? `${sha256.slice(0, 12)}…`;
}

/**
 * The files `layout` names, as an export job lists them: each by its hash, kind and name. A file
 * the page does not know (removed from the library meanwhile) is still listed, as a PNG named by
 * its hash, so that the export finds it missing and says so.
 */
export function layoutAssets(
  layout: Readonly<VideoLayout>,
  assets: ReadonlyMap<string, AssetInfo> = known,
): AssetRef[] {
  return [...layoutAssetHashes(layout, BUILTIN_STYLES)].sort().map((sha256) => {
    const asset = assets.get(sha256);
    return asset === undefined
      ? { sha256, type: 'png', name: assetName(sha256) }
      : { sha256, type: asset.type, name: asset.name };
  });
}

/**
 * The files `layout` names, as a style profile packs them (with their sizes); null when one is
 * not in the library (the profile cannot be saved then).
 */
export function profileAssets(
  layout: Readonly<VideoLayout> | undefined,
  assets: ReadonlyMap<string, AssetInfo> = known,
): ProfileAsset[] | null {
  const listed: ProfileAsset[] = [];
  for (const sha256 of [...layoutAssetHashes(layout, BUILTIN_STYLES)].sort()) {
    const asset = assets.get(sha256);
    if (asset === undefined) return null;
    listed.push({ sha256, type: asset.type, name: asset.name, bytes: asset.bytes });
  }
  return listed;
}

const isImageType = (type: AssetType): type is ImageType =>
  (IMAGE_TYPES as readonly string[]).includes(type);

/**
 * How the studio's forms choose files: the main process's open dialog adds the file to the
 * library (`dialog.pickAsset`); a file refused is told with `toast`.
 */
export function libraryFileChooser(
  toast: (message: string, kind?: ToastKind) => void,
): FileChooser {
  return {
    async pick(types) {
      try {
        const picked = await call('dialog.pickAsset', { types: types.filter(isImageType) });
        if (picked === null) return null;
        rememberAsset(picked);
        return picked.sha256;
      } catch (error) {
        // A picture refused or not readable: the main process says why (never with a path).
        const told =
          error instanceof IpcCallError &&
          (error.code === 'UNSUPPORTED_TYPE' || error.code === 'NOT_FOUND');
        toast(told ? error.message : describeError(error), 'error');
        return null;
      }
    },
    name: assetName,
  };
}
