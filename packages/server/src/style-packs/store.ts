/**
 * Where a style pack's files are kept, by content: a folder of packs holds, for each pack,
 *
 *     <sha256>.ordstyle  the file as it was taken in (layout presets pack it as it is)
 *     <sha256>/          the files unpacked, served to the page as `ord://style/<sha256>/…`
 *
 * A store puts a pack in its place, reads it back and checks it again as it reads, and keeps
 * nothing in memory: the folder is the only state, so two stores on two folders share nothing.
 * Content addressing means that taking in a new version never changes what an older layout
 * preset or a queued export names: the older files stay where they are.
 */

import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { formatStylePackError, validateStylePack } from '@ord/core';
import type { InstalledStylePack } from '@ord/core';
import { OrdError } from '../errors.ts';
import { renameWithRetry } from '../fs/atomic-write.ts';
import { hashFile } from '../fs/file-hash.ts';
import { readStylePackArchive } from './archive.ts';
import { packJsonValue } from './pack-files.ts';
import { packFileNames, readPackFiles } from './pack-walk.ts';

/** What a pack's hash looks like: the name of its folder. */
export const PACK_HASH = /^[0-9a-f]{64}$/;
/** The start of the name of a file or folder that is only being made (a crash may leave it). */
export const SCRATCH_PREFIX = '.tmp-';
/** A file of the pack that is not there, or not a file: the files can never make the pack. */
const MISSING: ReadonlySet<string> = new Set(['ENOENT', 'ENOTDIR', 'EISDIR']);

export interface PackStoreOptions {
  /** The folder the packs are kept in; it need not exist yet. */
  folder(): string;
  warn(message: string, error?: unknown): void;
}

/**
 * How the kept folder `kept` compares with the staged one: `unreadable` when the files are the
 * same by name but some could not be read now.
 */
async function compareFiles(
  staged: string,
  kept: string,
): Promise<'same' | 'different' | 'unreadable'> {
  const these = await readPackFiles(staged);
  const unread = (error: unknown): 'different' | 'unreadable' => {
    const code = (error as NodeJS.ErrnoException).code;
    return code !== undefined && MISSING.has(code) ? 'different' : 'unreadable';
  };
  let names: string[];
  try {
    names = await packFileNames(kept);
  } catch (error) {
    return unread(error);
  }
  if (names.length !== these.size || names.some((name) => !these.has(name))) return 'different';
  for (const name of names) {
    let bytes: Buffer;
    try {
      bytes = await readFile(path.join(kept, ...name.split('/')));
    } catch (error) {
      return unread(error);
    }
    if (!bytes.equals(these.get(name)!)) return 'different';
  }
  return 'same';
}

export class PackStore {
  readonly #options: PackStoreOptions;

  constructor(options: PackStoreOptions) {
    this.#options = options;
  }

  /** The folder the packs are kept in. */
  get folder(): string {
    return this.#options.folder();
  }

  /** The folder of a pack's unpacked files; BAD_REQUEST for a hash that is not one. */
  directory(sha256: string): string {
    if (!PACK_HASH.test(sha256))
      throw new OrdError('BAD_REQUEST', 'That is not a style pack hash.');
    return path.join(this.folder, sha256);
  }

  /** The `.ordstyle` file the pack `sha256` was taken in from (layout presets pack it). */
  archiveFile(sha256: string): string {
    if (!PACK_HASH.test(sha256))
      throw new OrdError('BAD_REQUEST', 'That is not a style pack hash.');
    return path.join(this.folder, `${sha256}.ordstyle`);
  }

  /**
   * The pack `sha256` checked again as it is read, or why there is none: `unsound` files never
   * make a pack, `unreadable` ones could not be read now (a lock, say). `readOnly` unpacks nothing.
   */
  async inspect(
    sha256: string,
    { readOnly = false }: { readOnly?: boolean } = {},
  ): Promise<
    | { kind: 'ok'; pack: InstalledStylePack }
    | { kind: 'unsound' }
    | { kind: 'unreadable'; error: unknown }
  > {
    let json: unknown;
    let names: string[];
    try {
      const directory = this.directory(sha256);
      names = await packFileNames(directory).catch(async (error: unknown) => {
        if (readOnly || !(await this.#unpackAgain(sha256, error))) throw error;
        return packFileNames(directory);
      });
      json = packJsonValue(await readFile(path.join(directory, 'style.json')));
    } catch (error) {
      this.#options.warn(
        `The style pack ${sha256.slice(0, 12)} could not be read; it is not used.`,
        error,
      );
      const code = (error as NodeJS.ErrnoException).code;
      return error instanceof SyntaxError || (code !== undefined && MISSING.has(code))
        ? { kind: 'unsound' }
        : { kind: 'unreadable', error };
    }
    const result = validateStylePack(json, names);
    if (result.ok) {
      return {
        kind: 'ok',
        pack: { sha256, manifest: result.pack.manifest, needs: result.pack.needs },
      };
    }
    this.#options.warn(
      `The style pack ${sha256.slice(0, 12)} is no longer sound (${formatStylePackError(result.errors[0]!)}); it is not used.`,
    );
    return { kind: 'unsound' };
  }

  /**
   * Unpacks the kept file of the pack `sha256` again when its folder is gone (`missing` is why it
   * could not be listed), as a crash in the middle of a repair leaves it; true when it did.
   */
  async #unpackAgain(sha256: string, missing: unknown): Promise<boolean> {
    if ((missing as NodeJS.ErrnoException).code !== 'ENOENT') return false;
    const stage = path.join(this.folder, `${SCRATCH_PREFIX}${randomBytes(6).toString('hex')}`);
    try {
      await mkdir(stage);
      const read = await readStylePackArchive(this.archiveFile(sha256), stage);
      if (!read.ok || read.sha256 !== sha256) return false;
      await renameWithRetry(stage, this.directory(sha256));
      this.#options.warn(
        `The style pack ${sha256.slice(0, 12)} had lost its files; they were unpacked again from the file it was installed from.`,
      );
      return true;
    } catch (error) {
      const there = await stat(this.directory(sha256)).then(
        (info) => info.isDirectory(),
        () => false,
      );
      // A file that cannot be read now does not make a pack that is gone.
      if (!there && !(error instanceof OrdError && error.code === 'NOT_FOUND')) throw error;
      return there;
    } finally {
      await rm(stage, { recursive: true, force: true }).catch(() => {});
    }
  }

  /** The pack `sha256`, checked again as it is read; null when it is not usable. */
  async load(sha256: string): Promise<InstalledStylePack | null> {
    const found = await this.inspect(sha256);
    return found.kind === 'ok' ? found.pack : null;
  }

  /**
   * Moves the file and the staged files into place unless the pack is kept already; gives what
   * takes away what this call made. A failure takes that away at once, leaving nothing the index
   * does not name. The file is kept first, so that the folder can always be unpacked again.
   */
  async place(stage: string, file: string, sha256: string): Promise<() => Promise<void>> {
    const target = this.directory(sha256);
    const archiveMade = await this.#keepArchive(file, sha256);
    const unmake = async (): Promise<void> => {
      if (archiveMade) await rm(this.archiveFile(sha256), { force: true });
    };
    let kept: boolean;
    try {
      kept = await stat(target).then(
        (info) => info.isDirectory(),
        () => false,
      );
      if (!kept) await renameWithRetry(stage, target);
      else if ((await compareFiles(stage, target)) === 'different') {
        await this.#replace(target, stage);
      }
    } catch (error) {
      await unmake();
      throw error;
    }
    return async () => {
      if (!kept) await rm(target, { recursive: true, force: true });
      await unmake();
    };
  }

  async #replace(target: string, stage: string): Promise<void> {
    const aside = path.join(
      path.dirname(target),
      `${SCRATCH_PREFIX}${randomBytes(6).toString('hex')}`,
    );
    await renameWithRetry(target, aside);
    try {
      await renameWithRetry(stage, target);
    } catch (error) {
      await renameWithRetry(aside, target).catch(() => {});
      throw error;
    }
    await rm(aside, { recursive: true, force: true }).catch(() => {});
  }

  /**
   * Keeps a copy of the pack's file, which must be the one that was checked; true when there was
   * none before. A kept copy that cannot be read now is left as it is.
   */
  async #keepArchive(file: string, sha256: string): Promise<boolean> {
    const archive = this.archiveFile(sha256);
    let missing = false;
    try {
      if ((await hashFile(archive)).sha256 === sha256) return false;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return false;
      missing = true;
    }
    const temporary = `${archive}.${SCRATCH_PREFIX}${randomBytes(6).toString('hex')}`;
    try {
      await copyFile(file, temporary);
      // The file may have changed since it was read: what is kept must be what was checked.
      if ((await hashFile(temporary)).sha256 !== sha256) {
        throw new OrdError(
          'BAD_REQUEST',
          'That style pack file changed while it was installed; install it again.',
        );
      }
      await renameWithRetry(temporary, archive);
      return missing;
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  }
}
