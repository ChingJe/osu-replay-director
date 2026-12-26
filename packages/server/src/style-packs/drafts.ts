/**
 * The drafts of a folder of styles that is being edited: every usable version of the folder is
 * kept as an ordinary style pack, by content, in the library (see `PackStore`):
 *
 *     style-drafts/<sha256>.ordstyle  the pack as it was written (layout presets pack it as it is)
 *     style-drafts/<sha256>/          the files unpacked, served as `ord://style/<sha256>/…`
 *
 * The pack's id is the folder's own with a namespace made of a hash of what the folder held
 * (`draft-<16 hex>:combo.glow`, see core's `style-packs/draft-id.ts`), so that a project, a
 * layout preset and a queued export that name a draft keep naming exactly that version, and every
 * reader of packs (the page, the export, the layout presets) reads it as any other. The hash
 * also covers the folder's real path: two folders that were made alike are two families.
 *
 * The folder of drafts is made when the first draft is kept: a library of someone who never
 * edits a folder of styles does not get one. It is a folder of the library, so it moves with it;
 * nothing here is cached beyond what a draft's id is (a kept draft never changes).
 */

import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  STYLE_PACK_JSON_NAME,
  STYLE_PACK_LIMITS,
  draftStyleId,
  formatStylePackError,
} from '@ord/core';
import type { InstalledStylePack } from '@ord/core';
import { OrdError } from '../errors.ts';
import { filesystemFailure } from '../fs/failures.ts';
import { tooLarge, writeStyleArchive } from './write-archive.ts';
import { readStylePackArchive } from './archive.ts';
import type { FolderPack } from './folder.ts';
import { packJsonValue } from './pack-files.ts';
import { PACK_HASH, PackStore, SCRATCH_PREFIX } from './store.ts';

/** What keeping a draft gave. */
export interface KeptDraft {
  /** The draft's id (`draft-<16 hex>:combo.glow`). */
  id: string;
  /** The SHA-256 of its `.ordstyle` file: where it is kept, and what `ord://style/` serves. */
  sha256: string;
}

export interface DraftStoreOptions {
  /** The folder the drafts are kept in (`DataPaths.styleDrafts`); it need not exist yet. */
  folder(): string;
  warn(message: string, error?: unknown): void;
}

/** Starts what is hashed, so that nothing else hashed in the application can make the same bytes. */
const HASH_DOMAIN = 'osu-replay-director style draft 1\0';

/** An unsigned 32-bit number, big-endian: how long the next part is. */
function length(value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
}

/**
 * The hash a draft's id carries: of the folder's real path, and of the name and content of every
 * file (in the order of the names), each part with its length first so that no two folders can
 * hash alike by moving bytes from one part to the next. SHA-256, hex.
 */
export function draftContentHash(root: string, files: ReadonlyMap<string, Uint8Array>): string {
  const hash = createHash('sha256');
  hash.update(HASH_DOMAIN);
  const place = Buffer.from(root, 'utf-8');
  hash.update(length(place.length)).update(place);
  for (const name of [...files.keys()].sort()) {
    const named = Buffer.from(name, 'utf-8');
    const content = files.get(name)!;
    hash.update(length(named.length)).update(named);
    // A file is at most a few megabytes, so 32 bits are enough for its length.
    hash.update(length(content.length)).update(content);
  }
  return hash.digest('hex');
}

/**
 * The id of the pack whose `style.json` is in `folder`: `none` when there is nothing that can
 * ever name one (the folder or file is not there, it is not JSON, it has no id), `unreadable`
 * when it could not be read now, which may pass.
 */
async function lookUpPackId(
  folder: string,
): Promise<{ kind: 'id'; id: string } | { kind: 'none' | 'unreadable' }> {
  let bytes: Buffer;
  try {
    bytes = await readFile(path.join(folder, STYLE_PACK_JSON_NAME));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { kind: code === 'ENOENT' || code === 'ENOTDIR' ? 'none' : 'unreadable' };
  }
  try {
    const json = packJsonValue(bytes) as { id?: unknown };
    return typeof json.id === 'string' ? { kind: 'id', id: json.id } : { kind: 'none' };
  } catch {
    return { kind: 'none' };
  }
}

/** The id of the pack whose `style.json` is in `folder`; null when it cannot be read. */
export async function packIdIn(folder: string): Promise<string | null> {
  const found = await lookUpPackId(folder);
  return found.kind === 'id' ? found.id : null;
}

export class DraftStore {
  readonly #options: DraftStoreOptions;
  readonly #store: PackStore;
  /**
   * The id of each draft looked up so far, by hash (a draft never changes); null for one that can
   * never name an id. A draft that could not be read this time is not in it: it is looked up again.
   */
  readonly #ids = new Map<string, string | null>();
  /** The drafts kept or looked at in this run: the cleaning leaves them alone. */
  readonly #touched = new Set<string>();
  /** Drafts are kept one at a time: two of the same content must not move into place together. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(options: DraftStoreOptions) {
    this.#options = options;
    this.#store = new PackStore({ folder: options.folder, warn: options.warn });
  }

  /** The folder the drafts are kept in. */
  get folder(): string {
    return this.#options.folder();
  }

  /** The folder of a draft's unpacked files; BAD_REQUEST for a hash that is not one. */
  directory(sha256: string): string {
    return this.#store.directory(sha256);
  }

  /** The `.ordstyle` file of the draft `sha256`. */
  archiveFile(sha256: string): string {
    return this.#store.archiveFile(sha256);
  }

  /** Whether this run kept or served the draft `sha256` (see {@link sweepDrafts}). */
  touched(sha256: string): boolean {
    return this.#touched.has(sha256);
  }

  /**
   * Keeps the version of a folder `pack` as a draft: its files, with the pack's id made a draft
   * id, written as a pack, checked again as one, and put in its place (unless that content is
   * kept already). `root` is the folder's real path. Fails with an OrdError that says why when
   * the files cannot be written; a pack the checks refuse again is a bug and fails the same way.
   */
  keep(pack: FolderPack, root: string): Promise<KeptDraft> {
    const run = this.#queue.then(
      () => this.#keep(pack, root),
      () => this.#keep(pack, root),
    );
    this.#queue = run.catch(() => {});
    return run;
  }

  async #keep(pack: FolderPack, root: string): Promise<KeptDraft> {
    const id = draftStyleId(draftContentHash(root, pack.files), pack.pack.manifest.id);
    const original = pack.files.get(STYLE_PACK_JSON_NAME);
    if (original === undefined) throw new OrdError('BAD_REQUEST', 'The folder has no style.json.');
    const manifest = packJsonValue(original) as Record<string, unknown>;
    manifest.id = id;
    const files = new Map(pack.files);
    files.set(STYLE_PACK_JSON_NAME, Buffer.from(JSON.stringify(manifest)));
    const folder = this.#options.folder();
    const mark = randomBytes(6).toString('hex');
    const stage = path.join(folder, `${SCRATCH_PREFIX}${mark}`);
    const archive = path.join(folder, `${SCRATCH_PREFIX}${mark}.ordstyle`);
    try {
      await mkdir(stage, { recursive: true });
      await writeStyleArchive(archive, { ...pack, files });
      // Said in plain words, with the limit, before the archive reader refuses it in its own.
      const bytes = (await stat(archive)).size;
      if (bytes > STYLE_PACK_LIMITS.zipBytes) {
        throw new OrdError('BAD_REQUEST', `The version could not be kept: ${tooLarge(bytes)}.`);
      }
      const read = await readStylePackArchive(archive, stage);
      if (!read.ok) {
        throw new OrdError(
          'BAD_REQUEST',
          `The version could not be kept: ${formatStylePackError(read.errors[0]!)}.`,
        );
      }
      await this.#store.place(stage, archive, read.sha256);
      this.#touched.add(read.sha256);
      this.#ids.set(read.sha256, id);
      return { id, sha256: read.sha256 };
    } catch (error) {
      throw filesystemFailure(error, 'the version was not kept', 'write') ?? error;
    } finally {
      await rm(stage, { recursive: true, force: true }).catch(() => {});
      await rm(archive, { force: true }).catch(() => {});
    }
  }

  /** The id of the draft `sha256`; undefined while it cannot be read, null when it never will name one. */
  async #idOf(sha256: string): Promise<string | null | undefined> {
    if (!this.#ids.has(sha256)) {
      const found = await lookUpPackId(this.directory(sha256));
      if (found.kind === 'unreadable') return undefined;
      this.#ids.set(sha256, found.kind === 'id' ? found.id : null);
    }
    return this.#ids.get(sha256);
  }

  /** The draft with the id `id` and where its files are; null when there is none. */
  async find(id: string): Promise<{ pack: InstalledStylePack; directory: string } | null> {
    for (const sha256 of await this.hashes()) {
      if ((await this.#idOf(sha256)) !== id) continue;
      const found = await this.#store.inspect(sha256);
      if (found.kind === 'ok') return { pack: found.pack, directory: this.directory(sha256) };
      if (found.kind === 'unsound') this.#ids.set(sha256, null);
    }
    return null;
  }

  /** The hashes of the drafts the folder holds (none while the folder is not there). */
  async hashes(): Promise<string[]> {
    try {
      return (await readdir(this.#options.folder())).filter((name) => PACK_HASH.test(name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }

  /**
   * The drafts whose ids are not in `except`, as installed packs are listed; with `want`, only
   * those of its ids (a page that needs a few is not sent every draft there is). A draft that
   * cannot be read is left out with a warning.
   */
  async list(
    except: ReadonlySet<string>,
    want?: ReadonlySet<string>,
  ): Promise<InstalledStylePack[]> {
    const packs: InstalledStylePack[] = [];
    for (const sha256 of await this.hashes()) {
      const id = await this.#idOf(sha256);
      if (id === null || id === undefined || except.has(id)) continue;
      if (want !== undefined && !want.has(id)) continue;
      const found = await this.#store.inspect(sha256);
      if (found.kind === 'ok') {
        this.#touched.add(sha256);
        packs.push(found.pack);
      } else if (found.kind === 'unsound') {
        // The files are what they are: said once, then left out for the rest of the run.
        this.#ids.set(sha256, null);
      }
      // Unreadable now: left out this time and looked at again the next.
    }
    return packs.sort((a, b) => (a.manifest.id < b.manifest.id ? -1 : 1));
  }
}
