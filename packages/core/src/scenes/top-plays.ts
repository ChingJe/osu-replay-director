/**
 * The best scores a results card lists, as its user changed them: a score of the website left off
 * or listed again, a value of a score typed in (its beatmap, mods, accuracy or pp) and scores of
 * the user's own. They belong to the card clip they are stored on: no other card follows them, a
 * layout preset does not keep them and a split copies them. A card with none lists the player's
 * best scores as the website gives them.
 *
 * A score is named by what it is, not where it lies: a score of the website by its id, so that a
 * score that leaves the player's best scores keeps what was typed for it and takes it up again
 * when it returns.
 */

import type { OsuScore } from '../api-osu.ts';
import { fail, list, number, object, pattern, record, text } from '../field-checks.ts';
import type { Fields } from '../field-checks.ts';
import { checkRowMods } from '../widgets/board-rows.ts';
import type { RowId } from '../widgets/board-rows.ts';

/** What of a listed score can be typed in; a field not present follows the website's score. */
export interface TopPlayEdit {
  /** Whether the score is listed; absent: listed. */
  shown?: boolean;
  /** The beatmap's name as the card writes it. */
  title?: string;
  /** Acronyms written together (`HDDT`), upper case; empty: no mods. */
  mods?: string;
  /** 0–1. */
  accuracy?: number;
  pp?: number;
}

/** A score the user made: its values are its own, there is no source to follow. */
export interface AddedTopPlay {
  /** What the score is called inside its card (its row id is `a:` and this). */
  id: string;
  title: string;
  mods: string;
  /** 0–1. */
  accuracy: number;
  pp: number;
}

/** The best scores a results card changed. */
export interface TopPlays {
  /** What was typed for a score, by its row id; a score of the user's own has only `shown` here. */
  edits: Record<string, TopPlayEdit>;
  added: AddedTopPlay[];
}

/** The fields of a score that hold a value to type (everything but `shown`). */
export const TOP_PLAY_VALUE_FIELDS = ['title', 'mods', 'accuracy', 'pp'] as const;

/** What a list of best scores may hold: the limits of the values and of the lists. */
export const TOP_PLAYS_LIMITS = Object.freeze({
  /** Scores with something typed for them. */
  edited: 200,
  added: 100,
  title: 80,
  accuracy: Object.freeze({ min: 0, max: 1 }),
  pp: Object.freeze({ min: 0, max: 100_000 }),
});

/** A score's id: one of the website (`s:`) or one of the user's own (`a:`). */
const TOP_PLAY_ID = /^(?:s:[1-9]\d{0,15}|a:[A-Za-z0-9_-]{1,24})$/;
/** The id an added score has inside its card. */
const ADDED_ID = /^[A-Za-z0-9_-]{1,24}$/;

/** Whether `id` names a score of a list of best scores. */
export function isTopPlayId(id: string): id is RowId {
  return TOP_PLAY_ID.test(id);
}

/** The id of the website's score `score`. */
export function topPlayIdOfScore(score: Readonly<Pick<OsuScore, 'scoreId'>>): RowId {
  return `s:${score.scoreId}`;
}

/** The id of the added score `play`. */
export function topPlayIdOfAdded(play: Readonly<Pick<AddedTopPlay, 'id'>>): RowId {
  return `a:${play.id}`;
}

/** Checks the fields of a score edit that hold a value to type. */
function checkValues(fields: Fields, path: string): void {
  const at = (field: string): string => `${path}.${field}`;
  const { title, accuracy, pp } = TOP_PLAYS_LIMITS;
  if (fields.title !== undefined) text(fields.title, at('title'), title);
  if (fields.mods !== undefined) checkRowMods(fields.mods, at('mods'));
  if (fields.accuracy !== undefined)
    number(fields.accuracy, at('accuracy'), accuracy.min, accuracy.max);
  if (fields.pp !== undefined) number(fields.pp, at('pp'), pp.min, pp.max);
}

/** Throws `Invalid` unless `value` is the typed values of one score (at least one field). */
export function checkTopPlayEdit(value: unknown, path: string): void {
  const fields = object(value, path, [], ['shown', ...TOP_PLAY_VALUE_FIELDS]);
  if (Object.keys(fields).length === 0) fail(path, 'left out when it has no field');
  if (fields.shown !== undefined && typeof fields.shown !== 'boolean')
    fail(`${path}.shown`, 'true or false');
  checkValues(fields, path);
}

function checkAdded(value: unknown, path: string): void {
  const fields = object(value, path, ['id', 'title', 'mods', 'accuracy', 'pp']);
  pattern(fields.id, `${path}.id`, ADDED_ID, 'letters, digits, - and _, up to 24');
  text(fields.title, `${path}.title`, TOP_PLAYS_LIMITS.title);
  checkRowMods(fields.mods, `${path}.mods`);
  const { accuracy, pp } = TOP_PLAYS_LIMITS;
  number(fields.accuracy, `${path}.accuracy`, accuracy.min, accuracy.max);
  number(fields.pp, `${path}.pp`, pp.min, pp.max);
}

/**
 * Throws `Invalid` at the first field of `value` that is not part of `TopPlays`: each of its kind
 * and within its limits (nothing is filled in or clamped), the scores' ids once each, and at least
 * one edit or added score (an empty set is not stored).
 */
export function checkTopPlays(value: unknown, path: string): void {
  const fields = object(value, path, ['edits', 'added']);
  const edits = record(
    fields.edits,
    `${path}.edits`,
    TOP_PLAYS_LIMITS.edited,
    TOP_PLAY_ID,
    'score ids',
  );
  for (const [id, edit] of Object.entries(edits)) checkTopPlayEdit(edit, `${path}.edits.${id}`);
  const added = list(fields.added, `${path}.added`, TOP_PLAYS_LIMITS.added);
  const names = new Set<string>();
  added.forEach((play, index) => {
    checkAdded(play, `${path}.added[${index}]`);
    const { id } = play as AddedTopPlay;
    if (names.has(id)) fail(`${path}.added[${index}].id`, 'different from the others');
    names.add(id);
  });
  if (Object.keys(edits).length === 0 && added.length === 0)
    fail(path, 'left out when it has no score');
}

/** Whether `topPlays` changes nothing. */
export function noTopPlays(topPlays: Readonly<TopPlays> | undefined): boolean {
  return (
    topPlays === undefined ||
    (Object.keys(topPlays.edits).length === 0 && topPlays.added.length === 0)
  );
}
