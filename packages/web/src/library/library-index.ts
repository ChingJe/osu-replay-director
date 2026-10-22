/**
 * The library as the renderer searches, filters and sorts it: built once from the lists the
 * main process sends (`library.listBeatmapSets`, `library.listReplays`) and rebuilt whenever
 * `library.changed` announces new lists. All filtering and sorting happens here in the
 * renderer, not over IPC: about 16,000 difficulties and 1,500 replays fit in a few MB, and
 * every key stroke filters again (`query.ts`; the target is under 50 ms per query).
 *
 * Pure data and functions, no DOM.
 */

import type { BeatmapSetInfo, DifficultyInfo, ReplayInfo, ReplayRank } from '@ord/core';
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
   * {@link IndexedDifficulty.searchText}: title, artist, the names of its sources (`stable`,
   * `lazer`, `imported`) and the player names of its replays.
   */
  readonly searchText: string;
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
   * `info.rank` when present. Otherwise `F` when {@link failed}, else stable's rule on the
   * header counts, with n = n300 + n100 + n50 + miss and silver grades (`XH`, `SH`) when the
   * mods include HD or FL: `X` when n300 = n; `S` when n300 > 90 % of n, n50 < 1 % of n and no
   * miss; `A` when (n300 > 80 % and no miss) or n300 > 90 %; `B` when (n300 > 70 % and no miss)
   * or n300 > 80 %; `C` when n300 > 60 %; else `D`. (n = 0 gives `D`.)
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

/**
 * Builds the index. Linear in the input; sets and replays with ids of an unknown source are
 * kept, with no source. Never throws on missing optional fields.
 */
export function buildIndex(
  _sets: readonly BeatmapSetInfo[],
  _replays: readonly ReplayInfo[],
): LibraryIndex {
  throw new Error('not implemented');
}
