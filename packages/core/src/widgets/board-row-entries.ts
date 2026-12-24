/**
 * The rows of a leaderboard before the live row is placed among them: the website's scores, the
 * score of the website that is the play itself (left off unless the clip lists it again), the
 * library's replays and the clip's own rows, each with what the clip typed for it (`BoardRows`),
 * ranked by the values they show. The one rule for every reader: the board's rows, the places and
 * the inspector's list.
 *
 * The rows are a list of scores as any other (`scores/row-entries.ts` lays the typed values over
 * the ones a row starts with and ranks the rows); here is only what is the leaderboard's own:
 * where the rows come from, which value they are ranked by and what each typed value is called
 * on a row.
 */

import type { OsuScore } from '../api-osu.ts';
import { changedRate, changedRateAcronyms } from '../mods.ts';
import type { AppliedMod } from '../mods.ts';
import { NO_VALUE, rowEntries } from '../scores/row-entries.ts';
import type { RowEntry, RowStart } from '../scores/row-entries.ts';
import { gradeOfAccuracy } from '../scores/score-rows.ts';
import { rowIdOfAdded, rowIdOfScore, modsOfText } from './board-rows.ts';
import { playerNameKey } from './local-rows.ts';
import type { LocalRow, LocalRowSource } from './local-rows.ts';
import type { AddedRow, RowEdit } from './board-rows.ts';
import { DEFAULT_LEADERBOARD_SIZE } from './leaderboard-size.ts';
import type { LeaderboardOrder, LeaderboardRow, LeaderboardSource } from './widget-data.ts';

/**
 * A website score's value in the leaderboard's order; null for a score the board leaves out.
 * By score a play is compared with scores of its own client: a stable play with stable's
 * (legacy) total, which a score set only in lazer lacks (stable's own leaderboard shows no such
 * score), and a lazer play with the standardised total. A score the website gives no pp for has
 * 0 pp here, which only fills its figure: it is ranked below every score with pp (`rankingValue`).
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
 * What a row is ranked by in `order`: its value there, or {@link NO_VALUE} for a row that has no
 * pp in a board by pp (it stands below every row that has pp, whichever source it is from).
 */
export function rankingValue(row: LeaderboardRow, order: LeaderboardOrder): number {
  return order === 'pp' && row.pp === null ? NO_VALUE : row.score;
}

/**
 * Where a row comes from: the website, the replay itself, the user's own, or a replay of the
 * library.
 */
export type RowOrigin = 'website' | 'replay' | 'added' | 'local';

/** One row of a leaderboard's list. */
export interface BoardRowEntry extends RowEntry<LeaderboardRow, RowOrigin> {
  /** Where a replay of the library was found (a `local` row only). */
  readonly replaySource?: LocalRowSource;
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

function localBoardRow(
  row: LocalRow,
  value: number,
  stablePlay: boolean,
  players: LeaderboardSource['players'],
): LeaderboardRow {
  const pictureOf = players?.get(playerNameKey(row.name));
  return {
    rank: 0,
    id: row.id,
    username: row.name,
    playerName: row.name,
    userId: null,
    pp: row.pp,
    score: value,
    total: row.client === (stablePlay ? 'stable' : 'lazer') ? row.score : null,
    accuracy: row.accuracy,
    maxCombo: row.combo,
    misses: row.misses,
    mods: [...row.mods],
    ...(row.rateMods === undefined ? {} : { rateMods: [...row.rateMods] }),
    ...(row.rate === undefined ? {} : { rate: row.rate }),
    grade: row.grade,
    live: false,
    ...(pictureOf === undefined ? {} : { pictureOf }),
  };
}

/** `rateMods` and `rate` of a row whose mods include some set to a rate of their own; nothing otherwise. */
function rateModsOf(mods: readonly AppliedMod[]): { rateMods?: string[]; rate?: number } {
  const rates = changedRateAcronyms(mods);
  const rate = changedRate(mods);
  return rates.length === 0 || rate === null ? {} : { rateMods: rates, rate };
}

function websiteRow(score: OsuScore, value: number, stablePlay: boolean): LeaderboardRow {
  return {
    rank: 0,
    id: rowIdOfScore(score),
    username: score.user.username,
    playerName: score.user.username,
    userId: score.user.userId,
    pp: score.pp,
    score: value,
    total: stablePlay ? score.legacyTotalScore : score.totalScore,
    accuracy: score.accuracy,
    maxCombo: score.maxCombo,
    misses: score.statistics.miss,
    mods: score.mods.map((mod) => mod.acronym),
    ...rateModsOf(score.mods),
    grade: score.rank,
    live: false,
  };
}

/** A row the user added, with the values it was added with. */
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
    misses: row.misses ?? 0,
    mods: modsOfText(row.mods),
    grade: row.grade ?? gradeOfAccuracy(row.accuracy),
    live: false,
    // Its name and picture are its own: it follows no player's values.
    typed: { name: true, avatar: row.avatar },
  };
}

/**
 * The row of `start` with the values `edit` typed on it; `order` says which figure is the row's
 * value.
 */
function typedRow(
  start: RowStart<LeaderboardRow, RowOrigin>,
  edit: RowEdit,
  order: LeaderboardOrder,
): LeaderboardRow {
  const row = start.initial;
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
  if (edit.misses !== undefined) next.misses = edit.misses;
  if (edit.mods !== undefined) {
    next.mods = modsOfText(edit.mods);
    // The mods typed for the row are written as they are: none is set to a rate of its own.
    delete next.rateMods;
    delete next.rate;
  }
  if (edit.grade !== undefined) next.grade = edit.grade;
  else if (start.gradeFollowsAccuracy) next.grade = gradeOfAccuracy(next.accuracy);
  if (edit.name !== undefined || edit.avatar !== undefined) {
    next.typed = {
      name: edit.name !== undefined || row.typed?.name === true,
      avatar: edit.avatar ?? row.typed?.avatar,
    };
  }
  return next;
}

/**
 * The rows of `source`: the first `size` of its scores as the website gave them, the score of the
 * play itself that was left off, the library's replays it lists (all of them: the size cuts the
 * rows listed, below) and the rows the clip added; each with what the clip typed for it, best
 * first by the value it shows in the board's order (rows that show the same value keep the order
 * they were in: those of a source before the ones the clip added), hidden rows too. A score with
 * no value in the order and none typed for it is left out, as it always was.
 */
export function boardRowEntries(source: LeaderboardSource, stablePlay: boolean): BoardRowEntry[] {
  const size = source.size ?? DEFAULT_LEADERBOARD_SIZE;
  const edits = source.rows?.edits ?? {};
  const { order } = source;
  const starts: RowStart<LeaderboardRow, RowOrigin>[] = [];
  const found = new Map<string, LocalRowSource>();
  /** Whether a row with `value` in the order is ranked: it has one, or one was typed for it. */
  const ranked = (id: string, value: number | null): boolean =>
    value !== null || (order === 'pp' ? edits[id]?.pp : edits[id]?.score) !== undefined;
  const fromWebsite = (score: OsuScore, origin: 'website' | 'replay'): void => {
    const id = rowIdOfScore(score);
    const value = scoreValue(score, order, stablePlay);
    if (!ranked(id, value)) return;
    starts.push({
      id,
      initial: websiteRow(score, value ?? 0, stablePlay),
      origin,
      automatic: origin === 'website',
      gradeFollowsAccuracy: false,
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
    const value = localValue(local, order, stablePlay);
    if (!ranked(local.id, value)) continue;
    found.set(local.id, local.source);
    starts.push({
      id: local.id,
      initial: localBoardRow(local, value ?? 0, stablePlay, source.players),
      origin: 'local',
      automatic: true,
      gradeFollowsAccuracy: false,
    });
  }
  // The rows the clip added are last: of rows that show the same value they rank last.
  for (const added of source.rows?.added ?? []) {
    starts.push({
      id: rowIdOfAdded(added),
      initial: addedRow(added, order),
      origin: 'added',
      automatic: true,
      gradeFollowsAccuracy: added.grade === undefined,
    });
  }
  const entries = rowEntries(
    starts,
    edits,
    (start, edit: RowEdit) => typedRow(start, edit, order),
    (row) => rankingValue(row, order),
  );
  return entries.map((entry) => {
    const replaySource = found.get(entry.id);
    return replaySource === undefined ? entry : { ...entry, replaySource };
  });
}
