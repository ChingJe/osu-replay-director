/**
 * The rows of a leaderboard before the live row is placed among them: the website's scores, the
 * score of the website that is the play itself (left off unless the clip lists it again) and the
 * clip's own rows, each with what the clip typed for it (`BoardRows`), ranked by the values they
 * show. The one rule for every reader: the board's rows, the places and the inspector's list.
 */

import type { OsuScore } from '../api-osu.ts';
import type { ReplayRank } from '../api-library.ts';
import { rowIdOfAdded, rowIdOfScore, modsOfText } from './board-rows.ts';
import type { LocalRow, LocalRowSource } from './local-rows.ts';
import type { AddedRow, RowEdit, RowId } from './board-rows.ts';
import { DEFAULT_LEADERBOARD_SIZE } from './leaderboard-size.ts';
import type { LeaderboardOrder, LeaderboardRow, LeaderboardSource } from './widget-data.ts';

/**
 * A website score's value in the leaderboard's order; null for a score the board leaves out.
 * By score a play is compared with scores of its own client: a stable play with stable's
 * (legacy) total, which a score set only in lazer lacks (stable's own leaderboard shows no such
 * score), and a lazer play with the standardised total.
 */
export function scoreValue(
  score: OsuScore,
  order: LeaderboardOrder,
  stablePlay: boolean,
): number | null {
  if (order === 'pp') return score.pp ?? 0;
  return stablePlay ? score.legacyTotalScore : score.totalScore;
}

/**
 * Where a row comes from: the website, the replay itself, the user's own, or a replay of the
 * library.
 */
export type RowOrigin = 'website' | 'replay' | 'added' | 'local';

/** One row of a leaderboard's list. */
export interface BoardRowEntry {
  readonly id: RowId;
  /** The row as the board draws it when it is listed: what the clip typed is on it. */
  readonly row: LeaderboardRow;
  /** The row as its source gives it, before what was typed; null for a row of the user's own. */
  readonly source: LeaderboardRow | null;
  readonly origin: RowOrigin;
  /** Whether the board lists it. */
  readonly shown: boolean;
  /** Whether it is listed when nothing was typed (not the score of the website that is the replay). */
  readonly automatic: boolean;
  /** Whether a value of the row was typed (the tick alone is not one). */
  readonly edited: boolean;
  /** Where a replay of the library was found (a `local` row only). */
  readonly replaySource?: LocalRowSource;
}

/** The grade of a row that has only an accuracy: the usual bands, whatever the hits were. */
export function gradeOfAccuracy(accuracy: number): ReplayRank {
  if (accuracy >= 1) return 'X';
  if (accuracy >= 0.95) return 'S';
  if (accuracy >= 0.9) return 'A';
  if (accuracy >= 0.8) return 'B';
  if (accuracy >= 0.7) return 'C';
  return 'D';
}

/**
 * A local replay's value in the board's order, as {@link scoreValue} gives a website score's: its
 * pp (0 where it has none), or its total, which is comparable only with the plays of its own
 * client (a stable play is ranked by stable's score, a lazer play by the standardised one); null
 * for a replay of the other client, which has no value to be ranked by.
 */
function localValue(row: LocalRow, order: LeaderboardOrder, stablePlay: boolean): number | null {
  if (order === 'pp') return row.pp ?? 0;
  return row.client === (stablePlay ? 'stable' : 'lazer') ? row.score : null;
}

function localBoardRow(row: LocalRow, value: number, stablePlay: boolean): LeaderboardRow {
  return {
    rank: 0,
    id: row.id,
    username: row.name,
    userId: null,
    pp: row.pp,
    score: value,
    total: row.client === (stablePlay ? 'stable' : 'lazer') ? row.score : null,
    accuracy: row.accuracy,
    maxCombo: row.combo,
    misses: row.misses,
    mods: [...row.mods],
    grade: row.grade,
    live: false,
  };
}

function websiteRow(score: OsuScore, value: number, stablePlay: boolean): LeaderboardRow {
  return {
    rank: 0,
    id: rowIdOfScore(score),
    username: score.user.username,
    userId: score.user.userId,
    pp: score.pp,
    score: value,
    total: stablePlay ? score.legacyTotalScore : score.totalScore,
    accuracy: score.accuracy,
    maxCombo: score.maxCombo,
    misses: score.statistics.miss,
    mods: score.mods.map((mod) => mod.acronym),
    grade: score.rank,
    live: false,
  };
}

/** `row` with the values `edit` typed on it; `order` says which figure is the row's value. */
function typedRow(row: LeaderboardRow, edit: RowEdit, order: LeaderboardOrder): LeaderboardRow {
  const next = { ...row };
  if (edit.name !== undefined) next.username = edit.name;
  if (edit.pp !== undefined) {
    next.pp = edit.pp;
    if (order === 'pp') next.score = edit.pp;
  }
  if (edit.score !== undefined) {
    next.total = edit.score;
    if (order === 'score') next.score = edit.score;
  }
  if (edit.accuracy !== undefined) next.accuracy = edit.accuracy;
  if (edit.combo !== undefined) next.maxCombo = edit.combo;
  if (edit.mods !== undefined) next.mods = modsOfText(edit.mods);
  if (edit.name !== undefined || edit.avatar !== undefined) {
    next.typed = { name: edit.name !== undefined, avatar: edit.avatar };
  }
  return next;
}

/** Whether `edit` typed a value of any kind (not only the tick). */
function hasValues(edit: RowEdit | undefined): boolean {
  return edit !== undefined && Object.keys(edit).some((key) => key !== 'shown');
}

function addedRow(row: AddedRow, order: LeaderboardOrder): LeaderboardRow {
  return {
    rank: 0,
    id: rowIdOfAdded(row),
    username: row.name,
    userId: null,
    pp: row.pp,
    score: order === 'pp' ? (row.pp ?? 0) : row.score,
    total: row.score,
    accuracy: row.accuracy,
    maxCombo: row.combo,
    misses: 0,
    mods: modsOfText(row.mods),
    grade: gradeOfAccuracy(row.accuracy),
    live: false,
    typed: { name: true, avatar: row.avatar },
  };
}

/**
 * The rows of `source`: the first `size` of its scores as the website gave them, the score of the
 * play itself that was left off, the library's replays it lists (all of them: the size cuts the
 * rows listed, below) and the rows the clip added; each with what the clip typed for it, best
 * first by the value it shows in the board's order (equal values keep the order they
 * were in), hidden rows too. A score with no value in the order and none typed for it is left
 * out, as it always was.
 */
export function boardRowEntries(source: LeaderboardSource, stablePlay: boolean): BoardRowEntry[] {
  const size = source.size ?? DEFAULT_LEADERBOARD_SIZE;
  const edits = source.rows?.edits ?? {};
  const entries: BoardRowEntry[] = [];
  const fromWebsite = (score: OsuScore, origin: 'website' | 'replay'): void => {
    const id = rowIdOfScore(score);
    const edit = edits[id];
    const value = scoreValue(score, source.order, stablePlay);
    const typed = source.order === 'pp' ? edit?.pp : edit?.score;
    if (value === null && typed === undefined) return;
    const base = websiteRow(score, value ?? 0, stablePlay);
    const automatic = origin === 'website';
    entries.push({
      id,
      row: edit === undefined ? base : typedRow(base, edit, source.order),
      source: base,
      origin,
      shown: edit?.shown ?? automatic,
      automatic,
      edited: hasValues(edit),
    });
  };
  for (const score of source.scores.slice(0, size)) fromWebsite(score, 'website');
  for (const score of source.taken ?? []) fromWebsite(score, 'replay');
  // A replay downloaded for a score the board lists is that score: the website's row stands for it.
  const listedScores = new Set(
    [...source.scores.slice(0, size), ...(source.taken ?? [])].map((score) => score.scoreId),
  );
  for (const local of source.local ?? []) {
    if (local.scoreId !== undefined && listedScores.has(local.scoreId)) continue;
    const edit = edits[local.id];
    const value = localValue(local, source.order, stablePlay);
    const typed = source.order === 'pp' ? edit?.pp : edit?.score;
    if (value === null && typed === undefined) continue;
    const base = localBoardRow(local, value ?? 0, stablePlay);
    entries.push({
      id: local.id,
      row: edit === undefined ? base : typedRow(base, edit, source.order),
      source: base,
      origin: 'local',
      shown: edit?.shown ?? true,
      automatic: true,
      edited: hasValues(edit),
      replaySource: local.source,
    });
  }
  for (const added of source.rows?.added ?? []) {
    const id = rowIdOfAdded(added);
    entries.push({
      id,
      row: addedRow(added, source.order),
      source: null,
      origin: 'added',
      shown: edits[id]?.shown ?? true,
      automatic: true,
      edited: false,
    });
  }
  // A stable sort: equal values stay in the order they were listed in.
  return entries.sort((a, b) => b.row.score - a.row.score);
}
