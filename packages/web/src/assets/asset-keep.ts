/**
 * Which files of the asset folder the page refers to, so that removing the files nothing uses
 * (`assets.removeUnused`, which itself keeps those of the style profiles and the export queue)
 * never takes one of them. A file removed by mistake is a user's picture lost, so the page keeps
 * more rather than less:
 *
 * - every SHA-256 written anywhere in the page's storage, read as text whatever its shape (the
 *   kept projects with their layouts and thumbnails, the presets kept before style profiles, the
 *   settings), so that a reference of a shape this version does not know is kept too;
 * - every one held by what is open (`keepWhileOpen`): a studio's undo history, which can bring
 *   back an element whose file is no longer in the project as saved.
 */

import { call } from '../ipc.ts';
import { refreshAssets } from './asset-catalogue.ts';

/** Minimal `Storage`, so that tests can pass a fake. */
export type KeepStorage = Pick<Storage, 'getItem' | 'key' | 'length'>;

/** A file's hash as the asset folder names it. */
const HASH = /[0-9a-f]{64}/g;

/** What is open and refers to files, read again at every removal. */
const open = new Set<() => unknown>();

function pageStorage(): KeepStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Adds every hash written in `text` to `into`. */
function addHashes(text: string, into: Set<string>): void {
  for (const [hash] of text.matchAll(HASH)) into.add(hash);
}

/**
 * Keeps the files `source` refers to (any plain data: it is read as JSON text) from removal
 * until the function returned is called.
 */
export function keepWhileOpen(source: () => unknown): () => void {
  // Each call its own entry, even for the same function.
  const entry = (): unknown => source();
  open.add(entry);
  return () => open.delete(entry);
}

/** The hashes of the files the page refers to (see the module's notes). */
export function pageAssetKeep(store: KeepStorage | null = pageStorage()): Set<string> {
  const keep = new Set<string>();
  try {
    for (let index = 0; index < (store?.length ?? 0); index++) {
      const key = store!.key(index);
      if (key !== null) addHashes(store!.getItem(key) ?? '', keep);
    }
  } catch {
    // Storage may be disabled: it holds nothing then.
  }
  for (const source of open) addHashes(JSON.stringify(source()) ?? '', keep);
  return keep;
}

/** How many files removing the unused ones would remove now, and their bytes. */
export function unusedAssetSize(): Promise<{ files: number; bytes: number }> {
  return call('assets.unusedSize', { keep: [...pageAssetKeep()] });
}

/** Removes the files nothing uses (see the module's notes); how many were removed. */
export async function removeUnusedAssets(): Promise<number> {
  const { removed } = await call('assets.removeUnused', { keep: [...pageAssetKeep()] });
  await refreshAssets();
  return removed;
}
