/**
 * What the page could not keep, as one state for the whole page: the prefs and the projects each
 * report a problem while they hold changes they could not write (or, for the prefs, settings
 * they could not read, so that writing would replace them with defaults), and clear it when the
 * write succeeds. The page shows it for as long as it lasts (`shell/projects/save-indicator.ts`), and
 * whatever would lose or leave behind the changes (leaving the player, switching library,
 * exporting a project, closing the window) asks `settleSaves` first.
 */

import { IpcCallError } from './ipc.ts';
import { describeError } from './messages.ts';

/** Why something is not saved: a short line first, the details after. */
export interface SaveProblem {
  /** "Not saved — a file cannot be written." */
  readonly short: string;
  readonly detail: string;
}

/** `prefs-read`: the settings were not read (not changes waiting: nothing is lost by closing). */
export type SaveSource = 'prefs' | 'projects' | 'prefs-read';

const problems = new Map<SaveSource, SaveProblem>();
const listeners = new Set<() => void>();

/** The reason in a few words, from the failure of a write. */
function reasonOf(error: unknown): string {
  if (error instanceof IpcCallError) {
    if (error.code === 'WRITE_FAILED') return 'a file cannot be written';
    if (error.code === 'NO_SPACE') return 'the drive is full';
    if (error.code === 'FOLDER_UNREACHABLE') return 'its folder cannot be reached';
    if (error.code === 'IN_USE') return 'a file is open in another program';
    if (error.code === 'LIBRARY_MOVING') return 'the library is being moved';
  }
  return 'it could not be written';
}

const REFUSED_WRITES: ReadonlySet<string | null> = new Set([
  'WRITE_FAILED',
  'NO_SPACE',
  'FOLDER_UNREACHABLE',
  'IN_USE',
  'LIBRARY_MOVING',
]);

/** Whether `error` says the folder or its drive refused a write, which may go through later. */
export function isRefusedWrite(error: unknown): boolean {
  return error instanceof IpcCallError && REFUSED_WRITES.has(error.code);
}

/** The problem of a failed write of `what` ("The project"), kept in memory until it is written. */
export function problemOfFailedWrite(what: string, error: unknown): SaveProblem {
  if (error instanceof IpcCallError && error.code === 'NEWER_VERSION') {
    return {
      short: 'Not saved — a newer version of the app made the file.',
      detail: `${describeError(error)} The file is not written over, so the changes are lost when you close the app.`,
    };
  }
  if (error instanceof IpcCallError && error.code === 'CHANGED_ELSEWHERE') {
    return {
      short: 'Not saved — the file was changed elsewhere.',
      detail: `${describeError(error)} The changes made here are not written, so they are lost when you close the app.`,
    };
  }
  const why = describeError(error).replace(/\.$/, '');
  return {
    short: `Not saved — ${reasonOf(error)}.`,
    detail: `${what} could not be saved (${why}). The changes are kept until you close the app; they are written when the problem is gone.`,
  };
}

let held = 0;

/** Nothing the page saves is written until the function returned is called. */
export function holdSaves(): () => void {
  held++;
  return () => held--;
}

export function savesHeld(): boolean {
  return held > 0;
}

/** Sets (or, with null, clears) what `source` could not keep. */
export function setSaveProblem(source: SaveSource, problem: SaveProblem | null): void {
  if (problem === null) {
    if (!problems.delete(source)) return;
  } else {
    problems.set(source, problem);
  }
  for (const listener of listeners) listener();
}

/**
 * What is not saved now (the prefs' problem first): changes waiting for a write that failed; null
 * when everything is saved. Settings that could not be read are not among them (see
 * {@link shownProblem}): there is nothing of the user's to lose.
 */
export function saveProblem(): SaveProblem | null {
  return problems.get('prefs') ?? problems.get('projects') ?? null;
}

export const STILL_SAVING = 'Your changes are still being saved.';

/** Why something is refused while not all is saved: `whenFailed` follows the reason of a write that failed. */
export function whyNotSaved(whenFailed: string): string {
  const problem = saveProblem();
  return problem === null
    ? `${STILL_SAVING} Try again in a moment.`
    : `${problem.short} ${whenFailed}`;
}

/** What the page shows: {@link saveProblem}, or else that the settings were not read. */
export function shownProblem(): SaveProblem | null {
  return saveProblem() ?? problems.get('prefs-read') ?? null;
}

/** Calls `listener` whenever the problem appears, changes or goes; returns what stops it. */
export function onSaveProblem(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
