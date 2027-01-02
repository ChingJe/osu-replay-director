// osu!lazer's library as the helper describes it in `lazer-index.ndjson`, ready to list and to look
// files up in: a file of an item is found through the item's own list of names and hashes.

import { createReadStream } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileIndexKey, formatLibraryId, isMd5Hex, isSafeSegment, songOffsetOf } from '@ord/core';
import type { BeatmapSetInfo, DifficultyInfo, FileIndex, ReplayInfo, SkinInfo } from '@ord/core';
import { isFiniteNumber, isRecord, isString } from '../../fs/json-guards.ts';
import type { StoredReplay } from '../../model/replays.ts';
import type { BeatmapSetMeta } from '../../model/songs.ts';
import { compareCodeUnits } from '../../ordering.ts';

/** The index format this version reads (`header.format`). */
const INDEX_FORMAT = 2;

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** True for a file hash as lazer names its files: 64 lower-case hexadecimal digits. */
export function isSha256Hex(value: string): boolean {
  return SHA256_HEX.test(value);
}

/** Where lazer keeps the file with the hash `hash`: `files/<h>/<hh>/<hash>` in its data folder. */
export function lazerFilePath(root: string, hash: string): string {
  return path.join(root, 'files', hash.slice(0, 1), hash.slice(0, 2), hash);
}

/** An item's files: index key of the name → the name as lazer has it, and the content's hash. */
type NamedFiles = Map<string, { name: string; hash: string }>;

interface LazerSet {
  meta: BeatmapSetMeta;
  files: NamedFiles;
  /** In milliseconds, as the osu! website set it; 0 without one. */
  onlineOffsetMs: number;
}

interface LazerSkin {
  name: string;
  author: string;
  files: NamedFiles;
}

export interface LazerScore {
  /** The replay file's SHA-256. */
  hash: string;
  /** Its name in lazer (often `<beatmap MD5>-<time>.osr` for scores imported from stable). */
  fileName: string;
  /** The MD5 of the linked beatmap, when lazer knows it. */
  beatmapMd5: string | null;
}

export interface LazerIndexContents {
  helperVersion: string;
  sets: Map<string, LazerSet>;
  skins: Map<string, LazerSkin>;
  /** The skins left out for another reason than lazer deleting them. */
  unusableSkins: Set<string>;
  /** One per replay file (several scores sharing a file count once). */
  scores: LazerScore[];
  /** Lines that were not understood and left out. */
  skippedLines: number;
}

/**
 * @internal Exported for tests. The index file is not one this version can read; it should be
 * written again.
 */
export class LazerIndexFormatError extends Error {}

/** The files of an item whose names can be served: every `/`-separated part is a plain name. */
function namedFiles(value: unknown): NamedFiles | null {
  if (!Array.isArray(value)) return null;
  const files: NamedFiles = new Map();
  for (const item of value) {
    if (!Array.isArray(item) || item.length !== 2) return null;
    const [name, hash] = item as unknown[];
    if (!isString(name) || !isString(hash)) return null;
    if (!isSha256Hex(hash) || !name.split('/').every(isSafeSegment)) continue;
    const key = fileIndexKey(name);
    // The first of names that differ only in case wins, as in a folder's index.
    if (!files.has(key)) files.set(key, { name, hash });
  }
  return files;
}

/** The name of `name` as the set has it (matched case-insensitively), or null when it has none. */
function actualName(files: NamedFiles, name: unknown): string | null {
  if (!isString(name) || name === '') return null;
  return files.get(fileIndexKey(name))?.name ?? null;
}

const NUMBER_FIELDS = ['cs', 'ar', 'od', 'hp', 'lengthMs', 'objectCount', 'previewTime'] as const;

/** A difficulty of osu!standard whose `.osu` file is there; null for anything else. */
function difficultyOf(value: unknown, files: NamedFiles): DifficultyInfo | null {
  if (!isRecord(value) || value.ruleset !== 'osu') return null;
  const { osuFile } = value;
  const md5 = isString(value.md5) ? value.md5.toLowerCase() : null;
  if (!isString(osuFile) || !isMd5Hex(md5)) return null;
  const filename = actualName(files, osuFile);
  if (filename === null || !NUMBER_FIELDS.every((field) => isFiniteNumber(value[field]))) {
    return null;
  }
  const text = (field: string, fallback?: string): string => {
    const first = value[field];
    if (isString(first) && first !== '') return first;
    const second = fallback === undefined ? undefined : value[fallback];
    return isString(second) ? second : '';
  };
  const number = (field: (typeof NUMBER_FIELDS)[number]): number => value[field] as number;
  return {
    filename,
    version: text('difficultyName'),
    title: text('title', 'titleUnicode'),
    artist: text('artist', 'artistUnicode'),
    creator: text('creator'),
    cs: number('cs'),
    ar: number('ar'),
    od: number('od'),
    hp: number('hp'),
    lengthMs: Math.round(number('lengthMs')),
    objectCount: number('objectCount'),
    audio: actualName(files, value.audioFile),
    previewTime: number('previewTime'),
    background: actualName(files, value.backgroundFile),
    md5,
    bpm: bpmOf(value.bpm),
    // Computed in the background and added when the list is made.
    starRating: null,
  };
}

/**
 * lazer's `BPM` (60000 over the most common beat length, as `DifficultyInfo.bpm` is defined),
 * rounded to 2 decimals; null when it is not a positive number (lazer stores 0 or infinity
 * for beatmaps without a usable timing point).
 */
function bpmOf(value: unknown): number | null {
  if (!isFiniteNumber(value) || value <= 0) return null;
  return Math.round(value * 100) / 100;
}

/** A set that is not being deleted and has an osu!standard difficulty; null otherwise. */
function setOf(value: Record<string, unknown>): LazerSet | null {
  if (value.deletePending === true || !Array.isArray(value.beatmaps)) return null;
  const files = namedFiles(value.files);
  if (files === null) return null;
  const difficulties = value.beatmaps
    .map((beatmap) => difficultyOf(beatmap, files))
    .filter((difficulty) => difficulty !== null)
    .sort((a, b) => compareCodeUnits(a.filename, b.filename));
  const first = difficulties[0];
  if (first === undefined) return null;
  // Like every other set: named after its first difficulty in file name order.
  return {
    meta: {
      title: first.title,
      artist: first.artist,
      creator: first.creator,
      difficulties,
      // A date of 0 or less is a set without one (lazer's default value).
      dateAdded: isFiniteNumber(value.dateAdded) && value.dateAdded > 0 ? value.dateAdded : null,
    },
    files,
    onlineOffsetMs: songOffsetOf(value.onlineOffsetMs),
  };
}

/**
 * A skin made of files (lazer's own built-in skins have none, and cannot be
 * drawn from files) that is not being deleted; null otherwise.
 */
function skinOf(value: Record<string, unknown>): LazerSkin | null {
  if (value.deletePending === true || !isString(value.name)) return null;
  const files = namedFiles(value.files);
  if (files === null || files.size === 0) return null;
  return { name: value.name, author: isString(value.creator) ? value.creator : '', files };
}

/** A score of osu!standard, not being deleted, with a replay file; null otherwise. */
function scoreOf(value: Record<string, unknown>): LazerScore | null {
  if (value.ruleset !== 'osu' || value.deletePending === true || !Array.isArray(value.files)) {
    return null;
  }
  for (const item of value.files) {
    if (!Array.isArray(item) || item.length !== 2) continue;
    const [name, hash] = item as unknown[];
    if (!isString(name) || !isString(hash) || !isSha256Hex(hash)) continue;
    if (!name.toLowerCase().endsWith('.osr')) continue;
    const md5 = isString(value.beatmapMd5) ? value.beatmapMd5.toLowerCase() : null;
    return {
      hash,
      fileName: name.split('/').pop() ?? name,
      beatmapMd5: isMd5Hex(md5) ? md5 : null,
    };
  }
  return null;
}

/**
 * Reads the index file at `file`, line by line, leaving out entries that are malformed (counted in
 * `skippedLines`), being deleted, of other game modes or without files. Throws
 * {@link LazerIndexFormatError} when the file does not start with a header of the known format.
 */
export async function readLazerIndexFile(
  file: string,
  signal?: AbortSignal,
): Promise<LazerIndexContents> {
  const contents: LazerIndexContents = {
    helperVersion: '',
    sets: new Map(),
    skins: new Map(),
    unusableSkins: new Set(),
    scores: [],
    skippedLines: 0,
  };
  const scoreHashes = new Set<string>();
  const lines = createInterface({
    input: createReadStream(file, { encoding: 'utf-8' }),
    crlfDelay: Number.POSITIVE_INFINITY,
  });
  let first = true;
  try {
    for await (const line of lines) {
      signal?.throwIfAborted();
      if (line.trim() === '') continue;
      let value: unknown;
      try {
        value = JSON.parse(line);
      } catch {
        value = null;
      }
      if (first) {
        first = false;
        if (!isRecord(value) || value.type !== 'header' || value.format !== INDEX_FORMAT) {
          throw new LazerIndexFormatError('The lazer index has no header of a known format.');
        }
        contents.helperVersion = isString(value.helperVersion) ? value.helperVersion : '';
        continue;
      }
      if (!isRecord(value) || !isString(value.id)) {
        contents.skippedLines++;
        continue;
      }
      const id = value.id.toLowerCase();
      if (value.type === 'set') {
        const set = setOf(value);
        if (set !== null) contents.sets.set(id, set);
      } else if (value.type === 'skin') {
        const skin = skinOf(value);
        if (skin !== null) contents.skins.set(id, skin);
        else if (value.deletePending !== true) contents.unusableSkins.add(id);
      } else if (value.type === 'score') {
        const score = scoreOf(value);
        if (score !== null && !scoreHashes.has(score.hash)) {
          scoreHashes.add(score.hash);
          contents.scores.push(score);
        }
      } else {
        contents.skippedLines++;
      }
    }
  } finally {
    lines.close();
  }
  if (first) throw new LazerIndexFormatError('The lazer index is empty.');
  return contents;
}

function lazerId(id: string): string {
  return formatLibraryId({ source: 'lazer', id });
}

function fileIndexOf(files: NamedFiles): FileIndex {
  const index = Object.create(null) as FileIndex;
  for (const [key, { name }] of files) index[key] = name;
  return index;
}

/**
 * What lazer holds, ready to list and to look up. Ids passed in are the part
 * of a library id after `lazer:` (lower-case GUIDs for sets and skins, a
 * replay's id); ids handed out are whole library ids.
 */
export class LazerIndex {
  readonly root: string;
  private readonly sets: ReadonlyMap<string, LazerSet>;
  private readonly skins: ReadonlyMap<string, LazerSkin>;
  readonly heldSkins: ReadonlySet<string> | null;
  /** The online offsets by difficulty MD5; a difficulty without one is not in it. */
  readonly onlineOffsets: ReadonlyMap<string, number>;
  /** By replay id: the file's hash and its header. */
  private readonly replays: ReadonlyMap<string, { hash: string; info: StoredReplay }>;

  constructor(
    root: string,
    contents: Pick<LazerIndexContents, 'sets' | 'skins' | 'unusableSkins' | 'skippedLines'>,
    replays: ReadonlyMap<string, { hash: string; info: StoredReplay }>,
  ) {
    this.root = root;
    this.sets = contents.sets;
    this.skins = contents.skins;
    const offsets = new Map<string, number>();
    for (const { meta, onlineOffsetMs } of contents.sets.values()) {
      if (onlineOffsetMs === 0) continue;
      for (const { md5 } of meta.difficulties) offsets.set(md5, onlineOffsetMs);
    }
    this.onlineOffsets = offsets;
    // A line that was not understood could be any skin.
    this.heldSkins =
      contents.skippedLines > 0
        ? null
        : new Set([...contents.skins.keys(), ...contents.unusableSkins]);
    this.replays = replays;
  }

  get counts(): { beatmapSets: number; skins: number; replays: number } {
    return { beatmapSets: this.sets.size, skins: this.skins.size, replays: this.replays.size };
  }

  listBeatmapSets(): BeatmapSetInfo[] {
    return [...this.sets].map(([id, set]) => ({ id: lazerId(id), ...set.meta }));
  }

  /** Sorted by name, then id. */
  listSkins(): SkinInfo[] {
    return [...this.skins]
      .map(([id, skin]) => ({
        id: lazerId(id),
        name: skin.name,
        author: skin.author,
        builtin: false,
        readOnly: true,
      }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  /** Newest first; only those of the difficulty with MD5 `beatmapMd5` when it is given. */
  listReplays(beatmapMd5?: string): ReplayInfo[] {
    return [...this.replays]
      .filter(([, replay]) => beatmapMd5 === undefined || replay.info.beatmapMd5 === beatmapMd5)
      .map(([id, replay]) => ({ id: lazerId(id), ...replay.info }))
      .sort((a, b) => b.timestamp - a.timestamp || compareCodeUnits(a.id, b.id));
  }

  /** The file index of the set `id`; null when there is no such set. */
  beatmapSetFiles(id: string): FileIndex | null {
    const set = this.sets.get(id.toLowerCase());
    return set ? fileIndexOf(set.files) : null;
  }

  difficultyMd5s(id: string): string[] {
    return this.sets.get(id.toLowerCase())?.meta.difficulties.map(({ md5 }) => md5) ?? [];
  }

  /** The file index of the skin `id`; null when there is no such skin. */
  skinFiles(id: string): FileIndex | null {
    const skin = this.skins.get(id.toLowerCase());
    return skin ? fileIndexOf(skin.files) : null;
  }

  /** The hash of the file `name` (any case) of the set or skin `id`; null when there is none. */
  fileHash(kind: 'songs' | 'skins', id: string, name: string): string | null {
    const item = (kind === 'songs' ? this.sets : this.skins).get(id.toLowerCase());
    return item?.files.get(fileIndexKey(name))?.hash ?? null;
  }

  /** The hash of the replay `id`'s file; null when there is no such replay. */
  replayHash(id: string): string | null {
    return this.replays.get(id)?.hash ?? null;
  }
}
