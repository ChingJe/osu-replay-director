import { createHash } from 'node:crypto';
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  BeatmapParseError,
  BeatmapTooLargeError,
  fileIndexKey,
  isMd5Hex,
  lastObjectEndTime,
  mainBpm,
  parseBeatmap,
} from '@ord/core';
import type { Beatmap, BeatmapSetInfo, DifficultyInfo, FileIndex } from '@ord/core';
import { OrdError } from '../errors.ts';
import { isAtomicTemporaryOf, writeFileAtomic } from '../fs/atomic-write.ts';
import { isFiniteNumber, isRecord, isString } from '../fs/json-guards.ts';
import { compareCodeUnits } from '../ordering.ts';
import { readFileWithin } from './capped-read.ts';
import { buildFileIndex, resolveInIndex } from './file-index.ts';
import { DUPLICATE_ID_MESSAGE, IdMap } from './id-map.ts';
import { MAX_BEATMAP_FILE_BYTES } from './limits.ts';

/** File in each set folder that caches the scan result. */
const META_FILENAME = 'meta.json';

/**
 * The library's own files in a set's folder, which are not the set's: `meta.json` and the
 * temporary files it is written through.
 */
export function isOwnFile(relativePath: string): boolean {
  return (
    fileIndexKey(relativePath) === fileIndexKey(META_FILENAME) ||
    isAtomicTemporaryOf(relativePath, META_FILENAME)
  );
}

/** Bump whenever the shape or the meaning of `meta.json` changes, to force a rescan. */
export const META_VERSION = 1;

/** Scan result of one beatmap set folder; the set id is the folder name and is not stored. */
export type BeatmapSetMeta = Omit<BeatmapSetInfo, 'id'>;

/** Everything kept in memory about one stored beatmap set. */
export interface StoredBeatmapSet {
  meta: BeatmapSetMeta;
  /** Files of the set folder, without `meta.json`. */
  files: FileIndex;
}

/** Start time of the last object, or its end time when that object is a spinner. */
function lastObjectTime(beatmap: Beatmap): number {
  let last = 0;
  for (const object of beatmap.hitObjects) {
    last = Math.max(last, object.kind === 'spinner' ? object.endTime : object.time);
  }
  return last;
}

/**
 * The main BPM (`DifficultyInfo.bpm`): the red lines up to the end of the last object, sliders'
 * ends included (lazer's `GetLastObjectTime`).
 */
function beatmapBpm(beatmap: Beatmap): number | null {
  let end: number;
  try {
    end = lastObjectEndTime(beatmap);
  } catch (error) {
    if (error instanceof BeatmapTooLargeError) throw error;
    // A beatmap the player cannot process either; its objects' start times are close enough.
    end = lastObjectTime(beatmap);
  }
  return mainBpm(
    beatmap.timingPoints.filter((point) => point.uninherited),
    end,
  );
}

function tooLargeBeatmap(): OrdError {
  return new OrdError('FILE_TOO_LARGE', 'A beatmap file is too large to be read.');
}

/**
 * Describes one `.osu` file; null when it cannot be parsed, is too large to be played or is not
 * an osu!standard beatmap.
 */
function describeDifficulty(
  filename: string,
  content: Uint8Array,
  files: FileIndex,
): DifficultyInfo | null {
  let beatmap: Beatmap;
  let bpm: number | null;
  try {
    beatmap = parseBeatmap(new TextDecoder('utf-8').decode(content), 'stable');
    if (beatmap.general.mode !== 0) return null;
    bpm = beatmapBpm(beatmap);
  } catch (err) {
    if (err instanceof BeatmapParseError || err instanceof BeatmapTooLargeError) return null;
    throw err;
  }

  return {
    filename,
    version: beatmap.metadata.version,
    title: beatmap.metadata.title,
    artist: beatmap.metadata.artist,
    creator: beatmap.metadata.creator,
    cs: beatmap.difficulty.circleSize,
    ar: beatmap.difficulty.approachRate,
    od: beatmap.difficulty.overallDifficulty,
    hp: beatmap.difficulty.hpDrainRate,
    lengthMs: lastObjectTime(beatmap),
    objectCount: beatmap.hitObjects.length,
    // Names in .osu files come from case-insensitive Windows; report the file that really exists.
    audio: resolveInIndex(files, beatmap.general.audioFilename),
    previewTime: beatmap.general.previewTime,
    background: beatmap.events.background
      ? resolveInIndex(files, beatmap.events.background.filename)
      : null,
    md5: createHash('md5').update(content).digest('hex'),
    bpm,
    // Computed in the background and added when the list is made.
    starRating: null,
  };
}

/**
 * Indexes a beatmap set folder (unless its index `files` is given) and parses
 * every top-level `.osu` file. Returns null when the folder has no
 * osu!standard difficulty.
 */
export async function scanBeatmapSet(
  dir: string,
  files?: FileIndex,
): Promise<StoredBeatmapSet | null> {
  files ??= await buildFileIndex(dir, isOwnFile);
  const osuFiles = Object.values(files)
    .filter((name) => !name.includes('/') && name.toLowerCase().endsWith('.osu'))
    .sort();

  const difficulties: DifficultyInfo[] = [];
  for (const filename of osuFiles) {
    let content: Uint8Array;
    try {
      content = await readFileWithin(
        path.join(dir, filename),
        MAX_BEATMAP_FILE_BYTES,
        tooLargeBeatmap,
      );
    } catch (error) {
      // A difficulty that is too large is as good as one that cannot be parsed: it is left out.
      if (error instanceof OrdError && error.code === 'FILE_TOO_LARGE') continue;
      throw error;
    }
    const difficulty = describeDifficulty(filename, content, files);
    if (difficulty) difficulties.push(difficulty);
  }

  const first = difficulties[0];
  if (!first) return null;
  return {
    meta: {
      title: first.title,
      artist: first.artist,
      creator: first.creator,
      difficulties,
      // The caller records when the set was added.
      dateAdded: null,
    },
    files,
  };
}

/**
 * Saves the set's `meta.json`. It is replaced in one step, so a crash while it is rewritten
 * (after an update of the stored format) never leaves a damaged file.
 */
export async function writeMeta(dir: string, meta: BeatmapSetMeta): Promise<void> {
  // The star rating is computed apart and added when the list is made, so it is not stored.
  const difficulties = meta.difficulties.map(({ starRating: _stars, ...rest }) => rest);
  const file = { metaVersion: META_VERSION, ...meta, difficulties };
  await writeFileAtomic(path.join(dir, META_FILENAME), JSON.stringify(file));
}

/**
 * A file path inside the set that the index knows (its actual spelling), or
 * null. Without an index (`actualPaths` null) any string passes.
 */
function isIndexedPathOrNull(
  value: unknown,
  actualPaths: ReadonlySet<string> | null,
): value is string | null {
  return value === null || (isString(value) && (actualPaths === null || actualPaths.has(value)));
}

/**
 * Rebuilds a difficulty from untrusted JSON, copying only the known fields.
 * Null when anything is missing, of the wrong type, or names a file that is
 * not in `actualPaths` (the folder's files; null to accept any name).
 */
export function difficultyFromJson(
  value: unknown,
  actualPaths: ReadonlySet<string> | null,
): DifficultyInfo | null {
  if (!isRecord(value)) return null;
  const {
    filename,
    version,
    title,
    artist,
    creator,
    cs,
    ar,
    od,
    hp,
    lengthMs,
    objectCount,
    audio,
    previewTime,
    background,
    md5,
    bpm,
  } = value;
  if (!isString(filename) || !isIndexedPathOrNull(filename, actualPaths)) return null;
  if (![version, title, artist, creator].every(isString)) return null;
  if (![cs, ar, od, hp, lengthMs, objectCount, previewTime].every(isFiniteNumber)) return null;
  if (!isIndexedPathOrNull(audio, actualPaths) || !isIndexedPathOrNull(background, actualPaths))
    return null;
  if (!isMd5Hex(md5)) return null;
  if (bpm !== null && !isFiniteNumber(bpm)) return null;
  return {
    filename,
    version: version as string,
    title: title as string,
    artist: artist as string,
    creator: creator as string,
    cs: cs as number,
    ar: ar as number,
    od: od as number,
    hp: hp as number,
    lengthMs: lengthMs as number,
    objectCount: objectCount as number,
    audio,
    previewTime: previewTime as number,
    background,
    md5,
    bpm,
    // Not stored: the star rating is computed apart and added when the list is made.
    starRating: null,
  };
}

/**
 * Reads `meta.json` of the set folder `dir` whose files are `files`. Returns
 * null, so that the set is rescanned, when the file is missing, unreadable,
 * not valid JSON, of another version, not shaped like a scan result, or
 * refers to files that are no longer there. Only known fields are kept.
 */
async function readMeta(dir: string, files: FileIndex): Promise<BeatmapSetMeta | null> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(path.join(dir, META_FILENAME), 'utf-8'));
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.metaVersion !== META_VERSION) return null;
  const { title, artist, creator, difficulties, dateAdded } = parsed;
  if (!isString(title) || !isString(artist) || !isString(creator)) return null;
  if (dateAdded !== null && !isFiniteNumber(dateAdded)) return null;
  if (!Array.isArray(difficulties) || difficulties.length === 0) return null;

  const actualPaths = new Set(Object.values(files));
  const checked: DifficultyInfo[] = [];
  for (const entry of difficulties) {
    const difficulty = difficultyFromJson(entry, actualPaths);
    if (!difficulty) return null;
    checked.push(difficulty);
  }
  return { title, artist, creator, difficulties: checked, dateAdded: dateAdded as number | null };
}

/**
 * When the set in `dir` was imported, for a set whose `meta.json` is rescanned: the date an
 * `meta.json` recorded (even one of another `metaVersion`, which is why it is rescanned), else
 * the folder's modification time (the import moved the folder into place just after writing it). Read before anything is written there.
 */
async function importDate(dir: string): Promise<number | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path.join(dir, META_FILENAME), 'utf-8'));
    if (isRecord(parsed) && isFiniteNumber(parsed.dateAdded)) return parsed.dateAdded;
  } catch {}
  try {
    return (await stat(dir)).mtimeMs;
  } catch {
    return null;
  }
}

/** Something that went wrong with one set folder while loading the library. */
export interface SetLoadProblem {
  setId: string;
  /**
   * `'skipped'`: the folder could not be read and the set is not available.
   * `'not-saved'`: the set was rescanned and is available, but `meta.json`
   * could not be written, so the rescan happens again on the next start.
   */
  kind: 'skipped' | 'not-saved';
  error: unknown;
}

/**
 * In-memory index of the imported beatmap sets, backed by
 * `songs/<setId>/meta.json`. Set ids are case-insensitive (see {@link IdMap}).
 */
export class SongLibrary {
  private sets = new IdMap<StoredBeatmapSet>();
  private readonly songsDir: string;

  constructor(songsDir: string) {
    this.songsDir = songsDir;
  }

  /**
   * Loads every set folder, using `meta.json` when it is valid and rescanning
   * (and rewriting it) otherwise.
   *
   * One bad folder never keeps the others from loading: a set that cannot be
   * read is left out, and a rescanned set whose `meta.json` cannot be written
   * is served from memory. Both are reported in the returned list. Folders
   * without any osu!standard difficulty are left out silently. Of folders
   * whose names differ only in case (possible on case-sensitive file
   * systems), the first in sort order is used and the others are reported.
   */
  async load(): Promise<SetLoadProblem[]> {
    // Read into a new map, which then replaces the old one: until then, the old one is listed.
    const sets = new IdMap<StoredBeatmapSet>();
    const problems: SetLoadProblem[] = [];
    const entries = await readdir(this.songsDir, { withFileTypes: true });
    entries.sort((a, b) => compareCodeUnits(a.name, b.name));
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const setId = entry.name;
      if (sets.has(setId)) {
        problems.push({ setId, kind: 'skipped', error: new Error(DUPLICATE_ID_MESSAGE) });
        continue;
      }
      const dir = path.join(this.songsDir, setId);
      let stored: StoredBeatmapSet | null;
      let rescanned = false;
      try {
        // Left by a crash while meta.json was saved. Loading comes before any save, so none of
        // these is being written now.
        for (const name of await readdir(dir)) {
          if (isAtomicTemporaryOf(name, META_FILENAME))
            await rm(path.join(dir, name), { force: true });
        }
        const files = await buildFileIndex(dir, isOwnFile);
        const meta = await readMeta(dir, files);
        if (meta) {
          stored = { meta, files };
        } else {
          const dateAdded = await importDate(dir);
          stored = await scanBeatmapSet(dir);
          if (stored) stored.meta.dateAdded = dateAdded;
          rescanned = true;
        }
      } catch (error) {
        problems.push({ setId, kind: 'skipped', error });
        continue;
      }
      if (!stored) continue;
      sets.set(setId, stored);
      if (!rescanned) continue;
      try {
        await writeMeta(dir, stored.meta);
      } catch (error) {
        problems.push({ setId, kind: 'not-saved', error });
      }
    }
    this.sets = sets;
    return problems;
  }

  list(): BeatmapSetInfo[] {
    return [...this.sets]
      .map(([id, { meta }]) => ({ id, ...meta }))
      .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  }

  /** The set stored under `setId` (in any case), with the id spelt as stored. */
  get(setId: string): { id: string; value: StoredBeatmapSet } | undefined {
    return this.sets.entry(setId);
  }

  set(setId: string, stored: StoredBeatmapSet): void {
    this.sets.set(setId, stored);
  }

  /** The folder of the set stored under `setId` (in any case); null when there is none. */
  folder(setId: string): string | null {
    const entry = this.sets.entry(setId);
    return entry ? path.join(this.songsDir, entry.id) : null;
  }

  /** Forgets the set `setId` (its folder is gone). */
  remove(setId: string): void {
    this.sets.delete(setId);
  }
}
