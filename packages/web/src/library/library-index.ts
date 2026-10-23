/**
 * The library as the renderer searches, filters and sorts it: built once from the lists the
 * main process sends (`library.listBeatmapSets`, `library.listReplays`) and rebuilt whenever
 * `library.changed` announces new lists. All filtering and sorting happens here in the
 * renderer, not over IPC: about 16,000 difficulties and 1,500 replays fit in a few MB, and
 * every key stroke filters again (`query.ts`; the target is under 50 ms per query).
 *
 * Pure data and functions, no DOM.
 */

import {
  accuracy,
  clockRate,
  computeGrade,
  foldName,
  hasSilverGrades,
  parseLibraryId,
} from '@ord/core';
import type { BeatmapSetInfo, DifficultyInfo, Grade, ReplayInfo, ReplayRank } from '@ord/core';
import { BEATMAP_SOURCES } from './filter.ts';
import type { BeatmapSource } from './filter.ts';

/** Identifies a difficulty of a listed set: see {@link difficultyKey}. */
export type DifficultyKey = string;

/**
 * The key of a difficulty in {@link LibraryIndex.difficulties} (and in the shell's replay
 * groups): its set's library id and its MD5. The same MD5 can be listed in several sets
 * (versions of a set in different sources), so the MD5 alone is not enough.
 */
export function difficultyKey(setId: string, md5: string): DifficultyKey {
  return `${setId}\n${md5}`;
}

/** A difficulty, with what filtering and sorting need ready to compare. */
export interface IndexedDifficulty {
  readonly key: DifficultyKey;
  /** The set's library id. */
  readonly setId: string;
  readonly info: DifficultyInfo;
  /** `info.starRating`, null when absent or not computed yet. */
  readonly starRating: number | null;
  /** `info.lengthMs` in seconds, not rounded. */
  readonly lengthSeconds: number;
  /** `info.bpm`, null when absent or unknown. */
  readonly bpm: number | null;
  /**
   * The replays of this difficulty (those whose {@link IndexedReplay.difficulty} is this one),
   * best first: by `info.score` descending, then `info.timestamp` descending, then id (code
   * unit order). The detail panel lists these as they are.
   */
  readonly replays: readonly IndexedReplay[];
  /** `replays.length`. */
  readonly replayCount: number;
  /** The newest of their timestamps (ms since 1970-01-01 UTC); null without replays. */
  readonly lastPlayed: number | null;
  /**
   * The difficulty's own searchable text, folded (core's `foldName`): difficulty name, mapper
   * and MD5, joined by `\n` so that a word never matches across two fields.
   */
  readonly searchText: string;
}

/** A beatmap set, listed once even when it is in several sources. */
export interface IndexedSet {
  /** `info.id`. */
  readonly id: string;
  readonly info: BeatmapSetInfo;
  /** Its sources: that of `id` first, then those of `info.alsoIn` in their order. */
  readonly sources: readonly BeatmapSource[];
  /**
   * Its difficulties in display order: by star rating (then AR, OD, object count) when every
   * difficulty of the set has one; otherwise by AR, then OD, then object count, so the order
   * does not jump around while star ratings are still being computed.
   */
  readonly difficulties: readonly IndexedDifficulty[];
  /** `info.dateAdded`, null when absent or unknown. */
  readonly dateAdded: number | null;
  /** Sum of its difficulties' `replayCount`. */
  readonly replayCount: number;
  /** The newest of its difficulties' `lastPlayed`. */
  readonly lastPlayed: number | null;
  /**
   * The set's own searchable text, folded and `\n`-joined like
   * {@link IndexedDifficulty.searchText}: {@link searchTextWithoutPlayers}, then the player
   * names of its replays. The beatmaps tab searches this, so a player's name finds the sets
   * they played.
   */
  readonly searchText: string;
  /**
   * The set's own fields without its players: title, artist and the names of its sources
   * (`stable`, `lazer`, `imported`), folded and `\n`-joined. The replays tab searches this, so
   * a player's name matches only that player's replays (through
   * {@link IndexedReplay.searchText}), not every replay of the sets they played.
   */
  readonly searchTextWithoutPlayers: string;
}

/** A replay, matched to its difficulty, with its grade and accuracy worked out. */
export interface IndexedReplay {
  /** `info.id`. */
  readonly id: string;
  readonly info: ReplayInfo;
  /**
   * The difficulty it was played on, or null when no listed set has its `beatmapMd5`. When
   * several listed sets have that MD5, the one of the replay's own source; otherwise imported,
   * stable, lazer in that order.
   */
  readonly difficulty: IndexedDifficulty | null;
  /** Its sources, like {@link IndexedSet.sources}. */
  readonly sources: readonly BeatmapSource[];
  /** `info.playerName` trimmed; null when absent or blank. */
  readonly player: string | null;
  /**
   * `info.rank` when present. Otherwise `F` when {@link failed}, else core's `computeGrade` on
   * the header counts, the grade the player shows, with silver grades (`XH`, `SH`) when the
   * mods include HD or FL. With n = n300 + n100 + n50 + miss: `X` when n300 = n (so also when n = 0);
   * `S` when n300 > 90 % of n, n50 ≤ 1 % of n and no miss; `A` when (n300 > 80 % and no miss)
   * or n300 > 90 %; `B` when (n300 > 70 % and no miss) or n300 > 80 %; `C` when n300 > 60 %;
   * else `D`.
   */
  readonly grade: ReplayRank;
  /**
   * 0–1: `info.accuracy` when present, else from the header counts by stable's formula
   * (core's `accuracy`, the same as the current list's).
   */
  readonly accuracy: number;
  /**
   * The play ended early: `info.rank` is `F`, or (when `info.rank` is absent and the
   * difficulty is known) the header counts judge fewer objects than the difficulty has
   * (n300 + n100 + n50 + miss < `objectCount`).
   */
  readonly failed: boolean;
  /**
   * For a failed play with a known difficulty, how far it got: judged objects ÷ `objectCount`,
   * 0–1. Null otherwise.
   */
  readonly progress: number | null;
  /** `info.starRating` (under the replay's mods), null when absent. */
  readonly starRating: number | null;
  /** `info.pp`, null when absent. */
  readonly pp: number | null;
  /**
   * How long the beatmap plays at the replay's speed: the difficulty's length divided by the
   * clock rate of its mods (DT, NC, HT, DC and their speed), as the Auto tab shows it. Null
   * when the difficulty is unknown.
   */
  readonly lengthMs: number | null;
  /**
   * The replay's own searchable text, folded and `\n`-joined: player name, beatmap MD5 and
   * file name (its beatmap's text is in its difficulty and set).
   */
  readonly searchText: string;
}

/** A player of the library's replays, for the player filter. */
export interface PlayerEntry {
  /** As {@link IndexedReplay.player}. */
  readonly name: string;
  /** How many replays have it. */
  readonly count: number;
}

/** How many sets and replays each source has (an item in several sources counts in each). */
export type SourceCounts = Readonly<Record<BeatmapSource, { sets: number; replays: number }>>;

export interface LibraryIndex {
  /** Every set, in the order given. */
  readonly sets: readonly IndexedSet[];
  /** Every difficulty of every set, by {@link difficultyKey}. */
  readonly difficulties: ReadonlyMap<DifficultyKey, IndexedDifficulty>;
  /** Every replay, in the order given (newest first, as the main process lists them). */
  readonly replays: readonly IndexedReplay[];
  /** The replays whose beatmap is not in the library (`difficulty` null), in the order given. */
  readonly unmatchedReplays: readonly IndexedReplay[];
  /** Every named player, most replays first, then by name (case-insensitive). */
  readonly players: readonly PlayerEntry[];
  readonly sourceCounts: SourceCounts;
}

/** The source of a library id, when it is one a beatmap set or replay can have. */
function beatmapSourceOf(id: string): BeatmapSource | null {
  const source = parseLibraryId(id)?.source;
  return source !== undefined && (BEATMAP_SOURCES as readonly string[]).includes(source)
    ? (source as BeatmapSource)
    : null;
}

/** The sources of an item: that of `id`, then those of `alsoIn`, each once. */
function sourcesOf(id: string, alsoIn: readonly string[] | undefined): BeatmapSource[] {
  const sources: BeatmapSource[] = [];
  for (const other of [id, ...(alsoIn ?? [])]) {
    const source = beatmapSourceOf(other);
    if (source !== null && !sources.includes(source)) sources.push(source);
  }
  return sources;
}

/** Searchable text: the fields folded and joined by `\n`. */
function searchText(fields: readonly string[]): string {
  return foldName(fields.join('\n'));
}

/** `value` when it is a finite number, else null (absent, null or not a number). */
function knownNumber(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

const byNumber = (a: number, b: number): number => a - b;
const byCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The display order of a set's difficulties (see {@link IndexedSet.difficulties}). */
function sortDifficulties(difficulties: MutableDifficulty[]): void {
  const allRated = difficulties.every((difficulty) => difficulty.starRating !== null);
  difficulties.sort(
    (a, b) =>
      (allRated ? byNumber(a.starRating!, b.starRating!) : 0) ||
      byNumber(a.info.ar, b.info.ar) ||
      byNumber(a.info.od, b.info.od) ||
      byNumber(a.info.objectCount, b.info.objectCount),
  );
}

/** Best first: score, then date (both descending), then id. */
function compareReplays(a: IndexedReplay, b: IndexedReplay): number {
  return (
    byNumber(b.info.score, a.info.score) ||
    byNumber(b.info.timestamp, a.info.timestamp) ||
    byCodeUnits(a.id, b.id)
  );
}

/** Core's grades under the names replay files use. */
const RANK_OF_GRADE: Readonly<Record<Grade, ReplayRank>> = {
  SSH: 'XH',
  SS: 'X',
  SH: 'SH',
  S: 'S',
  A: 'A',
  B: 'B',
  C: 'C',
  D: 'D',
};

/** The grade of the header counts, as the player computes it (see {@link IndexedReplay.grade}). */
function countsGrade(info: ReplayInfo): ReplayRank {
  const { n300, n100, n50, miss } = info.counts;
  const counts = { count300: n300, count100: n100, count50: n50, countMiss: miss };
  return RANK_OF_GRADE[computeGrade(counts, hasSilverGrades(info.mods))];
}

/** The order in which sources are preferred for a replay of an MD5 listed in several sets. */
const SOURCE_PREFERENCE: readonly BeatmapSource[] = ['imported', 'stable', 'lazer'];

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** An {@link IndexedDifficulty} while it is built. */
interface MutableDifficulty extends Mutable<IndexedDifficulty> {
  replays: IndexedReplay[];
}

/** A listed difficulty that a replay may have been played on, and the source of its set. */
interface Candidate {
  readonly difficulty: MutableDifficulty;
  readonly source: BeatmapSource | null;
}

/** The difficulty a replay was played on, among the listed ones with its MD5. */
function preferredDifficulty(
  candidates: readonly Candidate[],
  own: BeatmapSource | null,
): MutableDifficulty {
  for (const source of own === null ? SOURCE_PREFERENCE : [own, ...SOURCE_PREFERENCE]) {
    const found = candidates.find((candidate) => candidate.source === source);
    if (found) return found.difficulty;
  }
  return candidates[0]!.difficulty;
}

function indexDifficulty(setId: string, info: DifficultyInfo): MutableDifficulty {
  return {
    key: difficultyKey(setId, info.md5),
    setId,
    info,
    starRating: knownNumber(info.starRating),
    lengthSeconds: info.lengthMs / 1000,
    bpm: knownNumber(info.bpm),
    replays: [],
    replayCount: 0,
    lastPlayed: null,
    searchText: searchText([info.version, info.creator, info.md5]),
  };
}

function indexReplay(
  info: ReplayInfo,
  difficulty: IndexedDifficulty | null,
  sources: readonly BeatmapSource[],
): IndexedReplay {
  const player = info.playerName?.trim() || null;
  const { n300, n100, n50, miss } = info.counts;
  const judged = n300 + n100 + n50 + miss;
  const objects = difficulty?.info.objectCount ?? 0;
  const rank = info.rank ?? null;
  const failed = rank === 'F' || (rank === null && difficulty !== null && judged < objects);
  return {
    id: info.id,
    info,
    difficulty,
    sources,
    player,
    grade: rank ?? (failed ? 'F' : countsGrade(info)),
    accuracy:
      knownNumber(info.accuracy) ??
      accuracy({ count300: n300, count100: n100, count50: n50, countMiss: miss }),
    failed,
    progress:
      failed && difficulty !== null && objects > 0
        ? Math.min(1, Math.max(0, judged / objects))
        : null,
    starRating: knownNumber(info.starRating),
    pp: knownNumber(info.pp),
    lengthMs: difficulty === null ? null : difficulty.info.lengthMs / clockRate(info.mods),
    searchText: searchText([player ?? '', info.beatmapMd5 ?? '', info.fileName]),
  };
}

/** Most replays first, then by name, case-insensitively (then exactly, for a total order). */
function listPlayers(replays: readonly IndexedReplay[]): PlayerEntry[] {
  const counts = new Map<string, number>();
  for (const replay of replays) {
    if (replay.player !== null) counts.set(replay.player, (counts.get(replay.player) ?? 0) + 1);
  }
  const folded = new Map([...counts.keys()].map((name) => [name, foldName(name)]));
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort(
      (a, b) =>
        b.count - a.count ||
        byCodeUnits(folded.get(a.name)!, folded.get(b.name)!) ||
        byCodeUnits(a.name, b.name),
    );
}

const maxOrNull = (a: number | null, b: number | null): number | null =>
  a === null ? b : b === null ? a : Math.max(a, b);

/**
 * Builds the index. Linear in the input; sets and replays with ids of an unknown source are
 * kept, with no source. Never throws on missing optional fields.
 */
export function buildIndex(
  sets: readonly BeatmapSetInfo[],
  replays: readonly ReplayInfo[],
): LibraryIndex {
  const sourceCounts = Object.fromEntries(
    BEATMAP_SOURCES.map((source) => [source, { sets: 0, replays: 0 }]),
  ) as Record<BeatmapSource, { sets: number; replays: number }>;

  // Difficulties first, so that replays can be matched to them.
  const setDifficulties: MutableDifficulty[][] = [];
  const difficulties = new Map<DifficultyKey, MutableDifficulty>();
  const byMd5 = new Map<string, Candidate[]>();
  for (const set of sets) {
    const source = beatmapSourceOf(set.id);
    const list: MutableDifficulty[] = [];
    for (const info of set.difficulties) {
      const difficulty = indexDifficulty(set.id, info);
      // The same file twice in a set would share a key: it is listed once.
      if (difficulties.has(difficulty.key)) continue;
      difficulties.set(difficulty.key, difficulty);
      list.push(difficulty);
      const sameMd5 = byMd5.get(info.md5);
      if (sameMd5) sameMd5.push({ difficulty, source });
      else byMd5.set(info.md5, [{ difficulty, source }]);
    }
    sortDifficulties(list);
    setDifficulties.push(list);
  }

  const indexedReplays: IndexedReplay[] = [];
  const unmatchedReplays: IndexedReplay[] = [];
  for (const info of replays) {
    const sources = sourcesOf(info.id, info.alsoIn);
    for (const source of sources) sourceCounts[source].replays++;
    const candidates = info.beatmapMd5 === null ? undefined : byMd5.get(info.beatmapMd5);
    const difficulty = candidates
      ? preferredDifficulty(candidates, beatmapSourceOf(info.id))
      : null;
    const replay = indexReplay(info, difficulty, sources);
    indexedReplays.push(replay);
    if (difficulty) difficulty.replays.push(replay);
    else unmatchedReplays.push(replay);
  }

  const indexedSets = sets.map((info, i): IndexedSet => {
    const sources = sourcesOf(info.id, info.alsoIn);
    for (const source of sources) sourceCounts[source].sets++;
    const list = setDifficulties[i]!;
    const players = new Set<string>();
    let replayCount = 0;
    let lastPlayed: number | null = null;
    for (const difficulty of list) {
      difficulty.replays.sort(compareReplays);
      difficulty.replayCount = difficulty.replays.length;
      for (const replay of difficulty.replays) {
        difficulty.lastPlayed = maxOrNull(difficulty.lastPlayed, replay.info.timestamp);
        if (replay.player !== null) players.add(replay.player);
      }
      replayCount += difficulty.replayCount;
      lastPlayed = maxOrNull(lastPlayed, difficulty.lastPlayed);
    }
    return {
      id: info.id,
      info,
      sources,
      difficulties: list,
      dateAdded: knownNumber(info.dateAdded),
      replayCount,
      lastPlayed,
      searchText: searchText([info.title, info.artist, ...sources, ...players]),
      searchTextWithoutPlayers: searchText([info.title, info.artist, ...sources]),
    };
  });

  return {
    sets: indexedSets,
    difficulties,
    replays: indexedReplays,
    unmatchedReplays,
    players: listPlayers(indexedReplays),
    sourceCounts,
  };
}
