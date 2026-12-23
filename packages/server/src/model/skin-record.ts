/**
 * The folders each skin of one source is in, as far as they were read, in this run and earlier
 * ones. A folder that is not read keeps its skins; a lost record only makes them unknown.
 */

import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { foldName } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { isRecord, isString } from '../fs/json-guards.ts';

/** Bump whenever the shape or the meaning of the file changes. */
const RECORD_FORMAT = 2;

/** The skins listed longest ago are forgotten beyond this many. */
const MAX_SKINS = 10_000;

export interface RecordedSkin {
  readonly name: string;
  /** The folders that hold it, the one that listed it last at the end. */
  readonly folders: readonly string[];
}

interface IdentifiedSkin extends RecordedSkin {
  /** As it was last listed: the record itself is looked up in any case. */
  readonly id: string;
}

export function skinRecordPath(cacheDir: string, source: string): string {
  return path.join(cacheDir, 'local', `${source}-skins.json`);
}

/** Whether every folder that held the skin was read fully without it. */
export function isGone(skin: RecordedSkin | null): boolean {
  return skin !== null && skin.folders.length === 0;
}

/**
 * What a folder that lists `count` skins is known to hold: `held`, or null when that proves nothing.
 * One without any skin may be the place of a drive or link that is away, or not be filled yet.
 */
export function provenHeld(
  count: number,
  held: ReadonlySet<string> | null,
): ReadonlySet<string> | null {
  return count === 0 ? null : held;
}

function recordFromJson(value: unknown): Map<string, IdentifiedSkin> | null {
  if (!isRecord(value) || value.format !== RECORD_FORMAT || !isRecord(value.skins)) return null;
  const skins = new Map<string, IdentifiedSkin>();
  for (const [key, skin] of Object.entries(value.skins)) {
    if (!isRecord(skin) || !isString(skin.id) || !isString(skin.name)) return null;
    if (!Array.isArray(skin.folders)) return null;
    if (!skin.folders.every(isString)) return null;
    skins.set(key, { id: skin.id, name: skin.name, folders: skin.folders });
  }
  return skins;
}

export interface SkinRecordOptions {
  /** Null: the record lasts as long as the run. */
  file: string | null;
  /** The skins known, by id, when there is no record. */
  otherwise?: () => Promise<ReadonlyMap<string, RecordedSkin>>;
  warn: (message: string, error?: unknown) => void;
}

export class SkinRecord {
  private readonly skins = new Map<string, IdentifiedSkin>();
  private readonly options: SkinRecordOptions;
  private loading: Promise<void> | null = null;
  private loaded = false;
  private saving: Promise<void> = Promise.resolve();
  private unsaved = false;

  constructor(options: SkinRecordOptions) {
    this.options = options;
  }

  /** Reads what earlier runs recorded, once; it never rejects. */
  load(): Promise<void> {
    this.loading ??= this.readFile().then(() => {
      this.loaded = true;
    });
    return this.loading;
  }

  private async readFile(): Promise<void> {
    const { file, otherwise } = this.options;
    let earlier: Iterable<IdentifiedSkin> | null = null;
    try {
      if (file !== null) {
        earlier = recordFromJson(JSON.parse(await readFile(file, 'utf-8')))?.values() ?? null;
      }
    } catch {}
    if (earlier === null) {
      const known = (await otherwise?.()) ?? new Map<string, RecordedSkin>();
      earlier = [...known].map(([id, skin]) => ({ id, ...skin }));
      this.unsaved = known.size > 0;
    }
    for (const skin of earlier) this.skins.set(foldName(skin.id), skin);
  }

  /**
   * Takes what reading `folder` found: the skins `listed`, by their ids without the source.
   * `held` are the names, folded, of all that is there, also of what could not be read; null when
   * the folder was not read fully.
   */
  read(
    folder: string,
    listed: Iterable<{ id: string; name: string }>,
    held: ReadonlySet<string> | null,
  ): void {
    this.change(() => {
      for (const { id, name } of listed) {
        const key = foldName(id);
        const known = this.skins.get(key);
        if (known?.id !== id || known.name !== name || known.folders.at(-1) !== folder) {
          this.unsaved = true;
        }
        const others = known?.folders.filter((other) => other !== folder) ?? [];
        // Set again at the end: the order is that of the last listing.
        this.skins.delete(key);
        this.skins.set(key, { id, name, folders: [...others, folder] });
      }
      if (held !== null) {
        for (const key of this.skins.keys()) if (!held.has(key)) this.takeAway(key, folder);
      }
    });
  }

  /** The skin `id` was deleted from `folder`. */
  deleted(folder: string, id: string): void {
    this.change(() => this.takeAway(foldName(id), folder));
  }

  /** All that was in the folder `from` is in `to` now. */
  moved(from: string, to: string): void {
    this.change(() => {
      for (const [key, { id, name, folders }] of this.skins) {
        if (!folders.includes(from)) continue;
        this.skins.set(key, {
          id,
          name,
          folders: [...folders.filter((f) => f !== from && f !== to), to],
        });
        this.unsaved = true;
      }
    });
  }

  /** The skin `id` as it was last listed; null when it never was, as far as is known. */
  get(id: string): RecordedSkin | null {
    return this.skins.get(foldName(id)) ?? null;
  }

  /** The skins known that are not among `listed`, the one listed last first. */
  unlisted(listed: Iterable<string>): { id: string; name: string; state: 'away' | 'gone' }[] {
    const keys = new Set([...listed].map(foldName));
    return [...this.skins]
      .filter(([key]) => !keys.has(key))
      .reverse()
      .map(([, skin]) => ({ id: skin.id, name: skin.name, state: isGone(skin) ? 'gone' : 'away' }));
  }

  /** Resolves once what was taken so far is written. */
  async saved(): Promise<void> {
    await this.loading;
    await this.saving;
  }

  private takeAway(key: string, folder: string): void {
    const skin = this.skins.get(key);
    if (skin === undefined || !skin.folders.includes(folder)) return;
    this.skins.set(key, { ...skin, folders: skin.folders.filter((other) => other !== folder) });
    this.unsaved = true;
  }

  /** Runs `change` after what earlier runs recorded is known, then saves. */
  private change(change: () => void): void {
    const run = (): void => {
      change();
      for (const key of this.skins.keys()) {
        if (this.skins.size <= MAX_SKINS) break;
        this.skins.delete(key);
      }
      if (this.unsaved) this.saving = this.saving.then(() => this.save());
    };
    if (this.loaded) run();
    else void this.load().then(run);
  }

  private async save(): Promise<void> {
    const { file, warn } = this.options;
    if (!this.unsaved || file === null) return;
    this.unsaved = false;
    const json = { format: RECORD_FORMAT, skins: Object.fromEntries(this.skins) };
    try {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFileAtomic(file, JSON.stringify(json));
    } catch (error) {
      warn('The names and folders of the skins could not be kept.', error);
    }
  }
}
