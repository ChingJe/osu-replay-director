/**
 * The bytes of the files of the asset folder (`ord://asset/<sha256>`) that are read whole,
 * shared within a window: the sound files (WAV, MP3, Ogg, FLAC), which are decoded as a whole,
 * and pictures. Videos are not read here: they are read by byte range through their index
 * (`media-file.ts`), so that a file of hours is never held. One fetch serves those asking at
 * once, and the bytes are kept for whoever asks next for as long as something still holds them
 * (weakly referred to, so never kept for nothing). A file the folder holds never changes (its
 * name is the hash of its content), but a linked file's key stays when its original is replaced
 * and accepted: what is kept for a key is let go of when `assetContentChanged` says so.
 */

import { onAssetContentChanged } from './asset-content.ts';

const kept = new Map<string, WeakRef<Uint8Array>>();
const fetching = new Map<string, Promise<Uint8Array | null>>();

/** The bytes of the file `sha256` of the asset folder; null when the folder does not have it. */
export function assetBytes(sha256: string): Promise<Uint8Array | null> {
  const known = kept.get(sha256)?.deref();
  if (known !== undefined) return Promise.resolve(known);
  let pending = fetching.get(sha256);
  if (pending === undefined) {
    pending = (async () => {
      const response = await fetch(`ord://asset/${sha256}`);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`HTTP ${response.status} for a file of the library`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      // A fetch the key's content changed under is not kept: it may hold the old file.
      if (fetching.get(sha256) === pending) kept.set(sha256, new WeakRef(bytes));
      return bytes;
    })().finally(() => {
      if (fetching.get(sha256) === pending) fetching.delete(sha256);
    });
    fetching.set(sha256, pending);
  }
  return pending;
}

onAssetContentChanged((key) => {
  kept.delete(key);
  fetching.delete(key);
});
