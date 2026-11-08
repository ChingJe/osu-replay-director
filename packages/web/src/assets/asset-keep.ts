/**
 * Which files of the asset folder the page refers to, so that removing the files nothing uses
 * (`assets.removeUnused`) never takes one of them. The main process itself keeps the files the
 * projects, the settings, the layout presets and the export queue name (it reads them from their
 * files); the page adds what is open (`keepWhileOpen`): a studio's undo history, which can bring
 * back an element whose file is no longer in the project as saved, and the projects and settings it
 * holds without having written them. A file removed by mistake is
 * a user's picture lost, so more is kept rather than less: every SHA-256 written anywhere in what
 * is open, read as text whatever its shape.
 */

import { call } from '../ipc.ts';
import { portableSettings } from '../prefs/prefs-store.ts';
import { settleSaves } from '../save-guard.ts';
import { saveProblem } from '../save-problems.ts';
import { pendingProjects } from '../studio/project-files.ts';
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
  // What the page holds and has not written (the main process reads only the files).
  for (const project of pendingProjects()) addHashes(JSON.stringify(project) ?? '', keep);
  addHashes(JSON.stringify(portableSettings()), keep);
  return keep;
}

/** How many files removing the unused ones would remove now, and their bytes. */
export async function unusedAssetSize(): Promise<{ files: number; bytes: number }> {
  await savePending();
  return call('assets.unusedSize', { keep: [...pageAssetKeep()] });
}

/**
 * Writes the projects and the settings still waiting, so that the main process, which reads the
 * files that name the pictures in use, sees the latest of them. Refuses (throws) when something
 * cannot be written: files could be taken for unused that the unwritten changes use.
 */
async function savePending(): Promise<void> {
  if (await settleSaves()) return;
  throw new Error(
    `${saveProblem()?.short ?? 'Changes are not saved.'} Unused files cannot be told while changes are not written; fix saving first.`,
  );
}

/** Removes the files nothing uses (see the module's notes); how many were removed. */
export async function removeUnusedAssets(): Promise<number> {
  await savePending();
  const { removed } = await call('assets.removeUnused', { keep: [...pageAssetKeep()] });
  await refreshAssets();
  return removed;
}
