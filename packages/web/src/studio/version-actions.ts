/**
 * Saving the project as a new version and renaming it: the two dialogs of the studio's header and
 * keys, and what they do with the project's file (`VersionFile`, which the project host gives).
 */

import { freeProjectName, nextProjectName, versionNameProblem } from '@ord/core';
import type { ProjectSummary } from '@ord/core';
import { describeError } from '../messages.ts';
import type { ToastKind } from '../ui/toast.ts';
import { askVersionName } from '../ui/version-dialog.ts';

import type { SaveStatusHost } from './save-status.ts';

/** What the dialogs need of the project's file. */
export interface VersionFile extends Pick<SaveStatusHost, 'id' | 'name'> {
  /** The play's versions in the library now, the one saved last first. */
  versions(): Promise<ProjectSummary[]>;
  /** Saves the project as a new version called `name` and goes on in it; rejects when refused. */
  saveAs(name: string): Promise<void>;
  /** Gives the version the name `name`; rejects when refused. */
  rename(name: string): Promise<void>;
  /** Opens the version `id` in place of the open one; rejects when it cannot be. */
  switchTo(id: string): Promise<void>;
  /** The play the versions are of, as the library lists it. */
  play(): { readonly title: string; readonly subtitle: string };
}

type Toast = (message: string, kind?: ToastKind) => void;

/** The names of `versions` other than the one with id `except`. */
function namesOf(versions: readonly ProjectSummary[], except: string | null): string[] {
  return versions.flatMap((entry) =>
    entry.meta === null || entry.id === except ? [] : [entry.meta.name],
  );
}

/**
 * Asks for the name of a new version (Save as…, Ctrl+Shift+S) and saves the project as it. The
 * name starts as the current one with the next number ("Final cut 2"); a draft starts as the
 * play's title, as its first write would be named.
 */
export async function askSaveAs(file: VersionFile, toast: Toast): Promise<void> {
  let taken: string[];
  try {
    taken = namesOf(await file.versions(), null);
  } catch (error) {
    toast(describeError(error), 'error');
    return;
  }
  const draft = file.id() === null;
  const saved = await askVersionName({
    title: 'Save as…',
    name: 'save-as',
    intro: [
      'Copies the timeline, layout and media of ',
      { bold: file.name() },
      ' into a new version of this replay. You keep working in the copy; the original stays as it is.',
    ],
    value: draft ? freeProjectName(file.name(), taken) : nextProjectName(file.name(), taken),
    action: 'Save',
    problem: (name) => versionNameProblem(name, taken),
    submit: (name) => file.saveAs(name),
  });
  if (saved !== null) toast(`Saved as ‘${saved}’`, 'success');
}

/**
 * Asks for the version's new name (Rename…, F2). The name it has is not "taken" by itself: a
 * name left as it was does nothing.
 */
export async function askRename(file: VersionFile, toast: Toast): Promise<void> {
  let taken: string[];
  try {
    taken = namesOf(await file.versions(), file.id());
  } catch (error) {
    toast(describeError(error), 'error');
    return;
  }
  await askVersionName({
    title: 'Rename…',
    name: 'rename',
    intro: [
      'Changes the name of ',
      { bold: file.name() },
      '. Its timeline and layout stay as they are.',
    ],
    value: file.name(),
    action: 'Rename',
    problem: (name) => versionNameProblem(name, taken),
    submit: (name) => file.rename(name),
  });
}
