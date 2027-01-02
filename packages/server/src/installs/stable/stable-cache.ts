// The cache of a stable installation's index, so that a start need not parse `osu!.db` or read the
// folders again. It is checked field by field when read: anything unexpected throws it away.

import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { isMd5Hex, songOffsetOf } from '@ord/core';
import type { DifficultyInfo } from '@ord/core';
import { writeFileAtomic } from '../../fs/atomic-write.ts';
import { isFiniteNumber, isRecord } from '../../fs/json-guards.ts';
import type { StoredReplay } from '../../model/replays.ts';
import { isReplayId, storedReplayFromJson } from '../../model/replays.ts';
import type { BeatmapSetMeta } from '../../model/songs.ts';
import { difficultyFromJson } from '../../model/songs.ts';
import type { RecordedSkin } from '../../model/skin-record.ts';
import { isReplayRelPath } from './replay-paths.ts';

/** Bump whenever the shape or the meaning of the cache changes. */
const CACHE_FORMAT = 2;

export interface StableSet {
  /** The folder name as `osu!.db` gives it (relative to Songs; its case may differ on disk). */
  folder: string;
  meta: BeatmapSetMeta;
}

export interface StableSkin {
  /** The folder's name under `Skins`. */
  folder: string;
  /** The folder's modification time when it was read. */
  mtimeMs: number;
  /** The name in `skin.ini`, or the folder's name. */
  name: string;
  author: string;
}

/** A beatmap folder that `osu!.db` does not list, as it was scanned. */
export interface ScannedFolder {
  mtimeMs: number;
  /** Null when the folder has no osu!standard difficulty. */
  set: BeatmapSetMeta | null;
  /** True when the folder has `.osu` files only in sub-folders (not supported). */
  nested: boolean;
}

export interface CachedReplay {
  size: number;
  mtimeMs: number;
  /** Null for a replay of another game mode. */
  id: string | null;
  info: StoredReplay | null;
  /** True when the file is a replay of another game mode (and so has no id). */
  otherMode: boolean;
}

export interface StableCache {
  root: string;
  songsPath: string;
  /** The `osu!.db` the sets come from; null when they come from scanning every folder. */
  osuDb: { size: number; mtimeMs: number; version: number } | null;
  sets: StableSet[];
  /** See `onlineOffsetsFromOsuDb`. */
  onlineOffsets: Map<string, number>;
  skins: StableSkin[];
  /** By folder name under Songs. */
  songsScan: Map<string, ScannedFolder>;
  /** By `/`-separated path relative to the stable folder. */
  replays: Map<string, CachedReplay>;
}

export function stableCachePath(cacheDir: string): string {
  return path.join(cacheDir, 'local', 'stable-index.json');
}

function metaFromJson(value: unknown): BeatmapSetMeta | null {
  if (!isRecord(value)) return null;
  const { title, artist, creator, difficulties, dateAdded } = value;
  if (typeof title !== 'string' || typeof artist !== 'string' || typeof creator !== 'string') {
    return null;
  }
  if (dateAdded !== null && !isFiniteNumber(dateAdded)) return null;
  if (!Array.isArray(difficulties) || difficulties.length === 0) return null;
  const checked: DifficultyInfo[] = [];
  for (const entry of difficulties) {
    const difficulty = difficultyFromJson(entry, null);
    if (difficulty === null) return null;
    checked.push(difficulty);
  }
  return { title, artist, creator, difficulties: checked, dateAdded: dateAdded as number | null };
}

function setFromJson(value: unknown): StableSet | null {
  if (!isRecord(value) || typeof value.folder !== 'string') return null;
  const meta = metaFromJson(value.meta);
  return meta === null ? null : { folder: value.folder, meta };
}

function onlineOffsetFromJson(value: unknown): number | null {
  return songOffsetOf(value) || null;
}

function skinFromJson(value: unknown): StableSkin | null {
  if (!isRecord(value)) return null;
  const { folder, mtimeMs, name, author } = value;
  if (typeof folder !== 'string' || !isFiniteNumber(mtimeMs)) return null;
  if (typeof name !== 'string' || typeof author !== 'string') return null;
  return { folder, mtimeMs, name, author };
}

function scannedFromJson(value: unknown): ScannedFolder | null {
  if (!isRecord(value) || !isFiniteNumber(value.mtimeMs) || typeof value.nested !== 'boolean') {
    return null;
  }
  if (value.set === null) return { mtimeMs: value.mtimeMs, set: null, nested: value.nested };
  const set = metaFromJson(value.set);
  return set === null ? null : { mtimeMs: value.mtimeMs, set, nested: value.nested };
}

function replayFromJson(value: unknown): CachedReplay | null {
  if (!isRecord(value) || !isFiniteNumber(value.size) || !isFiniteNumber(value.mtimeMs)) {
    return null;
  }
  const { size, mtimeMs, id, otherMode } = value;
  if (typeof otherMode !== 'boolean') return null;
  // Only replays of other modes are cached without an id.
  if (id === null && value.info === null) {
    return otherMode ? { size, mtimeMs, id: null, info: null, otherMode } : null;
  }
  if (typeof id !== 'string' || !isReplayId(id) || otherMode) return null;
  const info = storedReplayFromJson(value.info);
  return info === null ? null : { size, mtimeMs, id, info, otherMode };
}

function osuDbFromJson(value: unknown): StableCache['osuDb'] | undefined {
  if (value === null) return null;
  if (!isRecord(value)) return undefined;
  const { size, mtimeMs, version } = value;
  if (![size, mtimeMs, version].every(isFiniteNumber)) return undefined;
  return { size: size as number, mtimeMs: mtimeMs as number, version: version as number };
}

/** Every item of `values` checked by `check`; null when any fails. */
function allOf<T>(values: unknown, check: (value: unknown) => T | null): T[] | null {
  if (!Array.isArray(values)) return null;
  const checked: T[] = [];
  for (const value of values) {
    const item = check(value);
    if (item === null) return null;
    checked.push(item);
  }
  return checked;
}

/** Every entry of the object `values` checked by `check`; null when any fails. */
function mapOf<T>(
  values: unknown,
  check: (value: unknown) => T | null,
  checkKey: (key: string) => boolean = () => true,
): Map<string, T> | null {
  if (!isRecord(values)) return null;
  const checked = new Map<string, T>();
  for (const [key, value] of Object.entries(values)) {
    if (!checkKey(key)) return null;
    const item = check(value);
    if (item === null) return null;
    checked.set(key, item);
  }
  return checked;
}

/** Checks parsed JSON; null when it is not a cache of this format. */
function stableCacheFromJson(value: unknown): StableCache | null {
  if (!isRecord(value) || value.format !== CACHE_FORMAT) return null;
  const { root, songsPath } = value;
  if (typeof root !== 'string' || typeof songsPath !== 'string') return null;
  const osuDb = osuDbFromJson(value.osuDb);
  const sets = allOf(value.sets, setFromJson);
  const onlineOffsets = mapOf(value.onlineOffsets, onlineOffsetFromJson, isMd5Hex);
  const skins = allOf(value.skins, skinFromJson);
  const songsScan = mapOf(value.songsScan, scannedFromJson);
  const replays = mapOf(value.replays, replayFromJson, isReplayRelPath);
  if (osuDb === undefined || !sets || !skins || !songsScan || !replays) return null;
  if (!onlineOffsets) return null;
  return { root, songsPath, osuDb, sets, onlineOffsets, skins, songsScan, replays };
}

async function readCacheFile(cacheDir: string): Promise<StableCache | null> {
  try {
    return stableCacheFromJson(JSON.parse(await readFile(stableCachePath(cacheDir), 'utf-8')));
  } catch {
    return null;
  }
}

/** The skins in the cache, by folder, whatever installation it is of. */
export async function cachedStableSkins(cacheDir: string): Promise<Map<string, RecordedSkin>> {
  const cache = await readCacheFile(cacheDir);
  return new Map(
    cache?.skins.map(({ folder, name }) => [folder, { name, folders: [cache.root] }] as const),
  );
}

/**
 * The cache of the installation at `root` with the Songs folder `songsPath`;
 * null when there is none, it cannot be read or parsed, it is of another
 * format, or it describes another folder.
 */
export async function readStableCache(
  cacheDir: string,
  root: string,
  songsPath: string,
): Promise<StableCache | null> {
  const cache = await readCacheFile(cacheDir);
  if (cache === null || cache.root !== root || cache.songsPath !== songsPath) return null;
  return cache;
}

/** Writes the cache (atomically: a crash never leaves half of one). */
export async function writeStableCache(cacheDir: string, cache: StableCache): Promise<void> {
  const target = stableCachePath(cacheDir);
  await mkdir(path.dirname(target), { recursive: true });
  const json = {
    format: CACHE_FORMAT,
    root: cache.root,
    songsPath: cache.songsPath,
    osuDb: cache.osuDb,
    sets: cache.sets,
    onlineOffsets: Object.fromEntries(cache.onlineOffsets),
    skins: cache.skins,
    songsScan: Object.fromEntries(cache.songsScan),
    replays: Object.fromEntries(cache.replays),
  };
  await writeFileAtomic(target, JSON.stringify(json));
}
