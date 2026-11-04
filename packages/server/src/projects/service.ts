/**
 * The studio's projects of the library (`projects.*`): listing, opening, saving and deleting
 * them. The files are the {@link ProjectStore}'s.
 */

import path from 'node:path';
import { isProjectKey } from '@ord/core';
import type { ProjectMeta, ProjectSummary, StoredProject } from '@ord/core';
import { OrdError } from '../errors.ts';
import type { TrashItem } from '../library/delete-items.ts';
import { ProjectStore, checkedMeta } from './store.ts';

export interface ProjectServiceOptions {
  /** The library folder (it can move): projects go in `projects`. */
  libraryDir(): string;
  /** A project was deleted or added: lists of them are stale. */
  onChange(): void;
  warn(message: string, error?: unknown): void;
}

function checkedKey(key: string): string {
  if (!isProjectKey(key)) throw new OrdError('BAD_REQUEST', 'That is not a project key.');
  return key;
}

export class ProjectService {
  readonly #options: ProjectServiceOptions;
  readonly #store: ProjectStore;

  constructor(options: ProjectServiceOptions) {
    this.#options = options;
    this.#store = new ProjectStore(
      () => path.join(options.libraryDir(), 'projects'),
      (message, error) => options.warn(message, error),
    );
  }

  list(): Promise<ProjectSummary[]> {
    return this.#store.list();
  }

  get(key: string): Promise<StoredProject> {
    return this.#store.get(checkedKey(key));
  }

  /** Saves `project` under `key`. */
  save(key: string, meta: ProjectMeta, project: unknown): Promise<void> {
    return this.#store.save(checkedKey(key), checkedMeta(meta), project);
  }

  /** Moves the project file `id` to the system's trash (`trash`). */
  async delete(id: string, trash: TrashItem): Promise<void> {
    await this.#store.delete(id, trash);
    this.#options.onChange();
  }

  /**
   * The hashes of the files the library's projects may use (every hash their files hold, those
   * this version cannot read included). Throws when a project file cannot be read.
   */
  assetHashes(): Promise<Set<string>> {
    return this.#store.hashes();
  }
}
