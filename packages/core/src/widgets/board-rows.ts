/**
 * The rows of one leaderboard clip that its user changed: a row of the website's scores left off
 * or listed again, a value of a row typed in (its name, picture, score, accuracy, combo, mods or
 * pp) and rows of the user's own. They belong to the clip they are stored on: no other
 * leaderboard follows them, a layout preset does not keep them and a split copies them. A clip
 * with none shows the board as the website gives it.
 *
 * A row is named by what it is, not where it lies: a score of the website by its id, so that a row
 * that leaves the board (the website removed the score) keeps what was typed for it and takes it
 * up again when it returns.
 */

import type { AssetRef } from '../asset-refs.ts';
import { fail, integer, list, number, object, pattern, record, text } from '../field-checks.ts';
import type { Fields } from '../field-checks.ts';
import { checkFramedPicture } from '../styles/player-overrides.ts';
import type { FramedPicture } from '../styles/player-overrides.ts';
import type { OsuScore } from '../api-osu.ts';

/** The name of a row: a score of the website (`s:`), a local replay (`r:`) or a row of the user's own (`a:`). */
export type RowId = `s:${number}` | `r:${string}` | `a:${string}`;

/** What of a row can be typed in; a field not present follows the row's source. */
export interface RowEdit {
  /** Whether the row is listed; absent: listed, except the score of the website that is this replay. */
  shown?: boolean;
  name?: string;
  avatar?: FramedPicture;
  /** An ISO 3166-1 alpha-2 code, upper case; null: no country. */
  country?: string | null;
  /** The total score, in the units of the client the row's score was set on. */
  score?: number;
  /** 0–1. */
  accuracy?: number;
  combo?: number;
  /** Acronyms written together (`HDDT`), upper case. */
  mods?: string;
  pp?: number;
}

/** A row the user made: its values are its own, there is no source to follow. */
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
  country?: string | null;
}

/** The rows a leaderboard clip changed. */
export interface BoardRows {
  /** What was typed for a row, by the row's id; a row of the user's own has only `shown` here. */
  edits: Record<string, RowEdit>;
  added: AddedRow[];
}

/** The fields of a row that hold a value to type (everything but `shown`). */
export const ROW_VALUE_FIELDS = [
  'name',
  'avatar',
  'country',
  'score',
  'accuracy',
  'combo',
  'mods',
  'pp',
] as const;

/** What a row may hold: the limits of the values and of the lists. */
export const BOARD_ROWS_LIMITS = Object.freeze({
  /** Rows with something typed for them. */
  edited: 200,
  added: 100,
  name: 40,
  score: Object.freeze({ min: 0, max: 99_999_999_999 }),
  accuracy: Object.freeze({ min: 0, max: 1 }),
  combo: Object.freeze({ min: 0, max: 99_999 }),
  mods: 16,
  pp: Object.freeze({ min: 0, max: 100_000 }),
});

/** A row's id. */
const ROW_ID = /^(?:s:[1-9]\d{0,15}|r:[0-9a-f]{8,64}|a:[A-Za-z0-9_-]{1,24})$/;
/** The id an added row has inside its leaderboard. */
const ADDED_ID = /^[A-Za-z0-9_-]{1,24}$/;
/** Mods as typed: acronyms written together, upper case. */
const ROW_MODS = /^[A-Z0-9]{0,16}$/;
const COUNTRY_CODE = /^[A-Z]{2}$/;

/** The id of the row of the website's score `score`. */
export function rowIdOfScore(score: Readonly<Pick<OsuScore, 'scoreId'>>): RowId {
  return `s:${score.scoreId}`;
}

/** The id of the added row `row`. */
export function rowIdOfAdded(row: Readonly<Pick<AddedRow, 'id'>>): RowId {
  return `a:${row.id}`;
}

/** Whether `id` names a row. */
export function isRowId(id: string): id is RowId {
  return ROW_ID.test(id);
}

/** The acronyms a mods text writes together (`HDDT` is `HD`, `DT`). */
export function modsOfText(mods: string): string[] {
  return mods.match(/.{1,2}/g) ?? [];
}

function checkMods(value: unknown, path: string): void {
  pattern(value, path, ROW_MODS, 'up to 16 capital letters or digits');
}

function checkCountry(value: unknown, path: string): void {
  if (value !== null) pattern(value, path, COUNTRY_CODE, 'a country code of two capital letters');
}

/** Checks the fields `fields` of a row edit that hold a value to type. */
function checkValues(fields: Fields, path: string): void {
  const at = (field: string): string => `${path}.${field}`;
  const { score, accuracy, combo, pp } = BOARD_ROWS_LIMITS;
  if (fields.name !== undefined) text(fields.name, at('name'), BOARD_ROWS_LIMITS.name);
  if (fields.avatar !== undefined) checkFramedPicture(fields.avatar, at('avatar'));
  if (fields.country !== undefined) checkCountry(fields.country, at('country'));
  if (fields.score !== undefined) integer(fields.score, at('score'), score.min, score.max);
  if (fields.accuracy !== undefined)
    number(fields.accuracy, at('accuracy'), accuracy.min, accuracy.max);
  if (fields.combo !== undefined) integer(fields.combo, at('combo'), combo.min, combo.max);
  if (fields.mods !== undefined) checkMods(fields.mods, at('mods'));
  if (fields.pp !== undefined) number(fields.pp, at('pp'), pp.min, pp.max);
}

/** Throws `Invalid` unless `value` is the typed values of one row (at least one field). */
export function checkRowEdit(value: unknown, path: string): void {
  const fields = object(value, path, [], ['shown', ...ROW_VALUE_FIELDS]);
  if (Object.keys(fields).length === 0) fail(path, 'left out when it has no field');
  if (fields.shown !== undefined && typeof fields.shown !== 'boolean')
    fail(`${path}.shown`, 'true or false');
  checkValues(fields, path);
}

function checkAddedRow(value: unknown, path: string): void {
  const fields = object(
    value,
    path,
    ['id', 'name', 'score', 'accuracy', 'combo', 'mods', 'pp'],
    ['avatar', 'country'],
  );
  pattern(fields.id, `${path}.id`, ADDED_ID, 'letters, digits, - and _, up to 24');
  text(fields.name, `${path}.name`, BOARD_ROWS_LIMITS.name);
  const { score, accuracy, combo, pp } = BOARD_ROWS_LIMITS;
  integer(fields.score, `${path}.score`, score.min, score.max);
  number(fields.accuracy, `${path}.accuracy`, accuracy.min, accuracy.max);
  integer(fields.combo, `${path}.combo`, combo.min, combo.max);
  checkMods(fields.mods, `${path}.mods`);
  if (fields.pp !== null) number(fields.pp, `${path}.pp`, pp.min, pp.max);
  if (fields.avatar !== undefined) checkFramedPicture(fields.avatar, `${path}.avatar`);
  if (fields.country !== undefined) checkCountry(fields.country, `${path}.country`);
}

/**
 * Throws `Invalid` at the first field of `value` that is not part of `BoardRows`: each of its
 * kind and within its limits (nothing is filled in or clamped), the rows' ids once each, and at
 * least one edit or added row (an empty set is not stored).
 */
export function checkBoardRows(value: unknown, path: string): void {
  const fields = object(value, path, ['edits', 'added']);
  const edits = record(fields.edits, `${path}.edits`, BOARD_ROWS_LIMITS.edited, ROW_ID, 'row ids');
  for (const [id, edit] of Object.entries(edits)) checkRowEdit(edit, `${path}.edits.${id}`);
  const added = list(fields.added, `${path}.added`, BOARD_ROWS_LIMITS.added);
  const names = new Set<string>();
  added.forEach((row, index) => {
    checkAddedRow(row, `${path}.added[${index}]`);
    const { id } = row as AddedRow;
    if (names.has(id)) fail(`${path}.added[${index}].id`, 'different from the others');
    names.add(id);
  });
  if (Object.keys(edits).length === 0 && added.length === 0)
    fail(path, 'left out when it has no row');
}

/** Whether `rows` changes nothing. */
export function noRows(rows: Readonly<BoardRows> | undefined): boolean {
  return rows === undefined || (Object.keys(rows.edits).length === 0 && rows.added.length === 0);
}

/** The files the framed pictures of `rows` name (none for a picture switched off). */
export function boardRowsPictures(rows: Readonly<BoardRows> | undefined): AssetRef[] {
  if (rows === undefined) return [];
  const found: AssetRef[] = [];
  for (const edit of Object.values(rows.edits))
    if (edit.avatar?.asset != null) found.push(edit.avatar.asset);
  for (const row of rows.added) if (row.avatar?.asset != null) found.push(row.avatar.asset);
  return found;
}
