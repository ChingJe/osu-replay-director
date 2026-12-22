/**
 * The skins an installation listed, in this run and earlier ones, each with its name and the
 * folder it was last listed in. A lost record only makes a skin unknown.
 */

import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { foldName } from '@ord/core';
import type { SkinInfo } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { isRecord, isString } from '../fs/json-guards.ts';
import type { SourceAdapter } from './source-adapter.ts';

/** Bump whenever the shape or the meaning of the file changes. */
const RECORD_FORMAT = 1;

/** The skins listed longest ago are forgotten beyond this many. */
const MAX_SKINS = 10_000;

export interface RecordedSkin {
  readonly name: string;
  /** The installation's folder, as it was found. */
  readonly folder: string;
}

function skinRecordPath(cacheDir: string, source: string): string {
  return path.join(cacheDir, 'local', `${source}-skins.json`);
}

function recordFromJson(value: unknown): Map<string, RecordedSkin> | null {
  if (!isRecord(value) || value.format !== RECORD_FORMAT || !isRecord(value.folders)) return null;
  const skins = new Map<string, RecordedSkin>();
  for (const [folder, names] of Object.entries(value.folders)) {
    if (!isRecord(names)) return null;
    for (const [id, name] of Object.entries(names)) {
      if (!isString(name)) return null;
      skins.set(id, { name, folder });
    }
  }
  return skins;
}

export class SkinRecord {
  private readonly skins = new Map<string, RecordedSkin>();
  private readonly adapter: SourceAdapter;
  private readonly file: string;
  private readonly warn: (message: string, error?: unknown) => void;
  private loading: Promise<void> | null = null;
  private saving: Promise<void> = Promise.resolve();
  private unsaved = false;

  constructor(
    adapter: SourceAdapter,
    cacheDir: string,
    warn: (message: string, error?: unknown) => void,
  ) {
    this.adapter = adapter;
    this.file = skinRecordPath(cacheDir, adapter.source);
    this.warn = warn;
  }

  /** Reads what earlier runs recorded, once; it never rejects. */
  load(): Promise<void> {
    this.loading ??= this.read();
    return this.loading;
  }

  private async read(): Promise<void> {
    let earlier: ReadonlyMap<string, RecordedSkin> | null = null;
    try {
      earlier = recordFromJson(JSON.parse(await readFile(this.file, 'utf-8')));
    } catch {}
    // A version without the record left the index of the installation it read last.
    if (earlier === null) {
      earlier = await this.adapter.cachedSkins();
      this.unsaved = earlier.size > 0;
    }
    for (const [id, skin] of earlier) {
      const key = foldName(id);
      if (!this.skins.has(key)) this.skins.set(key, skin);
    }
  }

  /** Takes the skins listed in the installation at `folder`. */
  remember(folder: string, listed: readonly SkinInfo[]): void {
    const prefix = `${this.adapter.source}:`;
    for (const { id, name } of listed) {
      const key = foldName(id.slice(prefix.length));
      const known = this.skins.get(key);
      if (known?.name !== name || known.folder !== folder) this.unsaved = true;
      this.skins.delete(key);
      this.skins.set(key, { name, folder });
    }
    for (const key of this.skins.keys()) {
      if (this.skins.size <= MAX_SKINS) break;
      this.skins.delete(key);
    }
    if (this.unsaved) this.saving = this.saving.then(() => this.save());
  }

  /** The skin `id` as it was last listed; null when it never was, as far as is known. */
  get(id: string): RecordedSkin | null {
    return this.skins.get(foldName(id)) ?? null;
  }

  /** Resolves once what was remembered is written. */
  saved(): Promise<void> {
    return this.saving;
  }

  private async save(): Promise<void> {
    await this.load();
    if (!this.unsaved) return;
    this.unsaved = false;
    const folders = new Map<string, [string, string][]>();
    for (const [id, { name, folder }] of this.skins) {
      const names = folders.get(folder);
      if (names === undefined) folders.set(folder, [[id, name]]);
      else names.push([id, name]);
    }
    const json = {
      format: RECORD_FORMAT,
      folders: Object.fromEntries(
        [...folders].map(([folder, names]) => [folder, Object.fromEntries(names)]),
      ),
    };
    try {
      await mkdir(path.dirname(this.file), { recursive: true });
      await writeFileAtomic(this.file, JSON.stringify(json));
    } catch (error) {
      this.warn(`The names of the osu! ${this.adapter.source} skins could not be kept.`, error);
    }
  }
}
