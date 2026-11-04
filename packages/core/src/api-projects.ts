/**
 * The studio's projects over IPC: the `projects.*` channels and events of `IpcContract` (see
 * `api.ts`).
 *
 * The main process keeps the projects in the library folder, one file each in `projects`. A
 * project is named by its key, which says what it was made for and is the same on every
 * computer: `replay:<hash of the replay file>` (the id every source gives the replay, without
 * the source) or `auto:<MD5 of the difficulty>`, with `~<n>` after it for a copy of the project
 * (made when a project was imported over one the library has). The page defines what a project
 * holds; the main process stores it as plain JSON (with the few facts it needs to list the
 * project) and reads which files of the asset folder it names, so that removing unused files
 * keeps them.
 */

import type { EmptyRequest } from './api.ts';

/** What every project file's `format` says. */
export const PROJECT_FORMAT = 'osu-replay-director/project';

/** The largest project accepted, as JSON text, bytes. */
export const MAX_PROJECT_BYTES = 32 * 1024 * 1024;

/** Longest title and subtitle a project keeps, characters. */
export const MAX_PROJECT_TEXT = 200;

const PROJECT_KEY = /^(?:replay|auto):[0-9a-f]{32}(?:~[0-9a-z]{1,8})?$/;

/** Whether `key` has the form of a project key. */
export function isProjectKey(key: unknown): key is string {
  return typeof key === 'string' && PROJECT_KEY.test(key);
}

/** What the project list shows of a project, kept with it by the page. */
export interface ProjectMeta {
  /** The play's title (`Artist - Title [Difficulty]`). */
  title: string;
  /** Whose play: `Replay by <player>`, or `Auto`. */
  subtitle: string;
  /** The beatmap's MD5 (lower-case hex), used to find the beatmap on another computer; null if unknown. */
  beatmapMd5: string | null;
}

/** One project of the library, as listed. */
export interface ProjectSummary {
  /** Names the file (for `projects.delete` and the export): the same for the same key. */
  id: string;
  /** The key; null for a file whose header cannot be read. */
  key: string | null;
  kind: 'replay' | 'auto' | null;
  title: string;
  subtitle: string;
  beatmapMd5: string | null;
  /** When it was last saved, ms since 1970-01-01 UTC. */
  modifiedAt: number;
  /** The file's size, bytes. */
  bytes: number;
  /** The file cannot be read as a project; it can only be deleted. */
  damaged: boolean;
}

/** A project as `projects.get` answers. */
export type StoredProject =
  | { status: 'missing' }
  /** The file could not be read; it was set aside, and the project starts afresh. */
  | { status: 'damaged' }
  | { status: 'ok'; project: unknown; meta: ProjectMeta; modifiedAt: number };

export interface ProjectChannels {
  /** The library's projects, the most recently saved first. */
  'projects.list': { request: EmptyRequest; response: ProjectSummary[] };
  /**
   * The project of `key`. A file that cannot be read is set aside (kept as `.damaged`) and
   * answered as damaged, so that it affects no other project.
   */
  'projects.get': { request: { key: string }; response: StoredProject };
  /**
   * Replaces the project of `key` (plain JSON of at most {@link MAX_PROJECT_BYTES}) with
   * `project`, written at once and whole. WRITE_FAILED (or NO_SPACE) when the file cannot be
   * written.
   */
  'projects.save': {
    request: { key: string; meta: ProjectMeta; project: unknown };
    response: null;
  };
  /** Moves the project file `id` (of `projects.list`) to the system's trash. */
  'projects.delete': { request: { id: string }; response: null };
}

/** The names of {@link ProjectChannels}; `IPC_CHANNELS` includes them. */
export const PROJECT_IPC_CHANNELS = [
  'projects.list',
  'projects.get',
  'projects.save',
  'projects.delete',
] as const satisfies readonly (keyof ProjectChannels)[];

/** The `projects.*` events; part of `IpcEvents`. */
export interface ProjectEvents {
  /** A project was deleted or imported: lists of them are stale. */
  'projects.changed': Record<string, never>;
}
