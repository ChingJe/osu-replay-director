// The settings in two files, the portable ones in the library folder and this computer's own. One
// that cannot be read, or that a newer version made, is left as it is when it is read.

import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { MAX_SETTINGS_BYTES, SETTINGS_FORMAT, isLaterVersion, madeByNewer } from '@ord/core';
import type { SettingsObject, StoredSettings } from '@ord/core';
import { asideOriginal, keepCopy } from '../fs/aside.ts';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { OrdError } from '../errors.ts';
import { filesystemFailure } from '../fs/failures.ts';
import { isRecord } from '../fs/json-guards.ts';
import { requireReachable } from '../fs/reachable.ts';
import { keysByName, scanUses } from '../fs/used-keys.ts';
import type { NamedKeys } from '../fs/used-keys.ts';
import { WriteTracker } from '../fs/write-tracker.ts';
import { within } from '../installs/questions.ts';
import { guardedCalls } from '../logging/guarded.ts';
import type { Guarded } from '../logging/guarded.ts';

export const PORTABLE_SETTINGS_FILE = 'settings.json';

/**
 * The settings file's format version; a file of another version is not read. The file holds only
 * the values the user changed, not the defaults.
 */
const SETTINGS_VERSION = 1;

const NEWER_SETTINGS = madeByNewer('The settings file');

const READABLE_NOW =
  'The settings file can be read now, perhaps because it has finished syncing. Restart the app to use it; until then it is not written over.';
const CHANGED_SINCE =
  'The settings file was changed elsewhere since it was read here. Restart the app to use it; until then it is not written over.';

/** How long a read waits for the writes under way: one to a folder that does not answer never ends. */
const WRITES_LIMIT_MS = 3000;

export type SettingsKind = 'portable' | 'machine';

export interface SettingsStoreOptions {
  /** The portable settings' file (in the library folder, which can move). */
  portableFile(): string;
  machineFile: string;
  onWritten?(): void;
  warn(message: string, error?: unknown): void;
}

function settingsFileText(kind: SettingsKind, settings: SettingsObject): string {
  return `${JSON.stringify({ format: SETTINGS_FORMAT, version: SETTINGS_VERSION, kind, settings }, null, 2)}\n`;
}

type ReadSettings = { settings: SettingsObject } | { problem: string } | { newer: true };
type ReadFile = { settings: SettingsObject; text: string } | { problem: string } | { newer: true };

function parseSettingsFile(text: string, kind: SettingsKind): ReadSettings {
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

/** What the file `file` holds; null when there is none. Throws when it cannot be opened. */
async function readSettingsFile(file: string, kind: SettingsKind): Promise<ReadFile | null> {
  let text: string;
  try {
    const info = await stat(file);
    if (!info.isFile()) return null;
    if (info.size > MAX_SETTINGS_BYTES * 2) return { problem: 'they are larger than they may be' };
    text = await readFile(file, 'utf-8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  const read = parseSettingsFile(text, kind);
  return 'settings' in read ? { ...read, text } : read;
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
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
  /** The settings the page was given the defaults for, until a read finds them. */
  readonly #unread = new Set<SettingsKind>();
  /** The file a write was refused for, until a read finds its settings or reads another file. */
  readonly #refused = new Map<SettingsKind, string>();
  /**
   * The SHA-256 of each text this run was about to put in the file since it was last read; a
   * write told as failed may still have put it there.
   */
  readonly #written = new Map<SettingsKind, Set<string>>();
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
    let read: ReadFile | null;
    try {
      read = await readSettingsFile(file, kind);
    } catch (error) {
      throw filesystemFailure(error, 'the settings were not read', 'read') ?? error;
    }
    if (read !== null && 'newer' in read) {
      // Nothing is written over it: the newer version finds it as it was.
      if (!peek) throw new OrdError('INVALID_ARCHIVE', NEWER_SETTINGS);
      notices.push(NEWER_SETTINGS);
      return null;
    }
    if (!peek) {
      this.#written.delete(kind);
      if (this.#refused.get(kind) !== file) this.#refused.delete(kind);
      if (read === null || 'problem' in read) {
        this.#unread.add(kind);
      } else {
        this.#unread.delete(kind);
        this.#refused.delete(kind);
      }
    }
    if (read === null) return null;
    if ('problem' in read) {
      notices.push(`${label} cannot be read (${read.problem}); they start from the defaults.`);
      return null;
    }
    return read.settings;
  }

  /**
   * Both files; `peek`: a window that changes nothing reads them. Rejects (INVALID_ARCHIVE) when a
   * newer version made one, unless `peek`.
   */
  async read(peek = false): Promise<StoredSettings> {
    // A write still under way would land after this read forgot what this run wrote.
    if (!peek) await within(this.#writes.idle(), WRITES_LIMIT_MS, undefined);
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
        await writeFileAtomic(file, text, {
          beforeRename: async () => {
            await this.#requireWritable(file, kind);
            if (this.#unread.has(kind)) {
              this.#written.set(kind, (this.#written.get(kind) ?? new Set()).add(sha256(text)));
            }
          },
        });
        this.#options.onWritten?.();
      } catch (error) {
        if (error instanceof OrdError) throw error;
        throw filesystemFailure(error, 'the settings were not saved', 'write') ?? error;
      }
    });
  }

  /**
   * NEWER_VERSION when a newer version made `file`; CHANGED_ELSEWHERE when the page got the
   * defaults and `file` holds settings this run did not write, or a write was refused and no
   * read has found the settings since. A file that cannot be read is kept as a copy first.
   */
  async #requireWritable(file: string, kind: SettingsKind): Promise<void> {
    const read = await readSettingsFile(file, kind);
    if (read !== null && 'newer' in read) {
      this.#refused.set(kind, file);
      throw new OrdError('NEWER_VERSION', NEWER_SETTINGS);
    }
    const readable = read !== null && 'settings' in read;
    if (this.#refused.has(kind)) {
      throw new OrdError('CHANGED_ELSEWHERE', readable ? READABLE_NOW : CHANGED_SINCE);
    }
    if (readable && this.#unread.has(kind) && !this.#written.get(kind)?.has(sha256(read.text))) {
      this.#refused.set(kind, file);
      throw new OrdError('CHANGED_ELSEWHERE', READABLE_NOW);
    }
    if (read !== null && 'problem' in read) await keepCopy(file);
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
    const hashes = new Set<string>();
    await this.#scan(this.#options.portableFile(), hashes);
    return hashes;
  }

  /** What each copy kept of the portable settings names, by name. Throws when one cannot be read. */
  async copies(): Promise<NamedKeys[]> {
    const file = this.#options.portableFile();
    const folder = path.dirname(file);
    const names = (await readdir(folder)).filter(
      (name) => asideOriginal(name) === path.basename(file),
    );
    return keysByName(folder, names, (copy, keys) => this.#scan(copy, keys));
  }

  #scan(file: string, keys: Set<string>): Promise<void> {
    return scanUses(file, keys, 'the library folder', () =>
      requireReachable(file, 'The library folder', 'the settings were not read'),
    );
  }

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
