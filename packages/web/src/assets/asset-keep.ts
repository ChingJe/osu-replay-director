/**
 * Which files of the asset folder the page refers to, so that removing the files nothing uses
 * (`assets.removeUnused`) never takes one of them. The main process itself keeps the files the
 * projects, the settings, the style profiles and the export queue name (it reads them from their
 * files); the page adds what is open (`keepWhileOpen`): a studio's undo history, which can bring
 * back an element whose file is no longer in the project as saved. A file removed by mistake is
 * a user's picture lost, so more is kept rather than less: every SHA-256 written anywhere in what
 * is open, read as text whatever its shape.
 */

import { call } from '../ipc.ts';
import { flushPrefs } from '../prefs-store.ts';
import { flushProjects } from '../studio/project-files.ts';
import { refreshAssets } from './asset-catalogue.ts';

/** A file's hash as the asset folder names it. */
const HASH = /[0-9a-f]{64}/g;

/** What is open and refers to files, read again at every removal. */
const open = new Set<() => unknown>();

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

/** The hashes of the files what is open refers to (see the module's notes). */
export function pageAssetKeep(): Set<string> {
  const keep = new Set<string>();
  for (const source of open) addHashes(JSON.stringify(source()) ?? '', keep);
  return keep;
}

/** How many files removing the unused ones would remove now, and their bytes. */
export async function unusedAssetSize(): Promise<{ files: number; bytes: number }> {
  await savePending();
  return call('assets.unusedSize', { keep: [...pageAssetKeep()] });
}

/**
 * Writes the projects and the settings still waiting, so that the main process, which reads the
 * files that name the pictures in use, sees the latest of them.
 */
async function savePending(): Promise<void> {
  await Promise.all([flushProjects(), flushPrefs()]);
}

/** Removes the files nothing uses (see the module's notes); how many were removed. */
export async function removeUnusedAssets(): Promise<number> {
  await savePending();
  const { removed } = await call('assets.removeUnused', { keep: [...pageAssetKeep()] });
  await refreshAssets();
  return removed;
}
