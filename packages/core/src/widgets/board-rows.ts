/**
 * The rows of one leaderboard clip that its user changed: a row left off or listed again, a
 * value typed for a row (its name, picture, grade, mods, accuracy, combo, misses, pp or score)
 * and rows of the user's own. They belong to the clip they are stored on: no other leaderboard
 * follows them, a layout preset does not keep them and a split copies them. A clip with none shows
 * the board as the website gives it.
 *
 * The rows are a list of scores as any other (`scores/score-rows.ts`): every row, a score of the
 * website's, a replay of the library's or one the user added, has the same values, starts with
 * its own and shows what was typed over them. This module says only which values a row of a
 * leaderboard has and what each may hold.
 */

import type { ReplayGrade } from '../api-library.ts';
import type { AssetRef } from '../asset-refs.ts';
import { integer, number, text } from '../field-checks.ts';
import {
  checkRowEdit as checkEdit,
  checkRowGrade,
  checkRowMods,
  checkScoreRows,
  noScoreRows,
  rowPictures,
} from '../scores/score-rows.ts';
import type { FieldCheck, RowId, ScoreRows, ScoreRowsSpec } from '../scores/score-rows.ts';
import { checkFramedPicture } from '../styles/player-overrides.ts';
import type { FramedPicture } from '../styles/player-overrides.ts';

export { modsOfText, rowIdOfAdded, rowIdOfScore } from '../scores/score-rows.ts';
export type { RowId } from '../scores/score-rows.ts';

/** What of a row can be typed in; a field not present shows what the row started with. */
export interface RowEdit {
  /** Whether the row is listed; absent: listed, except the score of the website that is this replay. */
  shown?: boolean;
  name?: string;
  avatar?: FramedPicture;
  grade?: ReplayGrade;
  /** Acronyms written together (`HDDT`), upper case. */
  mods?: string;
  /** 0–1. */
  accuracy?: number;
  combo?: number;
  misses?: number;
  pp?: number;
  /** The total score, in the units of the client the row's score was set on. */
  score?: number;
}

/**
 * A row the user made, with the values it started with: there is no source to follow. What is
 * typed for it since is with the typed values of the other rows (`BoardRows.edits`).
 */
export interface AddedRow {
  /** What the row is called inside its leaderboard (the row's id is `a:` and this). */
  id: string;
  name: string;
  score: number;
  accuracy: number;
  combo: number;
  mods: string;
  /** null: the row has no pp. */
  pp: number | null;
  avatar?: FramedPicture;
  /** Absent (a row stored before rows had grades): the usual band of the accuracy the row shows. */
  grade?: ReplayGrade;
  /** Absent: none. */
  misses?: number;
}

/** The rows a leaderboard clip changed. */
export type BoardRows = ScoreRows<RowEdit, AddedRow>;

/**
 * The fields of a row that hold a value to type (everything but `shown`), in the order they are
 * listed: every value a leaderboard gives a style of a row.
 */
export const ROW_VALUE_FIELDS = [
  'name',
  'avatar',
  'grade',
  'mods',
  'accuracy',
  'combo',
  'misses',
  'pp',
  'score',
] as const satisfies readonly (keyof RowEdit)[];

/** What a row may hold: the limits of the values and of the lists. */
export const BOARD_ROWS_LIMITS = Object.freeze({
  /** Rows with something typed for them. */
  edited: 200,
  added: 100,
  name: 40,
  score: Object.freeze({ min: 0, max: 99_999_999_999 }),
  accuracy: Object.freeze({ min: 0, max: 1 }),
  combo: Object.freeze({ min: 0, max: 99_999 }),
  misses: Object.freeze({ min: 0, max: 99_999 }),
  mods: 16,
  pp: Object.freeze({ min: 0, max: 100_000 }),
});

/** A row's id. */
const ROW_ID = /^(?:s:[1-9]\d{0,15}|r:[0-9a-f]{8,64}|a:[A-Za-z0-9_-]{1,24})$/;

const { score, accuracy, combo, misses, pp } = BOARD_ROWS_LIMITS;

function checkPp(value: unknown, path: string): void {
  number(value, path, pp.min, pp.max);
}

/** The rows of a leaderboard among the lists of scores: their ids, limits and values. */
const BOARD_ROWS_SPEC: ScoreRowsSpec = {
  ids: ROW_ID,
  noun: 'row',
  limits: BOARD_ROWS_LIMITS,
  fields: {
    name: (value, path) => void text(value, path, BOARD_ROWS_LIMITS.name),
    avatar: checkFramedPicture,
    grade: checkRowGrade,
    mods: checkRowMods,
    accuracy: (value, path) => void number(value, path, accuracy.min, accuracy.max),
    combo: (value, path) => void integer(value, path, combo.min, combo.max),
    misses: (value, path) => void integer(value, path, misses.min, misses.max),
    pp: checkPp,
    score: (value, path) => void integer(value, path, score.min, score.max),
  } satisfies Record<(typeof ROW_VALUE_FIELDS)[number], FieldCheck>,
  added: {
    required: ['name', 'score', 'accuracy', 'combo', 'mods', 'pp'],
    optional: ['avatar', 'grade', 'misses'],
    // A row may have no pp.
    checks: { pp: (value, path) => (value === null ? undefined : checkPp(value, path)) },
  },
};

/** Whether `id` names a row. */
export function isRowId(id: string): id is RowId {
  return ROW_ID.test(id);
}

/** Throws `Invalid` unless `value` is the typed values of one row (at least one field). */
export function checkRowEdit(value: unknown, path: string): void {
  checkEdit(BOARD_ROWS_SPEC, value, path);
}

/**
 * Throws `Invalid` at the first field of `value` that is not part of `BoardRows`: each of its
 * kind and within its limits (nothing is filled in or clamped), the rows' ids once each, and at
 * least one edit or added row (an empty set is not stored).
 */
export function checkBoardRows(value: unknown, path: string): void {
  checkScoreRows(BOARD_ROWS_SPEC, value, path);
}

/** Whether `rows` changes nothing. */
export function noRows(rows: Readonly<BoardRows> | undefined): boolean {
  return noScoreRows(rows);
}

/** The fields of a row that hold a picture. */
export const ROW_PICTURE_FIELDS = ['avatar'] as const;

/** The files the framed pictures of `rows` name (none for a picture switched off). */
export function boardRowsPictures(rows: Readonly<BoardRows> | undefined): AssetRef[] {
  return rowPictures(rows, ROW_PICTURE_FIELDS);
}
