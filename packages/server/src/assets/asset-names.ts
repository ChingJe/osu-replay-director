/**
 * The names the files of the asset folder had when they were added (`names.json`), only for
 * showing: a file without a name there is shown by its hash.
 */

import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { SHA256_HEX } from '@ord/core';
import { setAside } from '../fs/aside.ts';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { isRecord } from '../fs/json-guards.ts';
import { readOwnJson } from '../fs/own-json.ts';
import { keptName } from './asset-kinds.ts';

/** The file of names in the asset folder. */
export const NAMES_FILE = 'names.json';

/** Names by the hash of the file. */
export type Names = Record<string, string>;

function parseNames(value: unknown): Names | null {
  if (!isRecord(value)) return null;
  const names: Names = {};
  for (const [sha256, name] of Object.entries(value)) {
    if (SHA256_HEX.test(sha256) && typeof name === 'string') names[sha256] = keptName(name);
  }
  return names;
}

export class AssetNames {
  readonly #folder: () => string;
  readonly #warn: (message: string, error?: unknown) => void;
  /** Changes of the file, one after another. */
  #changes: Promise<unknown> = Promise.resolve();

  constructor(folder: () => string, warn: (message: string, error?: unknown) => void) {
    this.#folder = folder;
    this.#warn = warn;
  }

  /** The names to show; none while the file cannot be read. */
  async read(): Promise<Names> {
    try {
      const names = await readOwnJson(this.#file(), parseNames);
      return names.state === 'ok' ? names.value : {};
    } catch {
      return {};
    }
  }

  /** Names the files that have no name yet. */
  async add(entries: readonly { sha256: string; name: string }[]): Promise<void> {
    if (entries.length === 0) return;
    await this.change((names) => {
      for (const { sha256, name } of entries) names[sha256] ??= name;
    });
  }

  /**
   * Changes the names. A damaged file is set aside first; the change is refused while the file
   * cannot be read, since writing it would lose the names of every other file.
   */
  change(change: (names: Names) => void): Promise<void> {
    const next = this.#changes.then(async () => {
      const file = this.#file();
      const read = await readOwnJson(file, parseNames, 'the names of the files were not changed');
      if (read.state === 'damaged') {
        const aside = path.basename(await setAside(file));
        this.#warn(
          `The names of the media files could not be read; the file was kept as ${aside}.`,
        );
      }
      const names = read.state === 'ok' ? read.value : {};
      change(names);
      await mkdir(this.#folder(), { recursive: true });
      await writeFileAtomic(file, `${JSON.stringify(names, null, 2)}\n`);
    });
    this.#changes = next.catch(() => undefined);
    return next;
  }

  #file(): string {
    return path.join(this.#folder(), NAMES_FILE);
  }
}
