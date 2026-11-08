/**
 * The studio's projects of the library (`projects.*`): listing, opening, saving and deleting
 * them. The files are the {@link ProjectStore}'s.
 */

import path from 'node:path';
import { isProjectId } from '@ord/core';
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

function checkedId(id: string): string {
  if (!isProjectId(id)) throw new OrdError('BAD_REQUEST', 'That is not a project id.');
  return id;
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

  /** The project `id`; `peek` leaves a file that cannot be read where it is. */
  get(id: string, peek = false): Promise<StoredProject> {
    return this.#store.get(checkedId(id), peek);
  }

  /** Saves `project` as the project `id` (a new one with `create`, see `projects.save`); the project list is told. */
  async save(id: string, meta: ProjectMeta, project: unknown, create: boolean): Promise<void> {
    await this.#store.save(checkedId(id), checkedMeta(meta), project, create);
    this.#options.onChange();
  }

  /** Renames the project `id` (see `projects.rename`); the project list is told. */
  async rename(id: string, name: string): Promise<ProjectSummary> {
    const renamed = await this.#store.rename(checkedId(id), name);
    this.#options.onChange();
    return renamed;
  }

  /** Copies the project `id` under `name` (see `projects.duplicate`); the project list is told. */
  async duplicate(id: string, name: string): Promise<ProjectSummary> {
    const copy = await this.#store.duplicate(checkedId(id), name);
    this.#options.onChange();
    return copy;
  }

  /** Sets the file of the project `id` aside (the name it was kept as; null: no file). */
  setAside(id: string): Promise<string | null> {
    return this.#store.setAside(checkedId(id));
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
  import(file: string, sha256: string): Promise<ProjectImportResult> {
    return this.#transfer.import(file, sha256);
  }
}
