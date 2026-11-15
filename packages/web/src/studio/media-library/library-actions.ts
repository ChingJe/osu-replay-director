/**
 * What the media library window does with the files selected: puts them in the open project,
 * copies linked ones into the library, removes links, deletes copies (to the system's trash) and
 * shows files in the file manager. Removing and deleting ask first, naming who uses the files; a
 * file is only ever deleted from the library folder, never a linked original. Every action takes
 * just the selected files it fits (see `actionTargets`) and the status line says how many it
 * left out.
 */

import type { AssetUsage } from '@ord/core';
import { forgetAsset, knownAssets, refreshAssets } from '../../assets/asset-catalogue.ts';
import { usageForRemoval } from '../../project/asset-keep.ts';
import { trashAsset } from '../../assets/trash-asset.ts';
import { call } from '../../ipc.ts';
import { countOf, describeError, formatBytes } from '../../messages.ts';
import type { ToastKind } from '../../messages.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { MEDIA_FULL, withMedia } from '../media/media-list.ts';
import { copyIntoLibrary, showFile } from '../media/media-links.ts';
import { confirmRemoval } from './library-confirm.ts';
import { skippedNote } from './library-model.ts';
import type { LibraryAction, LibraryFile } from './library-model.ts';

/** What the actions need of the window. */
export interface ActionHost {
  /** The project files are added to; null when the window was opened from the settings. */
  readonly project: { readonly state: StudioState } | null;
  /** Says what happened (the window's status line). */
  say(message: string, kind?: ToastKind): void;
}

/** `files` as they are used now, who uses them with where, and the files only the page itself holds. */
interface Judged {
  readonly files: readonly LibraryFile[];
  readonly usage: AssetUsage[];
  readonly held: readonly LibraryFile[];
}

/**
 * Who uses `files` now: pending saves are written first and the users are read again (the
 * window's list may be a moment old), and the files only what the page holds names (an open
 * studio's history) are told apart. Null when that failed (it is said).
 */
async function judge(host: ActionHost, files: readonly LibraryFile[]): Promise<Judged | null> {
  try {
    const { usage, held } = await usageForRemoval(files.map((file) => file.key));
    const users = new Map(usage.map((entry) => [entry.sha256, entry]));
    const now = files.map((file) => ({
      ...file,
      projects: (users.get(file.key)?.projects ?? []).map(({ id, name }) => ({ id, name })),
      layoutPresets: (users.get(file.key)?.layoutPresets ?? []).map(({ id, name }) => ({
        id,
        name,
      })),
    }));
    // A file a saved project or layout preset names is told by its users; the rest only by this.
    const alone = now.filter(
      (file) => held.has(file.key) && file.projects.length + file.layoutPresets.length === 0,
    );
    return { files: now, usage, held: alone };
  } catch (error) {
    host.say(`Could not tell where the files are used. ${describeError(error)}`, 'error');
    return null;
  }
}

/** Puts `files` in the open project's media list as one step. */
function addToProject(host: ActionHost, files: readonly LibraryFile[], skipped: number): void {
  if (host.project === null) return;
  const { state } = host.project;
  const chosen = files.flatMap((file) => {
    const info = knownAssets().get(file.key);
    return info === undefined ? [] : [{ sha256: file.key, type: info.type, name: file.name }];
  });
  const media = withMedia(state.committed.media, chosen);
  if (media === null) {
    host.say(MEDIA_FULL, 'error');
    return;
  }
  state.commit(
    { media },
    chosen.length === 1
      ? `Add ${chosen[0]!.name} to the project`
      : `Add ${chosen.length} files to the project`,
    false,
  );
  host.say(
    `Added ${countOf(chosen.length, 'file')} to the project${skippedNote(skipped)}`,
    'success',
  );
}

/** Removes the links of `files` after asking (the originals are not touched). */
async function removeLinks(
  host: ActionHost,
  files: readonly LibraryFile[],
  skipped: number,
): Promise<void> {
  const judged = await judge(host, files);
  if (judged === null || !(await confirmRemoval('unlink', judged))) return;
  let removed = 0;
  for (const file of files) {
    try {
      await call('media.removeLink', { key: file.key });
      forgetAsset(file.key);
      removed++;
    } catch (error) {
      host.say(`The link to ${file.name} could not be removed. ${describeError(error)}`, 'error');
    }
  }
  await refreshAssets();
  if (removed > 0)
    host.say(`Removed ${countOf(removed, 'link')}${skippedNote(skipped)}`, 'success');
}

/** Moves the copies in `files` to the system's trash after asking. */
async function deleteFiles(
  host: ActionHost,
  files: readonly LibraryFile[],
  skipped: number,
): Promise<void> {
  const judged = await judge(host, files);
  if (judged === null || !(await confirmRemoval('delete', judged))) return;
  let freed = 0;
  let deleted = 0;
  const problems: string[] = [];
  for (const file of files) {
    const problem = await trashAsset(file.key, file.name);
    if (problem === null) {
      deleted++;
      freed += file.onDisk;
    } else problems.push(problem);
  }
  if (problems.length > 0) host.say(problems[0]!, 'error');
  if (deleted > 0) {
    host.say(
      `Deleted ${countOf(deleted, 'file')} · ${formatBytes(freed)} freed${skippedNote(skipped)}`,
      'success',
    );
  }
}

/**
 * Runs `action` on `targets` (the selected files it fits; `skipped` is how many it left out).
 * Resolves once it is done; never rejects.
 */
export async function runLibraryAction(
  host: ActionHost,
  action: LibraryAction,
  targets: readonly LibraryFile[],
  skipped: number,
): Promise<void> {
  if (targets.length === 0) return;
  const link = { toast: (message: string, kind?: ToastKind) => host.say(message, kind) };
  switch (action) {
    case 'add':
      addToProject(host, targets, skipped);
      return;
    case 'copy':
      for (const file of targets) await copyIntoLibrary(link, file.key, file.name);
      return;
    case 'unlink':
      await removeLinks(host, targets, skipped);
      return;
    case 'delete':
      await deleteFiles(host, targets, skipped);
      return;
    case 'show':
      for (const file of targets) await showFile(link, file.key);
      return;
  }
}
