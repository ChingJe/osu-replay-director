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

import { assetKeysIn } from '@ord/core';
import type { AssetChannels, AssetUsage, KeptAsset } from '@ord/core';
import { call } from '../ipc.ts';
import { plural } from '../text-format.ts';
import { portableSettings } from '../prefs/prefs-store.ts';
import { settleSaves } from './save-guard.ts';
import { whyNotSaved } from '../save-problems.ts';
import { pendingProjects } from './project-files.ts';
import { refreshAssets } from '../assets/asset-catalogue.ts';
import { notMoved, notMovedText } from '../assets/trash-asset.ts';

/** What is open and refers to files, read again at every removal. */
const open = new Set<() => unknown>();

/** Adds every hash written in `text` to `into`. */
function addHashes(text: string, into: Set<string>): void {
  for (const key of assetKeysIn(text)) into.add(key);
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

/** A file removing the unused ones would remove, with what the library holds of it (0 for a linked file). */
export type UnusedAsset = AssetChannels['assets.unused']['response']['files'][number];

/** What the main process judges of the files nothing saved uses, and what the page itself holds. */
export interface KeepJudgement {
  /** The files removing the unused ones would remove now. */
  readonly files: UnusedAsset[];
  /** Why each other file stays when nothing uses it, by hash. */
  readonly kept: ReadonlyMap<string, KeptAsset>;
  /** The hashes what is open (or not yet written) names; those are kept whatever the files say. */
  readonly held: ReadonlySet<string>;
}

/**
 * Judges the files of the library: which the removal of the unused ones would take, which it
 * keeps and why. The one place that says so, for the media library's list and for the removal.
 */
export async function judgeLibrary(): Promise<KeepJudgement> {
  await savePending();
  const held = pageAssetKeep();
  const { files, kept } = await call('assets.unused', { keep: [...held] });
  return { files, kept: new Map(kept.map((entry) => [entry.sha256, entry])), held };
}

/** The files removing the unused ones would remove now. */
export async function unusedAssets(): Promise<UnusedAsset[]> {
  return (await judgeLibrary()).files;
}

/** The files of `after` that `before` does not list: what a change freed (by hash). */
export function newlyUnused(
  before: readonly UnusedAsset[],
  after: readonly UnusedAsset[],
): UnusedAsset[] {
  const had = new Set(before.map((file) => file.sha256));
  return after.filter((file) => !had.has(file.sha256));
}

/** Who uses some files, and which of them the page itself still holds. */
export interface UsageForRemoval {
  readonly usage: AssetUsage[];
  /** The asked-for files that what is open (or not yet written) names, whatever the files say. */
  readonly held: ReadonlySet<string>;
}

/**
 * Who uses `sha256`, with where, for judging whether they may be taken away. The pending saves
 * are written first (a file just added to a project is named by no file until then), and the
 * hashes the page holds itself (see the module's notes) are told apart, so that a file only the
 * open studio's history still names is not taken for unused.
 */
export async function usageForRemoval(sha256: readonly string[]): Promise<UsageForRemoval> {
  await savePending();
  const usage = await call('assets.usage', { sha256: [...sha256], places: true });
  const keep = pageAssetKeep();
  return { usage, held: new Set(sha256.filter((key) => keep.has(key))) };
}

/**
 * Writes the projects and the settings still waiting, so that the main process, which reads the
 * files that name the pictures in use, sees the latest of them. Refuses (throws) when something
 * cannot be written: files could be taken for unused that the unwritten changes use.
 */
async function savePending(): Promise<void> {
  if (await settleSaves()) return;
  throw new Error(
    whyNotSaved('Unused files cannot be told while changes are not written; fix saving first.'),
  );
}

/** What became of the unused files the user confirmed. */
export interface UnusedRemoval {
  /** How many went to the system's trash. */
  readonly moved: number;
  /** How many links were removed. */
  readonly links: number;
  /** How many stayed as something uses them now. */
  readonly used: number;
  /** All that are still there, by hash. */
  readonly stayed: ReadonlySet<string>;
  /** What to tell of those that should have gone; null when all of them went. */
  readonly problem: string | null;
}

/** Removes those of `files` (as {@link unusedAssets} listed them) that nothing has come to use since. */
export async function removeUnusedAssets(files: readonly UnusedAsset[]): Promise<UnusedRemoval> {
  await savePending();
  const {
    removed,
    links = 0,
    failed = [],
    linksLeft = [],
    kept = [],
  } = await call('assets.removeUnused', {
    keep: [...pageAssetKeep()],
    only: files.map((file) => file.sha256),
  });
  await refreshAssets();
  const names = new Map(files.map((file) => [file.sha256, file.name]));
  return {
    moved: removed - links,
    links,
    used: kept.filter((file) => file.note === undefined).length,
    stayed: new Set([...failed, ...kept].map((file) => file.sha256).concat(linksLeft)),
    problem:
      [
        notMovedText(
          failed.map((file) => notMoved(names.get(file.sha256) ?? file.sha256, file.inUse)),
        ),
        linksLeft.length === 0 ? null : `${plural(linksLeft.length, 'link')} could not be removed.`,
        kept.find((file) => file.note !== undefined)?.note ?? null,
      ]
        .filter((text) => text !== null)
        .join(' ') || null,
  };
}
