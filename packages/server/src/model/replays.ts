/**
 * The imported replays. Each one is stored as it was imported, in
 * `replays/<id>.osr`, where the id is derived from the file's contents, so
 * importing the same replay twice keeps one copy. `replays/index.json` holds
 * what the header of every stored replay says, so that the library can list
 * them without parsing every file on each start; it is rebuilt from the
 * files whenever it is missing, unreadable, of another version or out of
 * step with the folder.
 *
 * The name of the file a replay was imported from is kept only in the index.
 * A rebuild takes it from the old index when that still names the replay
 * (whatever its version or other fields), and otherwise falls back to the
 * stored file's name: a lost index loses the original names, which are only
 * shown, never used to find anything.
 */

import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import {
  isMd5Hex,
  isReplayGrade,
  isSettingValue,
  readOsrHeader,
  replayContinuesAfterFail,
} from '@ord/core';
import type {
  AppliedMod,
  ModSettingValue,
  ReplayCounts,
  ReplayHeader,
  ReplayInfo,
} from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { readReplayFile } from './replay-file.ts';
import { isFiniteNumber, isRecord } from '../fs/json-guards.ts';
import { lazerAccuracy, lazerRank } from './lazer-score.ts';
import { compareCodeUnits } from '../ordering.ts';

/** The index file inside the replays folder. */
const INDEX_FILENAME = 'index.json';

/** Bump whenever the shape or the meaning of the index changes, to force a rebuild. */
export const REPLAY_INDEX_VERSION = 1;

/** Length of a replay id in hexadecimal digits (128 bits of a SHA-256). */
const ID_LENGTH = 32;
const REPLAY_ID = new RegExp(`^[0-9a-f]{${ID_LENGTH}}$`);
const REPLAY_FILE = new RegExp(`^([0-9a-f]{${ID_LENGTH}})\\.osr$`);

/** What the library keeps about one replay; its id is not part of it. */
export type StoredReplay = Omit<ReplayInfo, 'id'>;

interface IndexFile {
  indexVersion: number;
  replays: ({ id: string } & StoredReplay)[];
}

/** The id of the replay stored from `bytes`: the start of their SHA-256, lower-case hex. */
export function replayIdOf(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex').slice(0, ID_LENGTH);
}

/** True for a string shaped like an id made by {@link replayIdOf}. */
export function isReplayId(value: string): boolean {
  return REPLAY_ID.test(value);
}

/** The file name a replay is stored under. */
export function replayFileName(id: string): string {
  return `${id}.osr`;
}

/**
 * What the library keeps of a parsed replay. A beatmap MD5 that is not 32
 * hexadecimal digits cannot match any difficulty and is kept as null.
 */
export function describeReplay(replay: ReplayHeader, fileName: string): StoredReplay {
  const md5 = replay.beatmapMd5?.toLowerCase() ?? null;
  const stored: StoredReplay = {
    fileName,
    beatmapMd5: isMd5Hex(md5) ? md5 : null,
    playerName: replay.playerName,
    client: replay.client,
    version: replay.version,
    mods: replay.mods.map((mod) =>
      mod.settings ? { acronym: mod.acronym, settings: { ...mod.settings } } : { ...mod },
    ),
    timestamp: replay.timestamp,
    counts: { ...replay.counts },
    score: replay.score,
    maxCombo: replay.maxCombo,
    perfect: replay.perfect,
  };
  if (replay.lazer !== null) {
    const rank = lazerRank(replay.lazer);
    const accuracy = lazerAccuracy(replay.lazer);
    if (rank !== undefined) stored.rank = rank;
    if (accuracy !== undefined) stored.accuracy = accuracy;
    if (replayContinuesAfterFail(replay)) stored.continuedAfterFail = true;
  }
  return stored;
}

function isStringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function modFromJson(value: unknown): AppliedMod | null {
  if (!isRecord(value) || typeof value.acronym !== 'string') return null;
  if (value.settings === undefined) return { acronym: value.acronym };
  if (!isRecord(value.settings)) return null;
  const settings: Record<string, ModSettingValue> = {};
  for (const [key, setting] of Object.entries(value.settings)) {
    if (!isSettingValue(setting)) return null;
    settings[key] = setting;
  }
  return { acronym: value.acronym, settings };
}

const COUNT_KEYS = ['n300', 'n100', 'n50', 'geki', 'katu', 'miss'] as const;

function countsFromJson(value: unknown): ReplayCounts | null {
  if (!isRecord(value)) return null;
  const counts: Partial<Record<(typeof COUNT_KEYS)[number], number>> = {};
  for (const key of COUNT_KEYS) {
    const count = value[key];
    if (!isFiniteNumber(count)) return null;
    counts[key] = count;
  }
  return counts as ReplayCounts;
}

/** Rebuilds what is kept of a replay from untrusted JSON, copying only the known fields; null when malformed. */
export function storedReplayFromJson(value: unknown): StoredReplay | null {
  if (!isRecord(value)) return null;
  const { fileName, beatmapMd5, playerName, client, version, mods, timestamp } = value;
  const { score, maxCombo, perfect } = value;
  if (typeof fileName !== 'string') return null;
  const md5 = beatmapMd5 === null || isMd5Hex(beatmapMd5) ? beatmapMd5 : undefined;
  if (md5 === undefined) return null;
  if (!isStringOrNull(playerName) || (client !== 'stable' && client !== 'lazer')) return null;
  if (![version, timestamp, score, maxCombo].every(isFiniteNumber)) return null;
  if (typeof perfect !== 'boolean' || !Array.isArray(mods)) return null;
  const checkedMods = mods.map(modFromJson);
  if (checkedMods.some((mod) => mod === null)) return null;
  const counts = countsFromJson(value.counts);
  if (counts === null) return null;
  const apiScoreId = apiScoreIdFromJson(value.apiScoreId);
  if (apiScoreId === null) return null;
  const { rank, accuracy, continuedAfterFail } = value;
  if (continuedAfterFail !== undefined && continuedAfterFail !== true) return null;
  if (rank !== undefined && !isReplayGrade(rank)) return null;
  if (accuracy !== undefined && !(isFiniteNumber(accuracy) && accuracy >= 0 && accuracy <= 1)) {
    return null;
  }
  const stored: StoredReplay = {
    fileName,
    beatmapMd5: md5,
    playerName,
    client,
    version: version as number,
    mods: checkedMods as AppliedMod[],
    timestamp: timestamp as number,
    counts,
    score: score as number,
    maxCombo: maxCombo as number,
    perfect,
  };
  if (rank !== undefined) stored.rank = rank;
  if (accuracy !== undefined) stored.accuracy = accuracy as number;
  if (continuedAfterFail === true) stored.continuedAfterFail = true;
  if (apiScoreId !== undefined) stored.apiScoreId = apiScoreId;
  return stored;
}

/** A stored `apiScoreId`: undefined when absent, null when malformed. */
function apiScoreIdFromJson(value: unknown): number | undefined | null {
  if (value === undefined) return undefined;
  return Number.isSafeInteger(value) && (value as number) > 0 ? (value as number) : null;
}

/** Rebuilds an index entry from untrusted JSON, copying only the known fields; null when malformed. */
function entryFromJson(value: unknown): { id: string; stored: StoredReplay } | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !isReplayId(value.id)) return null;
  const stored = storedReplayFromJson(value);
  return stored === null ? null : { id: value.id, stored };
}

/** What a rebuild takes from an old index. */
interface RebuildHints {
  fileName: string;
  apiScoreId?: number;
}

/** What the index file says, as far as it can be trusted. */
interface IndexContents {
  /** Its entries; null when it is missing, unreadable, of another version or has a malformed entry. */
  entries: Map<string, StoredReplay> | null;
  /** What it says of each replay beyond the file, read from any index that lists them, for a rebuild. */
  hints: Map<string, RebuildHints>;
}

/**
 * What an index of any version says that only it knows of the replays it lists: the names of
 * the files they were imported from, and the scores they were downloaded for.
 */
function rebuildHintsOf(parsed: unknown): Map<string, RebuildHints> {
  const hints = new Map<string, RebuildHints>();
  if (!isRecord(parsed) || !Array.isArray(parsed.replays)) return hints;
  for (const value of parsed.replays) {
    if (!isRecord(value)) continue;
    const { id, fileName } = value;
    if (typeof id === 'string' && isReplayId(id) && typeof fileName === 'string') {
      const apiScoreId = apiScoreIdFromJson(value.apiScoreId);
      hints.set(id, typeof apiScoreId === 'number' ? { fileName, apiScoreId } : { fileName });
    }
  }
  return hints;
}

/** Reads the index file in `dir`. */
async function readIndex(dir: string): Promise<IndexContents> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(path.join(dir, INDEX_FILENAME), 'utf-8'));
  } catch {
    return { entries: null, hints: new Map() };
  }
  const hints = rebuildHintsOf(parsed);
  if (!isRecord(parsed) || parsed.indexVersion !== REPLAY_INDEX_VERSION) {
    return { entries: null, hints };
  }
  if (!Array.isArray(parsed.replays)) return { entries: null, hints };
  const entries = new Map<string, StoredReplay>();
  for (const value of parsed.replays) {
    const entry = entryFromJson(value);
    // One bad entry makes the whole index suspect: rebuild it from the files.
    if (entry === null) return { entries: null, hints };
    entries.set(entry.id, entry.stored);
  }
  return { entries, hints };
}

/** Something that went wrong while loading the replays. */
export interface ReplayLoadProblem {
  /**
   * `'skipped'`: the file `fileName` could not be read or parsed and is not
   * listed. `'not-saved'`: the index was rebuilt but could not be written, so
   * it is rebuilt again on the next start.
   */
  kind: 'skipped' | 'not-saved';
  fileName?: string;
  error: unknown;
}

/** Newest first; replays set at the same moment in id order. */
function byNewest(a: [string, StoredReplay], b: [string, StoredReplay]): number {
  return b[1].timestamp - a[1].timestamp || compareCodeUnits(a[0], b[0]);
}

/**
 * In-memory index of the imported replays, backed by the replays folder.
 * Only one process may change the folder at a time (see `openLibrary`), and
 * changes are made one at a time (the importer serialises them).
 */
export class ReplayLibrary {
  private replays = new Map<string, StoredReplay>();
  private readonly dir: string;
  private readonly maxBytes: number;

  /** `maxBytes`: stored files larger than this are left out when the index is rebuilt. */
  constructor(dir: string, maxBytes: number) {
    this.dir = dir;
    this.maxBytes = maxBytes;
  }

  /**
   * Loads the index, checked against the `<id>.osr` files that are really
   * there: entries without a file are dropped, and files without an entry
   * are parsed and added. The index is written back when anything changed.
   * Other files in the folder are ignored.
   */
  async load(): Promise<ReplayLoadProblem[]> {
    // Read into a new map, which then replaces the old one: until then, the old one is listed.
    const replays = new Map<string, StoredReplay>();
    const problems: ReplayLoadProblem[] = [];
    const ids = (await readdir(this.dir, { withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => REPLAY_FILE.exec(entry.name)?.[1])
      .filter((id) => id !== undefined)
      .sort();
    const { entries: index, hints: oldHints } = await readIndex(this.dir);
    // A missing index needs writing only once there is something to list;
    // one that lists files that are gone needs writing even if nothing is new.
    let changed = index === null ? ids.length > 0 : index.size !== ids.length;
    for (const id of ids) {
      const known = index?.get(id);
      if (known) {
        replays.set(id, known);
        continue;
      }
      changed = true;
      const fileName = replayFileName(id);
      try {
        const bytes = await readReplayFile(path.join(this.dir, fileName), this.maxBytes);
        const hints = oldHints.get(id);
        const stored = describeReplay(readOsrHeader(bytes), hints?.fileName ?? fileName);
        if (hints?.apiScoreId !== undefined) stored.apiScoreId = hints.apiScoreId;
        replays.set(id, stored);
      } catch (error) {
        problems.push({ kind: 'skipped', fileName, error });
      }
    }
    this.replays = replays;
    if (changed) {
      try {
        await this.saveIndex();
      } catch (error) {
        problems.push({ kind: 'not-saved', error });
      }
    }
    return problems;
  }

  /** The replays, newest first; only those of the beatmap with MD5 `beatmapMd5` when it is given. */
  list(beatmapMd5?: string): { id: string; stored: StoredReplay }[] {
    const wanted = beatmapMd5?.toLowerCase();
    return [...this.replays]
      .filter(([, stored]) => wanted === undefined || stored.beatmapMd5 === wanted)
      .sort(byNewest)
      .map(([id, stored]) => ({ id, stored }));
  }

  /** What is kept of the replay `id`, if it is listed. */
  get(id: string): StoredReplay | undefined {
    return this.replays.get(id);
  }

  /**
   * Adds (or replaces) a replay whose file is already in the folder and saves
   * the index. When saving fails the replay stays listed and the error is
   * thrown; the next start rebuilds the index from the files.
   */
  async add(id: string, stored: StoredReplay): Promise<void> {
    this.replays.set(id, stored);
    await this.saveIndex();
  }

  /** The stored file of the replay `id`; null when it is not listed. */
  file(id: string): string | null {
    return this.replays.has(id) ? path.join(this.dir, replayFileName(id)) : null;
  }

  /**
   * Forgets the replay `id` (its file is gone) and saves the index. When saving fails the
   * error is thrown; the next start rebuilds the index from the files.
   */
  async remove(id: string): Promise<void> {
    if (!this.replays.delete(id)) return;
    await this.saveIndex();
  }

  /** Writes the index to a temporary file first, so a crash never leaves half of one. */
  private async saveIndex(): Promise<void> {
    const file: IndexFile = {
      indexVersion: REPLAY_INDEX_VERSION,
      replays: [...this.replays].sort(byNewest).map(([id, stored]) => ({ id, ...stored })),
    };
    await writeFileAtomic(path.join(this.dir, INDEX_FILENAME), JSON.stringify(file));
  }
}
