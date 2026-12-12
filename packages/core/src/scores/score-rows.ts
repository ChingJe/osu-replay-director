/**
 * A list of scores as a clip changed it: the rows of a leaderboard and the best scores of a
 * results card are the same thing. Every row has the values it starts with (a score of the
 * website's, a replay of the library's, or what a row the user added was given when it was added)
 * and the values typed for it, which lie over them: a value put back shows the one the row
 * started with again. What is stored is only what the clip changed (`ScoreRows`): the values
 * typed, by the row's id, and the rows it added with the values they started with.
 *
 * A row is named by what it is, not where it lies: a score of the website by its id, so that a row
 * that leaves the list keeps what was typed for it and takes it up again when it returns.
 *
 * The two lists differ only in which values a row has (`ScoreRowsSpec`); the rules here are the
 * same for both, so that they cannot drift apart.
 */

import type { ReplayGrade } from '../api-library.ts';
import type { OsuScore } from '../api-osu.ts';
import type { AssetRef } from '../asset-refs.ts';
import { copyData, fail, list, object, oneOf, pattern, record } from '../field-checks.ts';
import type { FramedPicture } from '../styles/player-overrides.ts';

/** The name of a row: a score of the website (`s:`), a local replay (`r:`) or a row of the user's own (`a:`). */
export type RowId = `s:${number}` | `r:${string}` | `a:${string}`;

/**
 * What a clip changed of a list of scores: `edits` holds what was typed for a row (and whether it
 * is listed), by the row's id, for every kind of row; `added` holds the rows the clip added, each
 * with the values it started with.
 */
export interface ScoreRows<E, A> {
  edits: Record<string, E>;
  added: A[];
}

/** The part of a typed row every list has: whether the row is listed. */
interface Listed {
  shown?: boolean;
}

/** The part of an added row every list has: what it is called inside its list (its row id is `a:` and this). */
interface Named {
  id: string;
}

/** The grades a row can show, best first. */
export const ROW_GRADES: readonly ReplayGrade[] = ['XH', 'X', 'SH', 'S', 'A', 'B', 'C', 'D', 'F'];

/** The id an added row has inside its list. */
const ADDED_ID = /^[A-Za-z0-9_-]{1,24}$/;
/** The most mods a row writes. */
const MAX_ROW_MODS = 8;
/** One mod as a row writes it: its acronym, upper case. */
const ROW_MOD = /^[A-Z0-9]{2}$/;
/** Mods as typed: acronyms written together, upper case. */
const ROW_MODS = new RegExp(`^(?:[A-Z0-9]{2}){0,${MAX_ROW_MODS}}$`);

/** A check of one value: throws `Invalid` unless `value` is one the field holds. */
export type FieldCheck = (value: unknown, path: string) => void;

/** What tells the rows of one kind of list from another's: its ids, limits and values. */
export interface ScoreRowsSpec {
  /** What the id of a row of the list looks like. */
  readonly ids: RegExp;
  /** What one row is called in a message (`row`, `score`). */
  readonly noun: string;
  /** How many rows may have something typed for them, and how many may be added. */
  readonly limits: Readonly<{ edited: number; added: number }>;
  /** The values a row has that can be typed, each with its check, in the order they are listed. */
  readonly fields: Readonly<Record<string, FieldCheck>>;
  /**
   * The values an added row starts with: those it always has and those it may have, by the names
   * of `fields`; a value that is checked otherwise than the typed one has its own check.
   */
  readonly added: Readonly<{
    required: readonly string[];
    optional: readonly string[];
    checks?: Readonly<Record<string, FieldCheck>>;
  }>;
}

/** The id of the row of the website's score `score`. */
export function rowIdOfScore(score: Readonly<Pick<OsuScore, 'scoreId'>>): RowId {
  return `s:${score.scoreId}`;
}

/** The id of the added row `row`. */
export function rowIdOfAdded(row: Readonly<Named>): RowId {
  return `a:${row.id}`;
}

/** Whether `id` names a row the user added. */
export function isAddedRowId(id: string): boolean {
  return id.startsWith('a:');
}

/** The acronyms a mods text writes together (`HDDT` is `HD`, `DT`). */
export function modsOfText(mods: string): string[] {
  return mods.match(/.{1,2}/g) ?? [];
}

/**
 * The mods `acronyms` as a row writes them (see {@link modsOfText}): upper case, Classic (which
 * only marks a stable play) left out, at most {@link MAX_ROW_MODS} of them.
 */
export function textOfMods(acronyms: readonly string[]): string {
  return acronyms
    .map((acronym) => acronym.toUpperCase())
    .filter((acronym) => acronym !== 'CL' && ROW_MOD.test(acronym))
    .slice(0, MAX_ROW_MODS)
    .join('');
}

export function checkRowMods(value: unknown, path: string): void {
  pattern(
    value,
    path,
    ROW_MODS,
    `up to ${MAX_ROW_MODS} mods written together, each two capital letters or digits`,
  );
}

export function checkRowGrade(value: unknown, path: string): void {
  oneOf(value, path, ROW_GRADES);
}

/** Throws `Invalid` unless `value` is the typed values of one row of `spec` (at least one field). */
export function checkRowEdit(spec: ScoreRowsSpec, value: unknown, path: string): void {
  const fields = object(value, path, [], ['shown', ...Object.keys(spec.fields)]);
  if (Object.keys(fields).length === 0) fail(path, 'left out when it has no field');
  if (fields.shown !== undefined && typeof fields.shown !== 'boolean')
    fail(`${path}.shown`, 'true or false');
  for (const [field, check] of Object.entries(spec.fields)) {
    if (fields[field] !== undefined) check(fields[field], `${path}.${field}`);
  }
}

function checkAdded(spec: ScoreRowsSpec, value: unknown, path: string): void {
  const { required, optional, checks = {} } = spec.added;
  const fields = object(value, path, ['id', ...required], optional);
  pattern(fields.id, `${path}.id`, ADDED_ID, 'letters, digits, - and _, up to 24');
  for (const field of [...required, ...optional]) {
    if (fields[field] === undefined && optional.includes(field)) continue;
    (checks[field] ?? spec.fields[field]!)(fields[field], `${path}.${field}`);
  }
}

/**
 * Throws `Invalid` at the first field of `value` that is not part of the rows of `spec`: each of
 * its kind and within its limits (nothing is filled in or clamped), the rows' ids once each, and
 * at least one edit or added row (an empty set is not stored).
 */
export function checkScoreRows(spec: ScoreRowsSpec, value: unknown, path: string): void {
  const fields = object(value, path, ['edits', 'added']);
  const edits = record(
    fields.edits,
    `${path}.edits`,
    spec.limits.edited,
    spec.ids,
    `${spec.noun} ids`,
  );
  for (const [id, edit] of Object.entries(edits)) checkRowEdit(spec, edit, `${path}.edits.${id}`);
  const added = list(fields.added, `${path}.added`, spec.limits.added);
  const names = new Set<string>();
  added.forEach((row, index) => {
    checkAdded(spec, row, `${path}.added[${index}]`);
    const { id } = row as Named;
    if (names.has(id)) fail(`${path}.added[${index}].id`, 'different from the others');
    names.add(id);
  });
  if (Object.keys(edits).length === 0 && added.length === 0)
    fail(path, `left out when it has no ${spec.noun}`);
}

/** Whether `rows` changes nothing. */
export function noScoreRows(rows: Readonly<ScoreRows<unknown, unknown>> | undefined): boolean {
  return rows === undefined || (Object.keys(rows.edits).length === 0 && rows.added.length === 0);
}

/**
 * Sets what `set` holds on the row `id` of `rows` and puts back the fields of `reset`: a typed
 * value is stored with the row's id whatever kind of row it is, so the values an added row
 * started with stay as they were. False, changing nothing, when `id` names an added row `rows`
 * does not have.
 */
export function changeRow<E extends Listed>(
  rows: ScoreRows<E, Named>,
  id: RowId,
  set: Readonly<Partial<E>>,
  reset: readonly (keyof E)[],
): boolean {
  if (isAddedRowId(id) && !rows.added.some((row) => rowIdOfAdded(row) === id)) return false;
  const edit: Partial<E> = copyData(rows.edits[id] ?? {});
  for (const [field, value] of Object.entries(set) as [keyof E, E[keyof E] | undefined][]) {
    if (value !== undefined) edit[field] = copyData(value);
  }
  for (const field of reset) delete edit[field];
  if (Object.keys(edit).length === 0) delete rows.edits[id];
  else rows.edits[id] = edit as E;
  return true;
}

/**
 * Takes the added rows named in `ids` off `rows`, with what was typed for them. False, changing
 * nothing, when it has none of them.
 */
export function removeAddedRows(
  rows: ScoreRows<unknown, Named>,
  ids: ReadonlySet<string>,
): boolean {
  if (!rows.added.some((row) => ids.has(rowIdOfAdded(row)))) return false;
  rows.added = rows.added.filter((row) => !ids.has(rowIdOfAdded(row)));
  for (const id of ids) if (isAddedRowId(id)) delete rows.edits[id];
  return true;
}

/**
 * The files the pictures of `rows` name in the fields `fields` (a row's picture, a score's
 * cover), typed or of an added row; none for a picture switched off.
 */
export function rowPictures(
  rows: Readonly<ScoreRows<object, object>> | undefined,
  fields: readonly string[],
): AssetRef[] {
  if (rows === undefined) return [];
  const found: AssetRef[] = [];
  for (const row of [...Object.values(rows.edits), ...rows.added]) {
    for (const field of fields) {
      const picture = (row as Record<string, FramedPicture | undefined>)[field];
      if (picture?.asset != null) found.push(picture.asset);
    }
  }
  return found;
}

/**
 * Takes the pictures that are the file `sha256` off `rows` in the fields `fields`: the row shows
 * the picture it started with again. Whether any was.
 */
export function removeRowPictures(
  rows: ScoreRows<object, object>,
  fields: readonly string[],
  sha256: string,
): boolean {
  let removed = false;
  const strip = (row: object): void => {
    for (const field of fields) {
      const values = row as Record<string, FramedPicture | undefined>;
      if (values[field]?.asset?.sha256 !== sha256) continue;
      delete values[field];
      removed = true;
    }
  };
  for (const [id, edit] of Object.entries(rows.edits)) {
    strip(edit);
    if (Object.keys(edit).length === 0) delete rows.edits[id];
  }
  for (const row of rows.added) strip(row);
  return removed;
}

/** The grade of a row that has only an accuracy: the usual bands, whatever the hits were. */
export function gradeOfAccuracy(accuracy: number): ReplayGrade {
  if (accuracy >= 1) return 'X';
  if (accuracy >= 0.95) return 'S';
  if (accuracy >= 0.9) return 'A';
  if (accuracy >= 0.8) return 'B';
  if (accuracy >= 0.7) return 'C';
  return 'D';
}
