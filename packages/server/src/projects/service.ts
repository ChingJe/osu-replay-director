/**
 * The studio's projects of the library (`projects.*`): listing, opening, saving and deleting
 * them. The files are the {@link ProjectStore}'s.
 */

import path from 'node:path';
import { isProjectKey } from '@ord/core';
import type {
  ProjectExportPlan,
  ProjectExportResult,
  ProjectPack,
  ProjectImportPreview,
  ProjectImportResult,
  ProjectMeta,
  ProjectSummary,
  StoredProject,
} from '@ord/core';
import { OrdError } from '../errors.ts';
import type { TrashItem } from '../library/delete-items.ts';
import { ProjectStore, checkedMeta } from './store.ts';
import { ProjectTransfer } from './transfer.ts';
import type { ProjectTransferOptions } from './transfer.ts';

export interface ProjectServiceOptions extends Omit<ProjectTransferOptions, 'store'> {
  /** The library folder (it can move): projects go in `projects`. */
  libraryDir(): string;
}

function checkedKey(key: string): string {
  if (!isProjectKey(key)) throw new OrdError('BAD_REQUEST', 'That is not a project key.');
  return key;
}

export class ProjectService {
  readonly #options: ProjectServiceOptions;
  readonly #store: ProjectStore;
  readonly #transfer: ProjectTransfer;

  constructor(options: ProjectServiceOptions) {
    this.#options = options;
    this.#store = new ProjectStore(
      () => path.join(options.libraryDir(), 'projects'),
      (message, error) => options.warn(message, error),
    );
    this.#transfer = new ProjectTransfer({ ...options, store: this.#store });
  }

  list(): Promise<ProjectSummary[]> {
    return this.#store.list();
  }

  /** The project of `key`; `peek` leaves a file that cannot be read where it is. */
  get(key: string, peek = false): Promise<StoredProject> {
    return this.#store.get(checkedKey(key), peek);
  }

  /** Saves `project` under `key`; the project list is told. */
  async save(key: string, meta: ProjectMeta, project: unknown): Promise<void> {
    await this.#store.save(checkedKey(key), checkedMeta(meta), project);
    this.#options.onChange();
  }

  /** Sets the file of the project `key` aside (the name it was kept as; null: no file). */
  setAside(key: string): Promise<string | null> {
    return this.#store.setAside(checkedKey(key));
  }

  /** Resolves once the writes asked for so far have ended. */
  idle(): Promise<void> {
    return this.#store.idle();
  }

  /** Removes the temporary files a crash left in the projects folder (a day old or more). */
  removeStaleTemporaries(): Promise<void> {
    return this.#store.removeStaleTemporaries(Date.now(), 24 * 60 * 60 * 1000);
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

  /** Writes the project file `id` as the `.ordproject` file `file` (see `projects.exportFile`). */
  exportFile(id: string, pack: ProjectPack, file: string): Promise<ProjectExportResult> {
    return this.#transfer.exportFile(id, pack, file);
  }

  /** What the project `id` can take along in a `.ordproject` file. */
  exportPlan(id: string): Promise<ProjectExportPlan> {
    return this.#transfer.exportPlan(id);
  }

  /** What the `.ordproject` file `file` holds; writes nothing. */
  previewImport(file: string): Promise<ProjectImportPreview> {
    return this.#transfer.previewImport(file);
  }

  /** Imports the `.ordproject` file `file` (see `projects.import`). */
  import(
    file: string,
    sha256: string,
    onExisting: 'replace' | 'copy',
  ): Promise<ProjectImportResult> {
    return this.#transfer.import(file, sha256, onExisting);
  }
}
