/**
 * Saving the project as a new version and renaming it: the two dialogs of the studio's header and
 * keys, and what they do with the project's file (`VersionFile`, which the project host gives).
 */

import { namesOf, newProjectId } from '@ord/core';
import { describeError } from '../../messages.ts';
import type { ToastKind } from '../../messages.ts';
import { Exclusive } from '../../ui/exclusive.ts';
import { askCopyVersion, askRenameVersion } from '../../ui/version-dialog.ts';
import type { VersionFile } from './file-host.ts';

type Toast = (message: string, kind?: ToastKind) => void;

/** Only one of the two dialogs is asked at a time, from its key (twice in a row) to its end. */
const asking = new Exclusive();

/**
 * Asks for the name of a new version (Save as…, Ctrl+Shift+S) and saves the project as it. The
 * name starts as the current one with the next number ("Final cut 2"); a draft starts as the
 * play's title, as its first write would be named.
 */
export function askSaveAs(file: VersionFile, toast: Toast): Promise<void> {
  return asking.run(() => saveAs(file, toast));
}

async function saveAs(file: VersionFile, toast: Toast): Promise<void> {
  file.stay();
  let taken: string[];
  try {
    taken = namesOf(await file.versions());
  } catch (error) {
    toast(describeError(error), 'error');
    return;
  }
  // One id for the dialog: a write told as failed may have been made, and is then made again.
  const id = newProjectId();
  const saved = await askCopyVersion({
    title: 'Save as…',
    name: 'save-as',
    current: file.name(),
    draft: file.id() === null,
    taken,
    goesOn: true,
    submit: (name) => file.saveAs(name, id),
  });
  if (saved !== null) toast(`Saved as ‘${saved}’`, 'success');
}

/**
 * Asks for the version's new name (Rename…, F2). The name it has is not "taken" by itself: a
 * name left as it was does nothing.
 */
export function askRename(file: VersionFile, toast: Toast): Promise<void> {
  return asking.run(() => rename(file, toast));
}

async function rename(file: VersionFile, toast: Toast): Promise<void> {
  file.stay();
  let taken: string[];
  try {
    taken = namesOf(await file.versions(), file.id());
  } catch (error) {
    toast(describeError(error), 'error');
    return;
  }
  await askRenameVersion({ current: file.name(), taken, submit: (name) => file.rename(name) });
}
