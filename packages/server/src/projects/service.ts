/**
 * The studio's projects of the library (`projects.*`): listing, opening, saving and deleting
 * them. The files are the {@link ProjectStore}'s.
 */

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
import { dataPaths } from '../data-dir.ts';
import type { DataPaths } from '../data-dir.ts';
import type { NamedKeys } from '../fs/used-keys.ts';
import type { TrashItem } from '../fs/trash.ts';
import { checkedId, checkedMeta } from './checks.ts';
import { ProjectStore } from './store.ts';
import { ProjectTransfer } from './transfer.ts';
import { usesOf } from './uses.ts';
import type { ProjectTransferOptions } from './transfer.ts';

export interface ProjectServiceOptions extends Omit<ProjectTransferOptions, 'store'> {
  /** The library folder (it can move): projects go in `projects`. */
  libraryDir(): string;
  refuseWrites?(places: readonly (keyof DataPaths)[]): Promise<void>;
}

export class ProjectService {
  readonly #options: ProjectServiceOptions;
  readonly #store: ProjectStore;
  readonly #transfer: ProjectTransfer;

  constructor(options: ProjectServiceOptions) {
    this.#options = options;
    this.#store = new ProjectStore(
      () => dataPaths(options.libraryDir()).projects,
      (message, error) => options.warn(message, error),
      () => options.refuseWrites?.(['projects']) ?? Promise.resolve(),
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
  async save(
    id: string,
    meta: ProjectMeta,
    project: unknown,
    create: boolean,
    keepTime = false,
  ): Promise<void> {
    await this.#store.save(checkedId(id), checkedMeta(meta), project, create, keepTime);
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

  /**
   * The readable projects with the files each names, the most recently changed first (what
   * `assets.usage` tells of the projects). Throws when a project file cannot be read.
   */
  async fileUses(): Promise<{ id: string; name: string; title: string; hashes: Set<string> }[]> {
    const uses: { id: string; name: string; title: string; hashes: Set<string> }[] = [];
    for (const summary of await this.#store.list()) {
      if (summary.meta === null) continue;
      const { name, title } = summary.meta;
      uses.push({ id: summary.id, name, title, hashes: await this.#store.hashesOf(summary.id) });
    }
    return uses;
  }

  /**
   * Where in the project `id` each of the files `hashes` is used, in words (none when it cannot
   * be read); the project's file is read once for all of them.
   */
  async placesOf(id: string, hashes: readonly string[]): Promise<Map<string, string[]>> {
    const stored = await this.#store.get(checkedId(id), true);
    return new Map(
      hashes.map((hash) => [hash, stored.status === 'ok' ? usesOf(stored.project, hash) : []]),
    );
  }

  /**
   * The hashes in the project files that cannot be read as projects (a damaged header), one set
   * for each: they name files too, but not by a project's name (what `assets.usage` counts).
   */
  unreadableUses(): Promise<Set<string>[]> {
    return this.#store.unreadableHashes();
  }

  /** The files that each copy kept of a project file names (what `assets.usage` tells of the copies). */
  copyUses(): Promise<NamedKeys[]> {
    return this.#store.copies();
  }

  /** Writes the project file `id` as the `.ordproject` file `file` (see `projects.exportFile`). */
  exportFile(id: string, pack: ProjectPack, file: string): Promise<ProjectExportResult> {
    return this.#transfer.exportFile(id, pack, file);
  }

  /** Writes it into `folder` under a free name (see `projects.exportInto`). */
  exportInto(
    id: string,
    pack: ProjectPack,
    folder: string,
    name: string,
  ): Promise<ProjectExportResult> {
    return this.#transfer.exportInto(id, pack, folder, name);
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
