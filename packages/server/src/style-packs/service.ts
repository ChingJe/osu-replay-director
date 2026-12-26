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
 *
 * The files themselves (placing a pack under its hash, reading it back) are the part of the
 * store (`store.ts`); this service keeps the index, installs, removes and compares versions.
 */

import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { formatStylePackError, isLaterVersion, madeByNewer } from '@ord/core';
import type {
  InstalledStylePack,
  StylePackInstallPreview,
  StylePackManifest,
  StylePackRelation,
} from '@ord/core';
import { OrdError } from '../errors.ts';
import { renameWithRetry, writeFileAtomic } from '../fs/atomic-write.ts';
import { filesystemFailure } from '../fs/failures.ts';
import type { FileAccess } from '../fs/failures.ts';
import { readStylePackArchive } from './archive.ts';
import { packJsonValue } from './pack-files.ts';
import { PACK_HASH, PackStore, SCRATCH_PREFIX } from './store.ts';

const INDEX_NAME = 'index.json';
const BAD_NAME = `${INDEX_NAME}.bad`;
/**
 * There only while the list is made again, so that a crash before the new list is written is told
 * on next open.
 */
const REPAIR_NAME = `${INDEX_NAME}.repairing`;
/** The file a pack was installed from, by its hash. */
const ARCHIVE_NAME = /^([0-9a-f]{64})\.ordstyle$/;
/** A list in the place of which there is a folder, or a path through a file: not a list. */
const NOT_A_LIST: ReadonlySet<string> = new Set(['EISDIR', 'ENOTDIR']);
const NOT_MADE_AGAIN = 'the list of installed style packs was not made again';
const NOT_READ = 'the installed style packs were not read';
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
  /** A newer version made the file: it is read as the folder has it and never written over. */
  newer?: true;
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
  /** Where the packs' files are kept. */
  readonly #store: PackStore;
  /** Installs and removals run one at a time. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(options: StylePackServiceOptions) {
    this.#options = options;
    this.#store = new PackStore({ folder: options.folder, warn: options.warn });
  }

  #serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(work, work);
    this.#queue = run.catch(() => {});
    return run;
  }

  /** The folder of a pack's unpacked files; BAD_REQUEST for a hash that is not one. */
  directory(sha256: string): string {
    return this.#store.directory(sha256);
  }

  /** The `.ordstyle` file the pack `sha256` was installed from (layout presets pack it). */
  archiveFile(sha256: string): string {
    return this.#store.archiveFile(sha256);
  }

  /**
   * The list of installed packs, as read outside the queue: a list that has to be made again is
   * made in the queue, after the installs and removals under way.
   */
  async #indexForReading(): Promise<Index> {
    const read = await this.#loadIndex();
    return read === 'broken' ? this.#serial(() => this.#readIndex(false)) : read;
  }

  /** The list as the queue reads it: a list that was found broken outside is looked at again first. */
  async #readIndex(change = true): Promise<Index> {
    const read = await this.#loadIndex();
    return read === 'broken' ? this.#rebuildIndex(change) : read;
  }

  /**
   * The list of installed packs; `broken` when it was read and is not a list, or is not a file.
   * Throws when it could not be read.
   */
  async #loadIndex(): Promise<Index | 'broken'> {
    const file = path.join(this.#options.folder(), INDEX_NAME);
    let bytes: Buffer;
    try {
      bytes = await readFile(file);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') {
        return (await this.#repairing()) ? 'broken' : { version: 1, installed: {} };
      }
      if (code !== undefined && NOT_A_LIST.has(code)) return 'broken';
      throw filesystemFailure(error, NOT_READ, 'read') ?? error;
    }
    let parsed: Index | null;
    try {
      parsed = packJsonValue(bytes) as Index | null;
    } catch {
      return 'broken';
    }
    // A newer version's folder is only read: nothing is unpacked into it.
    if (isLaterVersion(parsed?.version, 1)) {
      const { index, unreadable } = await this.#indexOfFolder(true);
      if (unreadable !== null) {
        this.#options.warn(
          'A style pack kept by a newer version of the app could not be read; the others are used.',
          unreadable,
        );
      }
      return { ...index, newer: true };
    }
    if (
      parsed?.version === 1 &&
      typeof parsed.installed === 'object' &&
      parsed.installed !== null &&
      Object.values(parsed.installed).every(
        (hash) => typeof hash === 'string' && PACK_HASH.test(hash),
      )
    ) {
      return parsed;
    }
    return 'broken';
  }

  /** Whether a crash stopped the list being made again; throws when that could not be told. */
  async #repairing(): Promise<boolean> {
    try {
      await stat(path.join(this.#options.folder(), REPAIR_NAME));
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw filesystemFailure(error, NOT_READ, 'read') ?? error;
    }
  }

  /**
   * The list of installed packs is not a list: a new one is made from the packs the folder holds,
   * and the old one is kept beside as `index.json.bad`. When a pack or a file stops that, a list to
   * `change` throws, and one only read is the packs that could be read, with a warning.
   */
  async #rebuildIndex(change: boolean): Promise<Index> {
    const { index, unreadable } = await this.#indexOfFolder();
    try {
      if (unreadable !== null) throw unreadable;
      await this.#replaceIndex(index);
    } catch (error) {
      if (change) throw error;
      this.#options.warn(
        'The list of installed style packs is not readable and could not be made again; the style packs that could be read are used.',
        error,
      );
      return index;
    }
    this.#options.warn(
      'The list of installed style packs is not readable; it is kept as index.json.bad and made again from the packs kept.',
    );
    return index;
  }

  /** Keeps the broken list beside and writes `index` in its place. */
  async #replaceIndex(index: Index): Promise<void> {
    const file = path.join(this.#options.folder(), INDEX_NAME);
    const aside = path.join(this.#options.folder(), BAD_NAME);
    const repairing = path.join(this.#options.folder(), REPAIR_NAME);
    let folder = false;
    try {
      await writeFile(repairing, '');
      // A folder in the list's place has to make room for the new list; a file stays until the
      // new list replaces it, so that a crash leaves a list to make again.
      const there = await stat(file).catch((error: unknown) => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
      });
      if (there !== null) {
        await rm(aside, { recursive: true, force: true });
        folder = there.isDirectory();
        await (folder ? renameWithRetry(file, aside) : copyFile(file, aside));
      }
      await this.#writeIndex(index);
    } catch (error) {
      // The mark stays: a mark that an earlier crash left may be all that says a list is lost.
      if (folder) await renameWithRetry(aside, file).catch(() => {});
      throw filesystemFailure(error, NOT_MADE_AGAIN, 'both') ?? error;
    }
  }

  /**
   * The list made from the packs the folder holds, the newest version of each id, and why a pack
   * left out could not be read now (null when none was). Throws when the folder could not be read.
   */
  async #indexOfFolder(readOnly = false): Promise<{ index: Index; unreadable: OrdError | null }> {
    const index: Index = { version: 1, installed: {} };
    const failed = readOnly ? NOT_READ : NOT_MADE_AGAIN;
    const newest = new Map<string, InstalledStylePack>();
    let names: string[];
    try {
      names = await readdir(this.#options.folder());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { index, unreadable: null };
      throw filesystemFailure(error, failed, 'read') ?? error;
    }
    // A pack whose folder a crash took away is unpacked again from its file.
    const hashes = new Set<string>();
    for (const name of names) {
      const hash = PACK_HASH.test(name) ? name : ARCHIVE_NAME.exec(name)?.[1];
      if (hash !== undefined) hashes.add(hash);
    }
    let unreadable: OrdError | null = null;
    for (const hash of hashes) {
      const found = await this.#store.inspect(hash, { readOnly });
      if (found.kind === 'unreadable') {
        unreadable ??= unreadablePack(hash, found.error, failed, readOnly ? 'read' : 'both');
        continue;
      }
      if (found.kind !== 'ok') continue;
      const { pack } = found;
      const best = newest.get(pack.manifest.id);
      if (best === undefined || compareVersions(pack.manifest.version, best.manifest.version) > 0) {
        newest.set(pack.manifest.id, pack);
      }
    }
    for (const [id, pack] of newest) index.installed[id] = pack.sha256;
    return { index, unreadable };
  }

  async #writeIndex({ newer, ...index }: Index): Promise<void> {
    if (newer) throw new OrdError('NEWER_VERSION', madeByNewer('The list of installed styles'));
    const folder = this.#options.folder();
    await mkdir(folder, { recursive: true });
    await writeFileAtomic(path.join(folder, INDEX_NAME), `${JSON.stringify(index, null, 2)}\n`);
    // A mark left over would make the list again from every pack kept, removed ones too.
    await rm(path.join(folder, REPAIR_NAME), { force: true }).catch((error: unknown) => {
      this.#options.warn('The mark of a list made again could not be removed.', error);
    });
  }

  /** The installed packs, by name. A pack whose files are damaged is left out with a warning. */
  async list(): Promise<InstalledStylePack[]> {
    const index = await this.#indexForReading();
    const packs: InstalledStylePack[] = [];
    for (const [id, sha256] of Object.entries(index.installed)) {
      const pack = await this.#store.load(sha256);
      if (pack !== null && pack.manifest.id === id) packs.push(pack);
      else if (pack !== null) {
        this.#options.warn(
          `The style pack listed as ${id} is ${pack.manifest.id}; it is not used.`,
        );
      }
    }
    return packs.sort(
      (a, b) =>
        a.manifest.name.localeCompare(b.manifest.name, 'en', { sensitivity: 'base' }) ||
        (a.manifest.id < b.manifest.id ? -1 : 1),
    );
  }

  /** The pack `sha256` (an installed one, or an older one still kept); NOT_FOUND when it is gone. */
  async get(sha256: string): Promise<InstalledStylePack> {
    const pack = await this.#store.load(sha256);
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
    const sha256 = (await this.#indexForReading()).installed[id];
    return sha256 === undefined ? null : this.#store.load(sha256);
  }

  /**
   * Reads and checks `file` again and installs it. BAD_REQUEST, installing nothing, when it is
   * no longer the file whose hash is `sha256`, is not a usable pack, or another version is
   * installed and `replace` is false.
   */
  install(file: string, sha256: string, replace: boolean): Promise<InstalledStylePack> {
    return this.#serial(() =>
      this.#install(file, sha256, replace).catch((error: unknown) => {
        throw filesystemFailure(error, 'nothing was installed', 'both') ?? error;
      }),
    );
  }

  async #install(file: string, sha256: string, replace: boolean): Promise<InstalledStylePack> {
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
      const undoPlace = await this.#store.place(stage, file, sha256);
      try {
        index.installed[manifest.id] = sha256;
        await this.#writeIndex(index);
      } catch (error) {
        await undoPlace();
        throw error;
      }
      this.#options.onChange();
      return { sha256, manifest, needs };
    } finally {
      await rm(stage, { recursive: true, force: true });
    }
  }

  /**
   * Puts the installed pack of `id` back to `previous` (a hash kept here), or uninstalls it when
   * null: the undo of an install that a later step of a bigger job could not follow.
   */
  revert(id: string, previous: string | null): Promise<void> {
    return this.#serial(async () => {
      const index = await this.#readIndex();
      if (previous === null) delete index.installed[id];
      else index.installed[id] = previous;
      await this.#writeIndex(index);
      this.#options.onChange();
    });
  }

  /** The hash of the pack installed under `id`; null when none is. */
  async installedHash(id: string): Promise<string | null> {
    return (await this.#indexForReading()).installed[id] ?? null;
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

/** Why the pack `hash` could not be read now, naming its folder; `done` says what was not done. */
function unreadablePack(hash: string, error: unknown, done: string, access: FileAccess): OrdError {
  // Unpacking a pack again words its failure as an install's; the list says it again.
  const cause = error instanceof OrdError && error.cause !== undefined ? error.cause : error;
  const folder = `The style pack folder ${hash}`;
  return (
    filesystemFailure(cause, done, access, { file: folder, place: folder }) ??
    new OrdError('INTERNAL', `${folder} could not be read; ${done}.`, cause)
  );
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
