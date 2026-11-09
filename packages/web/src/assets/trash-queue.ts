/**
 * Files the user deleted from the library, waiting to be moved to the system's trash. The
 * system's trash cannot be undone by the program, so a deleted file first waits {@link GRACE_MS}
 * as missing (the preview draws "Media offline" for it, its sound is silent) while the user can
 * take the deletion back; then, or when the user leaves the studio or closes the window
 * ({@link settleTrashes}), it is moved with `assets.trash`. A file that cannot be moved (an export
 * is reading it, another program holds it) is kept and counts as there again.
 */

import { IpcCallError, call } from '../ipc.ts';
import { forgetAsset, refreshAssets, setPendingTrash } from './asset-catalogue.ts';

/**
 * How long a deleted file can still be taken back, ms: the toast that offers the Undo is shown
 * for as long (the caller passes this as its duration), so that the button is there exactly while
 * it works.
 */
export const GRACE_MS = 6000;

let graceOverrideMs: number | null = null;

/** The wait in use: {@link GRACE_MS}, or the one {@link setGraceMs} gave. */
export function graceMs(): number {
  return graceOverrideMs ?? GRACE_MS;
}

/** Sets the wait for the files deleted from now on (null: {@link GRACE_MS}); for the test build's hook. */
export function setGraceMs(ms: number | null): void {
  graceOverrideMs = ms;
}

interface Waiting {
  readonly name: string;
  timer: ReturnType<typeof setTimeout> | undefined;
  readonly settled: (problem: string | null) => void;
  /** The move that is under way, once the wait is over. */
  moving: Promise<void> | null;
}

const waiting = new Map<string, Waiting>();
let listeningOn: unknown = null;

/** What is told when `error` kept a file from going to the trash. */
function problemOf(name: string, error: unknown): string {
  if (error instanceof IpcCallError && error.code === 'IN_USE') {
    return `Could not move “${name}” to the trash: it is in use (an export may be reading it). It is kept.`;
  }
  if (error instanceof IpcCallError && error.code === 'NOT_FOUND') {
    return `“${name}” was already gone from the library.`;
  }
  return `Could not move “${name}” to the trash. It is kept.`;
}

/** Moves the file to the trash now (what the wait is for ending); resolves once it is settled. */
function move(sha256: string, entry: Waiting): Promise<void> {
  clearTimeout(entry.timer);
  entry.moving ??= (async () => {
    let problem: string | null = null;
    try {
      await call('assets.trash', { sha256 });
    } catch (error) {
      problem = problemOf(entry.name, error);
    }
    // A file moved is gone from the library, whatever a listing begun before it says.
    if (problem === null) forgetAsset(sha256);
    await refreshAssets();
    waiting.delete(sha256);
    setPendingTrash(sha256, false);
    entry.settled(problem);
  })();
  return entry.moving;
}

/**
 * Counts `sha256` as deleted and moves it to the trash after {@link GRACE_MS}, unless
 * {@link undoTrash} comes first. `settled` runs when the file has been moved (null) or could not
 * be (what to tell the user).
 */
export function startTrash(
  sha256: string,
  name: string,
  settled: (problem: string | null) => void,
): void {
  if (waiting.has(sha256)) return;
  const entry: Waiting = { name, timer: undefined, settled, moving: null };
  waiting.set(sha256, entry);
  setPendingTrash(sha256, true);
  entry.timer = setTimeout(() => void move(sha256, entry), graceMs());
  if (typeof window !== 'undefined' && listeningOn !== window) {
    listeningOn = window;
    window.addEventListener('pagehide', () => void settleTrashes());
  }
}

/** Takes the deletion of `sha256` back; false when it is too late (the file is being moved) or there is none. */
export function undoTrash(sha256: string): boolean {
  const entry = waiting.get(sha256);
  if (entry === undefined || entry.moving !== null) return false;
  clearTimeout(entry.timer);
  waiting.delete(sha256);
  setPendingTrash(sha256, false);
  return true;
}

/**
 * Takes the deletion of `sha256` back (the user pressed Undo): null when it was, else what to tell
 * the user (the file is already on its way to the trash).
 */
export function takeBack(sha256: string, name: string): string | null {
  return undoTrash(sha256)
    ? null
    : `Too late: “${name}” is already moving to the trash. Restore it from the system trash.`;
}

/** Moves every file that waits to the trash now (the user leaves the studio, the window closes). */
export async function settleTrashes(): Promise<void> {
  await Promise.all([...waiting].map(([sha256, entry]) => move(sha256, entry)));
}
