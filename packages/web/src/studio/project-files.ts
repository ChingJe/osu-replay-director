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
/** Things to finish before the next write: a file set aside, so that the write does not replace it. */
const barriers: (() => Promise<unknown>)[] = [];
/** The page that listens for `pagehide` (there is one in the app; tests make several). */
let listeningOn: unknown = null;

/** What is known of the writes of one project's file (see {@link writeStatusOf}). */
export interface WriteStatus {
  /** A change is waiting to be written (or being written). */
  readonly unwritten: boolean;
  /** When the last write of this page's session succeeded; null when none has. */
  readonly savedAt: number | null;
  /** The last write failed and none has succeeded since. */
  readonly failed: boolean;
}

const savedAt = new Map<string, number>();
const failedKeys = new Set<string>();
/** The key of the project being written now. */
let writingKey: string | null = null;
const statusListeners = new Set<() => void>();

function statusChanged(): void {
  for (const listener of statusListeners) listener();
}

/** What is known of the writes of the project under `key`. */
export function writeStatusOf(key: string): WriteStatus {
  return {
    unwritten: pending.has(key) || writingKey === key,
    savedAt: savedAt.get(key) ?? null,
    failed: failedKeys.has(key),
  };
}

/** Calls `listener` whenever a project's write status changes; returns what stops it. */
export function onWriteStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

/** Whether there is a main process to keep projects (a plain browser has none). */
function hasBridge(): boolean {
  return typeof window !== 'undefined' && window.ord !== undefined;
}

async function writePending(): Promise<void> {
  // What must happen to a file before a project is written over it (setting it aside): until it
  // has, nothing is written, so that no file is replaced that has no copy.
  for (const run of [...barriers]) {
    try {
      await run();
      barriers.splice(barriers.indexOf(run), 1);
    } catch (error) {
      setSaveProblem('projects', problemOfFailedWrite('The project', error));
      for (const key of pending.keys()) failedKeys.add(key);
      statusChanged();
      return;
    }
  }
  for (const [key, entry] of [...pending]) {
    try {
      writingKey = key;
      statusChanged();
      await call('projects.save', { key, meta: entry.meta, project: entry.project });
      // Kept if it changed while it was written.
      if (pending.get(key) === entry) pending.delete(key);
      savedAt.set(key, Date.now());
      failedKeys.delete(key);
    } catch (error) {
      setSaveProblem('projects', problemOfFailedWrite('The project', error));
      failedKeys.add(key);
      // The others are not tried again before the next change: they would fail the same way.
      return;
    } finally {
      writingKey = null;
      statusChanged();
    }
  }
  setSaveProblem('projects', null);
}

/**
 * Has the next write wait until `run` has succeeded (a file that must be set aside first); it is
 * tried again by every write until it does, and no project is written meanwhile.
 */
export function holdProjectWrites(run: () => Promise<unknown>): void {
  barriers.push(run);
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
  statusChanged();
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
