/**
 * The projects as files of the library folder, through the main process: a project is read when
 * its play is opened and written a moment after it changes. Changes are collected: a project
 * edited all the time is written at most once per {@link WRITE_INTERVAL_MS}, and all that is
 * waiting is written at once when the user leaves the player (`flushProjects`) or the page is
 * closed. A write that fails is told once, the project stays in memory (and is what opening it
 * again gives), and the next change writes it again.
 */

import type { ProjectMeta, StoredProject } from '@ord/core';
import { call } from '../ipc.ts';
import { problemOfFailedWrite, setSaveProblem } from '../save-problems.ts';

/** How long a change may wait before it is written. */
const WRITE_INTERVAL_MS = 1000;

interface Pending {
  readonly meta: ProjectMeta;
  readonly project: unknown;
}

/** Projects not written yet, by key (the latest change of each). */
const pending = new Map<string, Pending>();
let timer: ReturnType<typeof setTimeout> | undefined;
/** The writes in order, so that a flush waits for those under way. */
let writing: Promise<void> = Promise.resolve();
let failing = false;
/** Things to finish before the next write: a file set aside, so that the write does not replace it. */
const barriers: Promise<unknown>[] = [];
/** The page that listens for `pagehide` (there is one in the app; tests make several). */
let listeningOn: unknown = null;
let reportError: (message: string) => void = (message) => console.error(message);

/** Tells `report` when a project cannot be saved (the page shows it to the user). */
export function onProjectSaveError(report: (message: string) => void): void {
  reportError = report;
}

/** Whether there is a main process to keep projects (a plain browser has none). */
function hasBridge(): boolean {
  return typeof window !== 'undefined' && window.ord !== undefined;
}

async function writePending(): Promise<void> {
  // What must happen to a file before a project is written over it (setting it aside).
  await Promise.allSettled(barriers.splice(0));
  for (const [key, entry] of [...pending]) {
    try {
      await call('projects.save', { key, meta: entry.meta, project: entry.project });
      // Kept if it changed while it was written.
      if (pending.get(key) === entry) pending.delete(key);
    } catch (error) {
      const problem = problemOfFailedWrite('The project', error);
      setSaveProblem('projects', problem);
      if (!failing) {
        failing = true;
        reportError(problem.short);
      }
      // The others are not tried again before the next change: they would fail the same way.
      return;
    }
  }
  failing = false;
  setSaveProblem('projects', null);
}

/** Has the next write wait for `done` (a file that must be set aside first). */
export function holdProjectWrites(done: Promise<unknown>): void {
  barriers.push(done);
}

/** The projects waiting to be written (a failed write's included), as plain data. */
export function pendingProjects(): unknown[] {
  return [...pending.values()].map((entry) => entry.project);
}

/** Writes what is waiting; resolves when it has been tried (never rejects). */
export function flushProjects(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  writing = writing.then(writePending);
  return writing;
}

/**
 * Keeps `project` (plain data) under `key`, described by `meta`: written within
 * {@link WRITE_INTERVAL_MS}.
 */
export function saveProject(key: string, meta: ProjectMeta, project: unknown): void {
  if (!hasBridge()) return;
  // A copy, as it is now: the project is edited on.
  pending.set(key, { meta, project: JSON.parse(JSON.stringify(project)) as unknown });
  if (listeningOn !== window) {
    listeningOn = window;
    window.addEventListener('pagehide', () => void flushProjects());
  }
  timer ??= setTimeout(() => void flushProjects(), WRITE_INTERVAL_MS);
}

/**
 * The project stored under `key` (`peek`: a damaged file is left where it is, for the window that changes nothing): what is waiting to be written when there is such a change (a
 * failed write included), else what the main process has.
 */
export async function loadStoredProject(
  key: string,
  options: { peek?: boolean } = {},
): Promise<StoredProject> {
  const waiting = pending.get(key);
  if (waiting !== undefined) {
    return { status: 'ok', project: waiting.project, meta: waiting.meta, modifiedAt: Date.now() };
  }
  // A write under way may be this project's.
  await writing;
  return call('projects.get', options.peek === true ? { key, peek: true } : { key });
}
