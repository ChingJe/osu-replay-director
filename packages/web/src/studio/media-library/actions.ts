/**
 * What the media library window does with the files selected: puts them in the open project,
 * copies linked ones into the library, removes links, deletes copies (to the system's trash) and
 * shows files in the file manager. Removing and deleting ask first (see `library-removal.ts`); a
 * file is only ever deleted from the library folder, never a linked original. Every action takes
 * just the selected files it fits (see `actionTargets`) and the status line says how many it
 * left out.
 */

import { knownAssets } from '../../assets/asset-catalogue.ts';
import { trashAsset } from '../../assets/trash-asset.ts';
import { formatBytes, plural } from '../../text-format.ts';
import type { ToastKind } from '../../messages.ts';
import { MEDIA_FULL, withMedia } from '../../project/media-list.ts';
import { askRemoval } from '../media/library-removal.ts';
import type { RemovalProject } from '../media/library-removal.ts';
import { copyIntoLibrary, forgetLinks, showFile } from '../media/media-links.ts';
import type { RemovalFile } from '../media/removal-model.ts';
import { skippedNote } from './model.ts';
import type { LibraryAction, LibraryFile } from './model.ts';

/** What the actions need of the window. */
export interface ActionHost {
  /** The project files are added to; null when the window was opened from the settings. */
  readonly project: RemovalProject | null;
  /** Says what happened (the window's status line). */
  say(message: string, kind?: ToastKind): void;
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
  );
  host.say(
    `Added ${plural(chosen.length, 'file')} to the project${skippedNote(skipped)}`,
    'success',
  );
}

/** What the confirmation of a removal is told of a file. */
function removalFile(file: LibraryFile): RemovalFile {
  return {
    sha256: file.key,
    name: file.name,
    linked: file.storage === 'linked',
    copied: file.copied,
    onDisk: file.onDisk,
  };
}

/**
 * Says in one line (the window has only one, and a second message takes the place of the first)
 * what was `done`, null for nothing, and the `problems` that kept the rest from being done.
 */
function sayOutcome(host: ActionHost, done: string | null, problems: readonly string[]): void {
  if (problems.length === 0) {
    if (done !== null) host.say(done, 'success');
  } else host.say([...(done === null ? [] : [`${done}.`]), ...problems].join(' '), 'error');
}

/** Removes the links of `files` after asking (the originals are not touched). */
async function removeLinks(
  host: ActionHost,
  files: readonly LibraryFile[],
  skipped: number,
): Promise<void> {
  const answer = await askRemoval('unlink', files.map(removalFile), host.project);
  if (answer.status === 'failed') host.say(answer.message, 'error');
  if (answer.status !== 'confirmed') return;
  const failures: string[] = [];
  const { removed, problem } = await answer.carryOut(() =>
    forgetLinks(
      { toast: (message) => void failures.push(message) },
      files.map((file) => ({ key: file.key, name: file.name })),
    ),
  );
  sayOutcome(
    host,
    removed.length === 0
      ? null
      : `Removed ${plural(removed.length, 'link')}${failures.length > 0 ? ` (${failures.length} could not be removed)` : ''}${skippedNote(skipped)}`,
    [...failures.slice(0, 1), ...(problem === null ? [] : [problem])],
  );
}

/** Moves the copies in `files` to the system's trash after asking. */
async function deleteFiles(
  host: ActionHost,
  files: readonly LibraryFile[],
  skipped: number,
): Promise<void> {
  const answer = await askRemoval('delete', files.map(removalFile), host.project);
  if (answer.status === 'failed') host.say(answer.message, 'error');
  if (answer.status !== 'confirmed') return;
  let freed = 0;
  const failures: string[] = [];
  const { removed: trashed, problem } = await answer.carryOut(async () => {
    const gone: string[] = [];
    for (const file of files) {
      const failed = await trashAsset(file.key, file.name);
      if (failed === null) {
        gone.push(file.key);
        freed += file.onDisk;
      } else failures.push(failed);
    }
    return gone;
  });
  sayOutcome(
    host,
    trashed.length === 0
      ? null
      : `Deleted ${plural(trashed.length, 'file')} · ${formatBytes(freed)} freed${failures.length > 0 ? ` (${failures.length} could not be deleted)` : ''}${skippedNote(skipped)}`,
    [...failures.slice(0, 1), ...(problem === null ? [] : [problem])],
  );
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
