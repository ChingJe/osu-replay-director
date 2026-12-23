/**
 * The application's settings, in two files (see `SettingsChannels` in `@ord/core`): the portable
 * ones in `settings.json` of the library folder, and those of this computer in a file of the
 * application's settings folder. Both hold `{ format, version, kind, settings }`, the settings
 * being a plain JSON object the page defines. A file that cannot be read (damaged, larger than
 * a settings file may be) is set aside as `<name>.damaged`, so that the settings after it can be
 * written without losing what the user might want to recover. One a newer version made stays as it
 * is: reading fails, and so does a write.
 */

import { mkdir, readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { MAX_SETTINGS_BYTES, SETTINGS_FORMAT, isLaterVersion, madeByNewer } from '@ord/core';
import type { SettingsObject, StoredSettings } from '@ord/core';
import { asideOriginal, keepCopy, setAside } from '../fs/aside.ts';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { OrdError } from '../errors.ts';
import { filesystemFailure } from '../fs/failures.ts';
import { scanHashesIfThere } from '../fs/hash-scan.ts';
import type { NamedKeys } from '../fs/hash-scan.ts';
import { isRecord } from '../fs/json-guards.ts';
import { requireReachable } from '../fs/reachable.ts';
import { WriteTracker } from '../fs/write-tracker.ts';
import { guardedCalls } from '../logging/guarded.ts';
import type { Guarded } from '../logging/guarded.ts';

/** The portable settings' file in the library folder. */
export const PORTABLE_SETTINGS_FILE = 'settings.json';

/**
 * The settings file's format version; a file of another version is not read. The file holds only
 * the values the user changed, not the defaults.
 */
const SETTINGS_VERSION = 1;

const NEWER_SETTINGS = madeByNewer('The settings file');

export type SettingsKind = 'portable' | 'machine';

export interface SettingsStoreOptions {
  /** The portable settings' file (in the library folder, which can move). */
  portableFile(): string;
  /** The file of this computer's settings. */
  machineFile: string;
  refuseWrites?(): Promise<void>;
  /** Called after the settings were written. */
  onWritten?(): void;
  warn(message: string, error?: unknown): void;
}

/** The text of a settings file holding `settings`. */
function settingsFileText(kind: SettingsKind, settings: SettingsObject): string {
  return `${JSON.stringify({ format: SETTINGS_FORMAT, version: SETTINGS_VERSION, kind, settings }, null, 2)}\n`;
}

/** Why `text` is not a settings file of `kind`; null when it is. */
function parseSettingsFile(
  text: string,
  kind: SettingsKind,
): { settings: SettingsObject } | { problem: string } | { newer: true } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { problem: 'it is not JSON' };
  }
  if (!isRecord(parsed) || parsed.format !== SETTINGS_FORMAT) {
    return { problem: 'it is not a settings file' };
  }
  if (isLaterVersion(parsed.version, SETTINGS_VERSION)) return { newer: true };
  if (parsed.version !== SETTINGS_VERSION) return { problem: 'it is of another version' };
  if (parsed.kind !== kind) return { problem: `it holds the ${parsed.kind} settings` };
  if (!isRecord(parsed.settings)) return { problem: 'it has no settings' };
  return { settings: parsed.settings };
}

async function refuseNewer(file: string, kind: SettingsKind): Promise<void> {
  const text = await readFile(file, 'utf-8').catch(() => null);
  if (text !== null && 'newer' in parseSettingsFile(text, kind)) {
    throw new OrdError('NEWER_VERSION', NEWER_SETTINGS);
  }
}

/** `settings` as text within the limit; BAD_REQUEST when it is larger. */
function checkedText(kind: SettingsKind, settings: SettingsObject): string {
  const text = settingsFileText(kind, settings);
  if (Buffer.byteLength(text, 'utf-8') > MAX_SETTINGS_BYTES) {
    throw new OrdError('BAD_REQUEST', 'The settings are larger than they may be.');
  }
  return text;
}

export class SettingsStore {
  readonly #options: SettingsStoreOptions;
  readonly #writes = new WriteTracker();
  /** Could not be read nor set aside: a copy is kept before they are written over. */
  readonly #left = new Set<SettingsKind>();
  readonly #listeners = new Set<(settings: SettingsObject) => void>();
  readonly #guarded: Guarded;

  constructor(options: SettingsStoreOptions) {
    this.#options = options;
    this.#guarded = guardedCalls((message, error) => options.warn(message, error));
  }

  #file(kind: SettingsKind): string {
    return kind === 'portable' ? this.#options.portableFile() : this.#options.machineFile;
  }

  /** The settings of `kind`: null when there is no file or it could not be read (`notices`). */
  async #read(
    kind: SettingsKind,
    notices: string[],
    peek: boolean,
  ): Promise<SettingsObject | null> {
    const file = this.#file(kind);
    const label = kind === 'portable' ? 'The settings kept with the library' : 'The settings';
    let text: string;
    try {
      const info = await stat(file);
      if (!info.isFile()) return null;
      if (info.size > MAX_SETTINGS_BYTES * 2) {
        return await this.#setAside(kind, `${label} are larger than they may be`, notices, peek);
      }
      text = await readFile(file, 'utf-8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw filesystemFailure(error, 'the settings were not read', 'read') ?? error;
    }
    const read = parseSettingsFile(text, kind);
    if ('newer' in read) {
      // Not set aside, and nothing is written over it: the newer version finds it as it was.
      if (!peek) throw new OrdError('INVALID_ARCHIVE', NEWER_SETTINGS);
      notices.push(NEWER_SETTINGS);
      return null;
    }
    if ('problem' in read) {
      return this.#setAside(kind, `${label} cannot be read`, notices, peek, read.problem);
    }
    return read.settings;
  }

  async #setAside(
    kind: SettingsKind,
    what: string,
    notices: string[],
    peek: boolean,
    why?: string,
  ): Promise<null> {
    const file = this.#file(kind);
    if (peek) {
      notices.push(`${what}${why === undefined ? '' : ` (${why})`}; they start from the defaults.`);
      return null;
    }
    try {
      if (kind === 'portable') await this.#options.refuseWrites?.();
      const aside = await setAside(file);
      notices.push(
        `${what}${why === undefined ? '' : ` (${why})`}; they start from the defaults. The old file was kept as ${path.basename(aside)}.`,
      );
    } catch (error) {
      this.#left.add(kind);
      this.#options.warn(`${what}, and the file could not be set aside.`, error);
      notices.push(`${what}${why === undefined ? '' : ` (${why})`}; they start from the defaults.`);
    }
    return null;
  }

  /** Both files; `peek` leaves a file that cannot be read where it is (a window that changes nothing). */
  async read(peek = false): Promise<StoredSettings> {
    const notices: string[] = [];
    const portable = await this.#read('portable', notices, peek);
    const machine = await this.#read('machine', notices, peek);
    return { portable, machine, notices };
  }

  /** Calls `listener` with the settings of this computer when they change, written or not. */
  onMachineChange(listener: (settings: SettingsObject) => void): void {
    this.#listeners.add(listener);
  }

  async write(kind: SettingsKind, settings: SettingsObject): Promise<void> {
    const text = checkedText(kind, settings);
    if (kind === 'machine') {
      for (const listener of this.#listeners) {
        this.#guarded('A change of the settings could not be applied.', () => listener(settings));
      }
    }
    const file = this.#file(kind);
    await this.#writes.track(async () => {
      try {
        await mkdir(path.dirname(file), { recursive: true });
        await refuseNewer(file, kind);
        if (this.#left.delete(kind)) await keepCopy(file).catch(() => {});
        await writeFileAtomic(file, text);
        this.#options.onWritten?.();
      } catch (error) {
        if (error instanceof OrdError) throw error;
        throw filesystemFailure(error, 'the settings were not saved', 'write') ?? error;
      }
    });
  }

  /** Resolves once the writes asked for so far have ended. */
  idle(): Promise<void> {
    return this.#writes.idle();
  }

  /**
   * Every SHA-256 the portable settings hold (a picture the export defaults name, say), so that
   * removing unused files keeps it. Throws when the file exists and cannot be read.
   */
  async hashes(): Promise<Set<string>> {
    return this.#scan(this.#options.portableFile());
  }

  /** What each copy kept of the portable settings names, by name. Throws when one cannot be read. */
  async copies(): Promise<NamedKeys[]> {
    const file = this.#options.portableFile();
    const folder = path.dirname(file);
    const names = (await readdir(folder)).filter(
      (name) => asideOriginal(name) === path.basename(file),
    );
    const copies: NamedKeys[] = [];
    for (const name of names.sort()) {
      copies.push({ name, keys: await this.#scan(path.join(folder, name)) });
    }
    return copies;
  }

  async #scan(file: string): Promise<Set<string>> {
    const hashes = new Set<string>();
    await scanHashesIfThere(file, hashes, () =>
      requireReachable(file, 'The library folder', 'the settings were not read'),
    );
    return hashes;
  }

  /** Writes `settings` as a settings file `file` the user can take to another computer. */
  async exportTo(file: string, settings: SettingsObject): Promise<void> {
    const text = checkedText('portable', settings);
    try {
      await writeFileAtomic(file, text);
    } catch (error) {
      throw filesystemFailure(error, 'the settings were not exported', 'write') ?? error;
    }
  }

  /**
   * The portable settings in the settings file `file`. NOT_FOUND when there is no such file,
   * INVALID_ARCHIVE when it is not a settings file.
   */
  async importFrom(file: string): Promise<SettingsObject> {
    let text: string;
    try {
      const info = await stat(file);
      if (!info.isFile()) throw new OrdError('NOT_FOUND', 'That settings file was not found.');
      if (info.size > MAX_SETTINGS_BYTES * 2) {
        throw new OrdError(
          'INVALID_ARCHIVE',
          'That is not a usable settings file: it is too large.',
        );
      }
      text = await readFile(file, 'utf-8');
    } catch (error) {
      if (error instanceof OrdError) throw error;
      throw (
        filesystemFailure(error, 'the settings were not imported', 'read') ??
        new OrdError('NOT_FOUND', 'That settings file was not found.', error)
      );
    }
    const read = parseSettingsFile(text, 'portable');
    if ('newer' in read) throw new OrdError('INVALID_ARCHIVE', NEWER_SETTINGS);
    if ('problem' in read) {
      throw new OrdError('INVALID_ARCHIVE', `That is not a usable settings file: ${read.problem}.`);
    }
    return read.settings;
  }
}
