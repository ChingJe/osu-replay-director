/**
 * The projects as files of the library folder, through the main process, each by its id: a
 * project is read when its play is opened and written a moment after it changes. The first write
 * of a project creates its file (the main process refuses an id or a name that is taken); later
 * writes replace it. Changes are collected: a project edited all the time is written at most once
 * per {@link WRITE_INTERVAL_MS}, and all that is waiting is written at once when the user leaves
 * the player (`flushProjects`) or the page is closed. A write that fails is told for as long as
 * it lasts, the project stays in memory (and is what opening it again gives), and the next change
 * writes it again; the other projects are written all the same.
 *
 * What happens to a file besides the writes is told to the project that owns it
 * ({@link onProjectFile}): the name the file was made with when it is not the one asked for, and
 * the file being gone, or written elsewhere, when a later write finds it so.
 */

import {
  freeVersionName,
  projectWithAddedOptions,
  upgradeStoredProject,
  versionNames,
} from '@ord/core';
import type { ProjectMeta, StoredProject } from '@ord/core';
import { trace } from '../audio/capture/audio-capture.ts';
import { IpcCallError, call } from '../ipc.ts';
import { loadPrefs } from '../prefs/prefs-store.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { problemOfFailedWrite, setSaveProblem, savesHeld } from '../save-problems.ts';

/** How long a change may wait before it is written. */
const WRITE_INTERVAL_MS = 1000;

interface Pending {
  readonly meta: ProjectMeta;
  readonly project: unknown;
  /** The write makes the project's file (it has none yet) instead of replacing it. */
  readonly create: boolean;
  /** Null: no file is set aside before this write (see `saveProject`). */
  readonly setAside: object | null;
  /**
   * Every change waiting, the ones being sent included, is no edit of the user's (see
   * `projects.save`).
   */
  readonly keepTime: boolean;
  /**
   * `keepTime` of the changes that came after the write of an earlier entry of the project was
   * sent (that write does not carry them): once it has succeeded, this is the `keepTime` of what
   * is left. Null when no change has come since a write was sent.
   */
  readonly keepTimeSinceSend: boolean | null;
  /** A write that fails is given up and not told (see `saveProject`). */
  readonly quiet: boolean;
}

// More than one entry only when the project was made again in place of one that could not be used:
// what waited then is written first, so that the file set aside holds it.
const pending = new Map<string, readonly Pending[]>();
/** The entry of each project whose write was sent and not yet answered. */
const sent = new Map<string, Pending>();
let timer: ReturnType<typeof setTimeout> | undefined;
/** The writes of the round under way, one id for each: what is kept for a new version meanwhile joins it. */
let writingTurns: string[] | null = null;
/** The writes in order, so that a flush waits for those under way. */
let writing: Promise<void> = Promise.resolve();
/** The page that listens for `pagehide` (there is one in the app; tests make several). */
let listeningOn: unknown = null;

/** What is known of the writes of one project's file (see {@link writeStatusOf}). */
export interface WriteStatus {
  /** A change is waiting to be written (or being written). */
  readonly unwritten: boolean;
  /**
   * An edit of the user's is among the changes waiting (not only a measure of the loudness: see
   * `saveProject`'s `keepTime`).
   */
  readonly edited: boolean;
  /** When the last write of this page's session succeeded; null when none has. */
  readonly savedAt: number | null;
  /** The last write failed and none has succeeded since. */
  readonly failed: boolean;
}

/** What happened to a project's file that the project must know. */
export type ProjectFileEvent =
  /** `meta`'s name may not be the file's: a new file's was taken, or a replaced file kept its own. */
  | {
      readonly kind: 'written';
      readonly id: string;
      readonly meta: ProjectMeta;
      readonly created: boolean;
      readonly setAside: object | null;
    }
  /**
   * A write found the file deleted (the version was deleted elsewhere); the change is not kept.
   * `edited`: an edit of the user's was in it, which no file holds now. `lost`: what waited.
   */
  | {
      readonly kind: 'gone';
      readonly id: string;
      readonly edited: boolean;
      readonly lost: LostWrites;
    }
  /** A write found the file written elsewhere since; it keeps that, and the change is not kept. */
  | {
      readonly kind: 'changed';
      readonly id: string;
      readonly edited: boolean;
      readonly lost: LostWrites;
    };

/** The writes that waited for a file found deleted or written elsewhere. */
export type LostWrites = readonly Pending[];

const fileListeners = new Set<(event: ProjectFileEvent) => void>();

/** Calls `listener` for what happens to the files of the projects; returns what stops it. */
export function onProjectFile(listener: (event: ProjectFileEvent) => void): () => void {
  fileListeners.add(listener);
  return () => fileListeners.delete(listener);
}

function fileEvent(event: ProjectFileEvent): void {
  for (const listener of fileListeners) listener(event);
}

const savedAt = new Map<string, number>();
const failedIds = new Set<string>();
/** The id of the project being written now. */
let writingId: string | null = null;
const statusListeners = new Set<() => void>();

function statusChanged(): void {
  for (const listener of statusListeners) listener();
}

/** What is known of the writes of the project `id` (null: a draft, which has none). */
export function writeStatusOf(id: string | null): WriteStatus {
  if (id === null) return { unwritten: false, edited: false, savedAt: null, failed: false };
  return {
    unwritten: pending.has(id) || writingId === id,
    edited: pending.get(id)?.some((entry) => !entry.keepTime) === true,
    savedAt: savedAt.get(id) ?? null,
    failed: failedIds.has(id),
  };
}

/** Whether a write waiting for the project `id` sets its file aside for `setAside` (see `saveProject`). */
export function waitsToSetAside(id: string, setAside: object): boolean {
  return pending.get(id)?.some((entry) => entry.setAside === setAside) === true;
}

/** Whether the project `id` is being written now (a write sent and not yet answered). */
export function isBeingWritten(id: string): boolean {
  return writingId === id;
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

/**
 * Sends one write. When the file to make is refused because another version of the play has the
 * name by now (made in another window, after the name was chosen), the next free name is chosen
 * from the list as it is now and the write is sent once more. Resolves to the meta the file was
 * written with.
 */
async function send(id: string, entry: Pending): Promise<ProjectMeta> {
  const meta = await metaOfSetAside(id, entry);
  const request = {
    id,
    meta,
    project: entry.project,
    create: entry.create,
    keepTime: entry.keepTime,
  };
  // Before every try: a file already set aside by an earlier one is not there, and that is no error.
  if (entry.setAside !== null) await call('projects.setAside', { id });
  try {
    await call('projects.save', request);
    return meta;
  } catch (error) {
    if (!(error instanceof IpcCallError) || error.code !== 'CONFLICT' || !entry.create) throw error;
    const taken = versionNames(await call('projects.list', {}), entry.meta.plays[0]!);
    const name = freeVersionName(meta.name, taken);
    // The same name is free: the id is what was taken, and another try would be refused too.
    if (name === meta.name) throw error;
    const free = { ...meta, name };
    await call('projects.save', { ...request, meta: free });
    return free;
  }
}

/** The names the files set aside by writes still waiting had (they are no longer listed). */
const asideNames = new Map<string, string>();
/** The names given here to versions whose file could not be renamed, for the writes that set it aside. */
const givenNames = new Map<string, string>();

/**
 * `entry`'s meta with the name of the file it sets aside, which may have been renamed here or
 * elsewhere since the write was asked for (`entry` makes a new file that takes the name it is given).
 */
async function metaOfSetAside(id: string, entry: Pending): Promise<ProjectMeta> {
  if (entry.setAside === null) return entry.meta;
  const listed = (await call('projects.list', {})).find((summary) => summary.id === id);
  if (listed?.meta != null) asideNames.set(id, listed.meta.name);
  const name = givenNames.get(id) ?? asideNames.get(id);
  return name === undefined ? entry.meta : { ...entry.meta, name };
}

/**
 * The version `id` is renamed here: the file a waiting write set aside takes `name` too, and so
 * does the file that write makes when the rename is refused (`renamed` false).
 */
export function renameSetAside(id: string, name: string, renamed = true): void {
  if (asideNames.has(id)) asideNames.set(id, name);
  if (renamed) givenNames.delete(id);
  else givenNames.set(id, name);
}

async function writePending(): Promise<void> {
  if (savesHeld()) return;
  const failedNow = new Set<string>();
  const turns = [...pending].flatMap(([id, waiting]) => waiting.map(() => id));
  writingTurns = turns;
  for (let turn = 0; turn < turns.length; turn++) {
    const id = turns[turn]!;
    // What is first now, which may be newer than what was when this write began. What comes after
    // one that failed waits for it.
    const entry = pending.get(id)?.[0];
    if (entry === undefined || failedNow.has(id)) continue;
    try {
      writingId = id;
      sent.set(id, entry);
      statusChanged();
      trace('page', 'project write start');
      const meta = await send(id, entry);
      // Kept if it changed while it was written; the file is there now, so it replaces it, and
      // what is left is only what came after the write was sent.
      const [newer, ...rest] = pending.get(id)!;
      if (newer !== entry) {
        rest.unshift({
          ...newer!,
          create: false,
          setAside: null,
          keepTime: newer!.keepTimeSinceSend ?? newer!.keepTime,
          keepTimeSinceSend: null,
        });
      }
      if (rest.length > 0) pending.set(id, rest);
      else pending.delete(id);
      savedAt.set(id, Date.now());
      failedIds.delete(id);
      if (entry.setAside !== null) {
        asideNames.delete(id);
        givenNames.delete(id);
      }
      fileEvent({ kind: 'written', id, meta, created: entry.create, setAside: entry.setAside });
    } catch (error) {
      if (entry.quiet) {
        // What came while it was sent is not part of it, and has its own turn.
        const left = pending.get(id)!.filter((waiting) => waiting !== entry);
        if (left.length > 0) pending.set(id, left);
        else pending.delete(id);
        continue;
      }
      const code = error instanceof IpcCallError ? error.code : null;
      // A new file too may be found written elsewhere: one to set aside, or one that a try told as
      // failed had made.
      if (code === 'CHANGED_ELSEWHERE' || (code === 'NOT_FOUND' && !entry.create)) {
        // The version was deleted or written elsewhere: nothing is written, and it is not a failed
        // write. Its project keeps the changes in memory for a version of its own. Only edits are
        // kept for a new version: a measure of the loudness waiting alone is dropped, so a version
        // the user deleted does not come back. The changes that came while the write was sent
        // were waiting too.
        const { edited } = writeStatusOf(id);
        const lost = pending.get(id) ?? [];
        pending.delete(id);
        failedIds.delete(id);
        if (code === 'CHANGED_ELSEWHERE') {
          fileEvent({ kind: 'changed', id, edited, lost });
          continue;
        }
        savedAt.delete(id);
        fileEvent({ kind: 'gone', id, edited, lost });
        continue;
      }
      setSaveProblem('projects', problemOfFailedWrite('The project', error));
      failedIds.add(id);
      failedNow.add(id);
    } finally {
      writingId = null;
      sent.delete(id);
      trace('page', 'project write end');
      statusChanged();
    }
  }
  writingTurns = null;
  if (failedNow.size === 0) setSaveProblem('projects', null);
}

/**
 * Writes as the new version `id` what `lost` held before the time line was made again (the writes
 * not setting a file aside for `mine`, the time line now). `rest`: an edit is among the others.
 */
export function keepAsNewVersion(
  lost: LostWrites,
  mine: object,
  id: string,
  name: string,
): { kept: boolean; rest: boolean } {
  const edit = (entry: Pending): boolean => !entry.keepTime;
  const kept = lost.filter((entry) => entry.setAside !== mine);
  const rest = lost.some((entry) => entry.setAside === mine && edit(entry));
  if (!kept.some(edit)) return { kept: false, rest };
  const createdAt = Date.now();
  pending.set(
    id,
    kept.map((entry, index) => ({
      ...entry,
      meta: { ...entry.meta, name, createdAt },
      create: index === 0 || entry.setAside !== null,
      setAside: index === 0 ? null : entry.setAside,
      keepTimeSinceSend: null,
    })),
  );
  writingTurns?.push(...kept.map(() => id));
  timer ??= setTimeout(() => void autosave(), WRITE_INTERVAL_MS);
  statusChanged();
  return { kept: true, rest };
}

/**
 * Makes the file of the project `id` at once and resolves when it is written (Save as…): a
 * refusal (the name or the id is taken, the folder cannot be written) rejects, and is for the
 * caller to tell: no name is chosen again, and no problem of the page is set.
 */
export async function createProjectNow(
  id: string,
  meta: ProjectMeta,
  project: unknown,
): Promise<void> {
  // A copy, as it is now: the project is edited on.
  const copy = JSON.parse(JSON.stringify(project)) as unknown;
  await call('projects.save', { id, meta, project: copy, create: true });
  savedAt.set(id, Date.now());
  statusChanged();
}

/** The projects made by {@link createNewProject} that no player has opened yet. */
const unopened = new Set<string>();

/**
 * {@link createProjectNow} of a project made without a player, which gives it what the settings
 * give new projects when it opens it first (`openedFirst`).
 */
export async function createNewProject(
  id: string,
  meta: ProjectMeta,
  project: unknown,
): Promise<void> {
  await createProjectNow(id, meta, project);
  unopened.add(id);
}

/** Whether the project `id` was made by {@link createNewProject} and is opened for the first time. */
export const openedFirst = (id: string | null): boolean => id !== null && unopened.delete(id);

/** The projects waiting to be written (a failed write's included), as plain data. */
export function pendingProjects(): unknown[] {
  return [...pending.values()].flat().map((entry) => entry.project);
}

const beforeFlush = new Set<() => void>();
/** How many writes were asked for (by `saveProject`) so far. */
let queued = 0;

/**
 * Calls `hook` at the start of every flush, so that a project can have written what it holds in
 * memory only (its file was deleted elsewhere) as part of what the page writes when it is left.
 * Returns what stops it.
 */
export function onBeforeFlush(hook: () => void): () => void {
  beforeFlush.add(hook);
  return () => beforeFlush.delete(hook);
}

/**
 * Writes what is waiting, and what projects hold in memory only (see {@link onBeforeFlush}):
 * what the page does when it is left, or before a file operation. Resolves when it has been
 * tried (never rejects).
 */
export function flushProjects(): Promise<void> {
  for (const hook of beforeFlush) hook();
  clearTimeout(timer);
  timer = undefined;
  writing = writing.then(writeAndKeep);
  return writing;
}

const operations = new Set<Promise<void>>();

/**
 * A file operation of a project begins, which holds back the writes of the project's changes
 * until the function returned is called ({@link settleProjects} waits for it).
 */
export function beginFileOperation(): () => void {
  let end!: () => void;
  const running = new Promise<void>((resolve) => (end = resolve));
  operations.add(running);
  return () => {
    operations.delete(running);
    end();
  };
}

/** {@link flushProjects}, until no file operation is under way and nothing waits but what cannot be written. */
export async function settleProjects(): Promise<void> {
  for (;;) {
    await flushProjects();
    if (operations.size > 0) await Promise.all(operations);
    else if (savesHeld() || [...pending.keys()].every((id) => failedIds.has(id))) return;
  }
}

/** The write that follows a change a moment after it: what waits, and what is kept in memory only when {@link writeKeptSoon} asked for it. */
function autosave(): Promise<void> {
  timer = undefined;
  writing = writing.then(async () => {
    await writePending();
    if (keepSoon) await writeKept();
  });
  return writing;
}

let keepSoon = false;

/**
 * While a write is under way: what projects hold in memory only is written right after it, though
 * the page is not left.
 */
export function writeKeptSoon(): void {
  keepSoon = true;
}

/** {@link writeKeptSoon}, also when no write is under way or coming. */
export function writeKeptShortly(): void {
  keepSoon = true;
  timer ??= setTimeout(() => void autosave(), WRITE_INTERVAL_MS);
}

/** How many more times a flush writes after the hooks have asked for something to be written. */
const KEEP_ROUNDS = 2;

/**
 * Writes what is waiting, and then once more when that made a project ask for a write of what it
 * holds (a write found its version deleted, so what was meant for it is kept for a new one): a
 * flush that ends the page's life has no later one to write it.
 */
async function writeAndKeep(): Promise<void> {
  await writePending();
  await writeKept();
}

async function writeKept(): Promise<void> {
  keepSoon = false;
  for (let round = 0; round < KEEP_ROUNDS; round++) {
    const before = queued;
    for (const hook of beforeFlush) hook();
    if (queued === before) return;
    await writePending();
  }
}

/**
 * The `keepTimeSinceSend` of the entry that replaces `waiting` for a change with `keepTime`;
 * `inFlight` is the entry of the project whose write is on its way (it does not carry the change).
 */
function keepTimeSinceSend(
  waiting: Pending | undefined,
  inFlight: Pending | undefined,
  keepTime: boolean,
): boolean | null {
  if (waiting === undefined) return null;
  if (waiting === inFlight) return keepTime;
  return waiting.keepTimeSinceSend === null ? null : waiting.keepTimeSinceSend && keepTime;
}

/**
 * Keeps `project` (plain data) as the project `id`, described by `meta`: written within
 * {@link WRITE_INTERVAL_MS}. With `create` the write makes the project's file (the first write of a
 * project); a change that comes before that write has been made is still part of it. `keepTime`:
 * the change is no edit of the user's, so the file keeps the time it was saved last, unless an
 * edit is waiting with it. `setAside` (with `create`): the project takes the place of one that
 * could not be used, whose file (if it has one by then) is set aside before the new one is made;
 * nothing is written until it has been. It is an object of the caller's that stands for that one
 * replacing: the changes that follow are given the same one until it has been written, and the
 * file is set aside once for it. What was waiting when a new one is given is written first, and
 * is then what the file set aside holds. `quiet`: nothing is lost when the change is not written (it
 * is found again when the project is opened next), so a write of it alone that fails is not told.
 */
export function saveProject(
  id: string,
  meta: ProjectMeta,
  project: unknown,
  create: boolean,
  keepTime = false,
  setAside: object | null = null,
  quiet = false,
): void {
  if (!hasBridge()) return;
  queued++;
  const before = pending.get(id) ?? [];
  const last = before.at(-1);
  const waiting = setAside === null || last?.setAside === setAside ? last : undefined;
  const entry: Pending = {
    meta,
    // A copy, as it is now: the project is edited on.
    project: JSON.parse(JSON.stringify(project)) as unknown,
    create: create || waiting?.create === true,
    setAside: setAside ?? waiting?.setAside ?? null,
    keepTime: keepTime && (waiting?.keepTime ?? true),
    keepTimeSinceSend: keepTimeSinceSend(waiting, sent.get(id), keepTime),
    quiet: quiet && (waiting?.quiet ?? true),
  };
  pending.set(id, [...(waiting === undefined ? before : before.slice(0, -1)), entry]);
  if (listeningOn !== window) {
    listeningOn = window;
    window.addEventListener('pagehide', () => void flushProjects());
  }
  timer ??= setTimeout(() => void autosave(), WRITE_INTERVAL_MS);
  statusChanged();
}

/**
 * The project `id` (`peek`: a damaged file is left where it is, for the window that changes
 * nothing): what is waiting to be written when there is such a change (a failed write
 * included), else what the main process has, upgraded to the current format when an earlier
 * version wrote it.
 */
export async function loadStoredProject(
  id: string,
  options: { peek?: boolean } = {},
): Promise<StoredProject> {
  const waiting = pending.get(id)?.at(-1);
  if (waiting !== undefined) {
    return {
      status: 'ok',
      project: waiting.project,
      meta: waiting.meta,
      modifiedAt: Date.now(),
      version: 2,
    };
  }
  // A write under way may be this project's.
  await writing;
  const savedBefore = savedAt.get(id);
  const stored = await call('projects.get', options.peek === true ? { id, peek: true } : { id });
  if (stored.status !== 'ok') return stored;
  // A project of the current format keeps every look whole, so a look that lacks an option its
  // style gained since was stored before it: it is read as it was drawn then. The file is not
  // written because of it.
  if (stored.version !== 1) {
    const project = projectWithAddedOptions(stored.project, currentStyles());
    return project === stored.project ? stored : { ...stored, project };
  }
  // Written since the read began, by a screen that opened it sooner: the upgrade would go over that.
  if (pending.has(id) || savedAt.get(id) !== savedBefore) return loadStoredProject(id, options);
  // A project an earlier version wrote is upgraded as it is read; the upgraded one is written
  // back at once (the main process keeps the file it replaces beside it), so that it is upgraded
  // only once, by the settings of that moment. The window that changes nothing only reads.
  let project: unknown;
  try {
    const prefs = loadPrefs();
    project = upgradeStoredProject(stored.project, 1, {
      styles: currentStyles(),
      accent: prefs.export.accent,
      auto: stored.meta.plays[0]?.kind === 'auto' ? prefs.auto : null,
    });
  } catch (error) {
    // Opened as it was, the file untouched: the upgrade is tried again at the next open.
    console.error('The project could not be upgraded:', error);
    return stored;
  }
  if (options.peek !== true) saveProject(id, stored.meta, project, false, true);
  return { ...stored, project, version: 2 };
}
