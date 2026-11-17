/**
 * The style packs the user has installed (`stylePacks.*`): reading `.ordstyle` files, installing
 * them, listing and removing them.
 *
 * Packs are kept in one folder of the user's data (not the library's: a pack belongs to the
 * user's program, like its settings), by content:
 *
 *     styles/index.json         { version, installed: { <id>: <sha256> } }
 *     styles/<sha256>.ordstyle  the file as it was installed (layout presets pack it as it is)
 *     styles/<sha256>/          the files unpacked, served to the page as `ord://style/<sha256>/…`
 *
 * Content addressing means installing a new version never changes what an older layout preset or
 * a queued export names: the older files stay where they are. Installing is two steps like
 * importing a layout preset: a preview reads and checks the whole file and writes nothing; the
 * install reads and checks it again and only then takes the files into place. A pack that
 * fails any check is not installed at all.
 */

import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { formatStylePackError, validateStylePack } from '@ord/core';
import type {
  InstalledStylePack,
  StylePackInstallPreview,
  StylePackManifest,
  StylePackRelation,
} from '@ord/core';
import { OrdError } from '../errors.ts';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { readStylePackArchive } from './archive.ts';

const INDEX_NAME = 'index.json';
const SHA256 = /^[0-9a-f]{64}$/;
const SCRATCH_PREFIX = '.tmp-';
/** How old a half-installed folder must be before it is removed (a crash left it). */
const STALE_MS = 60 * 60 * 1000;

export interface StylePackServiceOptions {
  /** The folder the packs are kept in (it is created when the first pack is installed). */
  folder(): string;
  /** A pack was installed or removed. */
  onChange(): void;
  warn(message: string, error?: unknown): void;
}

interface Index {
  version: 1;
  installed: Record<string, string>;
}

/** `a.b.c` as numbers; versions are checked to be of that form. */
function versionParts(version: string): number[] {
  return version.split('.').map(Number);
}

/** How `incoming` compares with `installed`: positive when it is newer. */
function compareVersions(incoming: string, installed: string): number {
  const a = versionParts(incoming);
  const b = versionParts(installed);
  for (let i = 0; i < 3; i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

export class StylePackService {
  readonly #options: StylePackServiceOptions;
  /** Installs and removals run one at a time. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(options: StylePackServiceOptions) {
    this.#options = options;
  }

  #serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(work, work);
    this.#queue = run.catch(() => {});
    return run;
  }

  /** The folder of a pack's unpacked files; null for a hash that is not one. */
  directory(sha256: string): string {
    if (!SHA256.test(sha256)) throw new OrdError('BAD_REQUEST', 'That is not a style pack hash.');
    return path.join(this.#options.folder(), sha256);
  }

  /** The `.ordstyle` file the pack `sha256` was installed from (layout presets pack it). */
  archiveFile(sha256: string): string {
    if (!SHA256.test(sha256)) throw new OrdError('BAD_REQUEST', 'That is not a style pack hash.');
    return path.join(this.#options.folder(), `${sha256}.ordstyle`);
  }

  async #readIndex(): Promise<Index> {
    try {
      const parsed = JSON.parse(
        await readFile(path.join(this.#options.folder(), INDEX_NAME), 'utf-8'),
      ) as Index;
      const valid =
        parsed.version === 1 &&
        typeof parsed.installed === 'object' &&
        parsed.installed !== null &&
        Object.values(parsed.installed).every(
          (hash) => typeof hash === 'string' && SHA256.test(hash),
        );
      if (valid) return parsed;
      this.#options.warn('The list of installed style packs is not readable; it starts empty.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.#options.warn(
          'The list of installed style packs is not readable; it starts empty.',
          error,
        );
      }
    }
    return { version: 1, installed: {} };
  }

  async #writeIndex(index: Index): Promise<void> {
    const folder = this.#options.folder();
    await mkdir(folder, { recursive: true });
    await writeFileAtomic(path.join(folder, INDEX_NAME), `${JSON.stringify(index, null, 2)}\n`);
  }

  /** The files of the pack folder `sha256`, as names the validator takes. */
  async #fileNames(sha256: string): Promise<string[]> {
    const root = this.directory(sha256);
    const names: string[] = [];
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (entry.isFile()) names.push(entry.name);
      else if (entry.isDirectory() && (entry.name === 'images' || entry.name === 'fonts')) {
        for (const inner of await readdir(path.join(root, entry.name)))
          names.push(`${entry.name}/${inner}`);
      }
    }
    return names;
  }

  /** The installed pack `sha256`, checked again as it is read; null when it is not usable. */
  async #load(sha256: string): Promise<InstalledStylePack | null> {
    try {
      const json = JSON.parse(
        await readFile(path.join(this.directory(sha256), 'style.json'), 'utf-8'),
      );
      const result = validateStylePack(json, await this.#fileNames(sha256));
      if (result.ok) return { sha256, manifest: result.pack.manifest, needs: result.pack.needs };
      this.#options.warn(
        `The style pack ${sha256.slice(0, 12)} is no longer sound (${formatStylePackError(result.errors[0]!)}); it is not used.`,
      );
    } catch (error) {
      this.#options.warn(
        `The style pack ${sha256.slice(0, 12)} could not be read; it is not used.`,
        error,
      );
    }
    return null;
  }

  /** The installed packs, by name. A pack whose files are damaged is left out with a warning. */
  async list(): Promise<InstalledStylePack[]> {
    const index = await this.#readIndex();
    const packs: InstalledStylePack[] = [];
    for (const [id, sha256] of Object.entries(index.installed)) {
      const pack = await this.#load(sha256);
      if (pack !== null && pack.manifest.id === id) packs.push(pack);
    }
    return packs.sort(
      (a, b) =>
        a.manifest.name.localeCompare(b.manifest.name, 'en', { sensitivity: 'base' }) ||
        (a.manifest.id < b.manifest.id ? -1 : 1),
    );
  }

  /** The pack `sha256` (an installed one, or an older one still kept); NOT_FOUND when it is gone. */
  async get(sha256: string): Promise<InstalledStylePack> {
    const pack = await this.#load(sha256);
    if (pack === null) throw new OrdError('NOT_FOUND', 'That style pack is not installed.');
    return pack;
  }

  /** What the `.ordstyle` file `file` holds and how it compares with the installed pack; writes nothing. */
  async preview(file: string): Promise<StylePackInstallPreview> {
    const fileName = path.basename(file);
    const read = await readStylePackArchive(file, null);
    if (!read.ok) {
      return {
        ok: false,
        fileName,
        errors: read.errors.map(formatStylePackError),
        omitted: read.omitted,
      };
    }
    const { manifest, needs } = read.pack;
    const installed = await this.#installedUnder(manifest.id);
    return {
      ok: true,
      fileName,
      bytes: read.bytes,
      sha256: read.sha256,
      manifest,
      needs,
      installed:
        installed === null
          ? null
          : { version: installed.manifest.version, sha256: installed.sha256 },
      relation: relationTo(manifest, read.sha256, installed),
    };
  }

  async #installedUnder(id: string): Promise<InstalledStylePack | null> {
    const sha256 = (await this.#readIndex()).installed[id];
    return sha256 === undefined ? null : this.#load(sha256);
  }

  /**
   * Reads and checks `file` again and installs it. BAD_REQUEST, installing nothing, when it is
   * no longer the file whose hash is `sha256`, is not a usable pack, or another version is
   * installed and `replace` is false.
   */
  install(file: string, sha256: string, replace: boolean): Promise<InstalledStylePack> {
    return this.#serial(async () => {
      const folder = this.#options.folder();
      await mkdir(folder, { recursive: true });
      const stage = path.join(folder, `${SCRATCH_PREFIX}${randomBytes(6).toString('hex')}`);
      await mkdir(stage);
      try {
        const read = await readStylePackArchive(file, stage);
        if (!read.ok) {
          throw new OrdError(
            'BAD_REQUEST',
            `This is not a usable style pack: ${formatStylePackError(read.errors[0]!)}.`,
          );
        }
        if (read.sha256 !== sha256) {
          throw new OrdError(
            'BAD_REQUEST',
            'That style pack file changed after it was previewed; install it again.',
          );
        }
        const { manifest, needs } = read.pack;
        const index = await this.#readIndex();
        const currentHash = index.installed[manifest.id];
        if (currentHash !== undefined && currentHash !== sha256 && !replace) {
          throw new OrdError(
            'BAD_REQUEST',
            'Another version of this style pack is installed; choose whether to replace it.',
          );
        }
        await this.#place(stage, file, sha256);
        index.installed[manifest.id] = sha256;
        await this.#writeIndex(index);
        this.#options.onChange();
        return { sha256, manifest, needs };
      } finally {
        await rm(stage, { recursive: true, force: true });
      }
    });
  }

  /** Moves the staged files and the file itself into place unless the pack is already kept. */
  async #place(stage: string, file: string, sha256: string): Promise<void> {
    const target = this.directory(sha256);
    const kept = await stat(target).then(
      (info) => info.isDirectory(),
      () => false,
    );
    if (!kept) await rename(stage, target);
    const archive = this.archiveFile(sha256);
    const archived = await stat(archive).then(
      () => true,
      () => false,
    );
    if (!archived) {
      const temporary = `${archive}.${SCRATCH_PREFIX}${randomBytes(6).toString('hex')}`;
      await copyFile(file, temporary);
      await rename(temporary, archive);
    }
  }

  /** Uninstalls the pack `id`; its files stay for the layout presets and jobs that name them. NOT_FOUND when it is not installed. */
  remove(id: string): Promise<void> {
    return this.#serial(async () => {
      const index = await this.#readIndex();
      if (index.installed[id] === undefined) {
        throw new OrdError('NOT_FOUND', 'That style pack is not installed.');
      }
      delete index.installed[id];
      await this.#writeIndex(index);
      this.#options.onChange();
    });
  }

  /** Removes folders a crash left half installed. */
  async removeStaleTemporaries(): Promise<void> {
    let names: string[];
    try {
      names = await readdir(this.#options.folder());
    } catch {
      return;
    }
    for (const name of names) {
      if (!name.startsWith(SCRATCH_PREFIX) && !name.includes(`.${SCRATCH_PREFIX}`)) continue;
      const file = path.join(this.#options.folder(), name);
      const age =
        Date.now() -
        (await stat(file).then(
          (info) => info.mtimeMs,
          () => Date.now(),
        ));
      if (age > STALE_MS) await rm(file, { recursive: true, force: true });
    }
  }
}

function relationTo(
  manifest: StylePackManifest,
  sha256: string,
  installed: InstalledStylePack | null,
): StylePackRelation {
  if (installed === null) return 'new';
  if (installed.sha256 === sha256) return 'same';
  const order = compareVersions(manifest.version, installed.manifest.version);
  return order > 0 ? 'newer' : order < 0 ? 'older' : 'other';
}
