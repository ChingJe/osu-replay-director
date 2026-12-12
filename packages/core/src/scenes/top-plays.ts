/**
 * The best scores a results card lists, as its user changed them: a score left off or listed
 * again, a value typed for a score (its beatmap, difficulty, cover, grade, mods, accuracy, combo,
 * pp or date) and scores of the user's own. They belong to the card clip they are stored on: no
 * other card follows them, a layout preset does not keep them and a split copies them. A card
 * with none lists the player's best scores as the website gives them.
 *
 * They are a list of scores as any other (`scores/score-rows.ts`): every score, one of the
 * website's or one the user added, has the same values, starts with its own and shows what was
 * typed over them. This module says only which values a best score has and what each may hold.
 */

import type { ReplayGrade } from '../api-library.ts';
import type { AssetRef } from '../asset-refs.ts';
import { integer, number, text } from '../field-checks.ts';
import {
  checkRowEdit,
  checkRowGrade,
  checkRowMods,
  checkScoreRows,
  noScoreRows,
  rowPictures,
} from '../scores/score-rows.ts';
import type { FieldCheck, RowId, ScoreRows, ScoreRowsSpec } from '../scores/score-rows.ts';
import { checkFramedPicture } from '../styles/player-overrides.ts';
import type { FramedPicture } from '../styles/player-overrides.ts';

/** What of a listed score can be typed in; a field not present shows what the score started with. */
export interface TopPlayEdit {
  /** Whether the score is listed; absent: listed. */
  shown?: boolean;
  /** The beatmap's name as the card writes it. */
  title?: string;
  /** The name of the difficulty. */
  version?: string;
  /** A picture of the user's in place of the beatmap's cover; with no file: no cover. */
  cover?: FramedPicture;
  grade?: ReplayGrade;
  /** Acronyms written together (`HDDT`), upper case; empty: no mods. */
  mods?: string;
  /** 0–1. */
  accuracy?: number;
  combo?: number;
  pp?: number;
  /** When the score was set: UTC, ms since 1970. */
  date?: number;
}

/**
 * A score the user made, with the values it started with: there is no source to follow, and it
 * has no difficulty, cover or date until one is typed. What is typed for it since is with the
 * typed values of the other scores (`TopPlays.edits`).
 */
export interface AddedTopPlay {
  /** What the score is called inside its card (its row id is `a:` and this). */
  id: string;
  title: string;
  mods: string;
  /** 0–1. */
  accuracy: number;
  pp: number;
  /** Absent (a score stored before scores had grades): the usual band of the accuracy it shows. */
  grade?: ReplayGrade;
  /** Absent: none. */
  combo?: number;
}

/** The best scores a results card changed. */
export type TopPlays = ScoreRows<TopPlayEdit, AddedTopPlay>;

/**
 * The fields of a score that hold a value to type (everything but `shown`), in the order they
 * are listed: every value a card gives a style of a best score.
 */
export const TOP_PLAY_VALUE_FIELDS = [
  'title',
  'version',
  'cover',
  'grade',
  'mods',
  'accuracy',
  'combo',
  'pp',
  'date',
] as const satisfies readonly (keyof TopPlayEdit)[];

/** What a list of best scores may hold: the limits of the values and of the lists. */
export const TOP_PLAYS_LIMITS = Object.freeze({
  /** Scores with something typed for them. */
  edited: 200,
  added: 100,
  title: 80,
  version: 80,
  accuracy: Object.freeze({ min: 0, max: 1 }),
  combo: Object.freeze({ min: 0, max: 99_999 }),
  pp: Object.freeze({ min: 0, max: 100_000 }),
  /**
   * The first day of 2007 to the last of 2099, UTC: fixed, so that a date is valid whatever the
   * clock of the computer that reads it says.
   */
  date: Object.freeze({ min: Date.UTC(2007, 0, 1), max: Date.UTC(2099, 11, 31, 23, 59, 59, 999) }),
});

/** A score's id: one of the website (`s:`) or one of the user's own (`a:`). */
const TOP_PLAY_ID = /^(?:s:[1-9]\d{0,15}|a:[A-Za-z0-9_-]{1,24})$/;

const { title, version, accuracy, combo, pp, date } = TOP_PLAYS_LIMITS;

/** The best scores of a card among the lists of scores: their ids, limits and values. */
const TOP_PLAYS_SPEC: ScoreRowsSpec = {
  ids: TOP_PLAY_ID,
  noun: 'score',
  limits: TOP_PLAYS_LIMITS,
  fields: {
    title: (value, path) => void text(value, path, title),
    version: (value, path) => void text(value, path, version),
    cover: checkFramedPicture,
    grade: checkRowGrade,
    mods: checkRowMods,
    accuracy: (value, path) => void number(value, path, accuracy.min, accuracy.max),
    combo: (value, path) => void integer(value, path, combo.min, combo.max),
    pp: (value, path) => void number(value, path, pp.min, pp.max),
    date: (value, path) => void integer(value, path, date.min, date.max),
  } satisfies Record<(typeof TOP_PLAY_VALUE_FIELDS)[number], FieldCheck>,
  added: { required: ['title', 'mods', 'accuracy', 'pp'], optional: ['grade', 'combo'] },
};

/** Whether `id` names a score of a list of best scores. */
export function isTopPlayId(id: string): id is RowId {
  return TOP_PLAY_ID.test(id);
}

/** Throws `Invalid` unless `value` is the typed values of one score (at least one field). */
export function checkTopPlayEdit(value: unknown, path: string): void {
  checkRowEdit(TOP_PLAYS_SPEC, value, path);
}

/**
 * Throws `Invalid` at the first field of `value` that is not part of `TopPlays`: each of its kind
 * and within its limits (nothing is filled in or clamped), the scores' ids once each, and at least
 * one edit or added score (an empty set is not stored).
 */
export function checkTopPlays(value: unknown, path: string): void {
  checkScoreRows(TOP_PLAYS_SPEC, value, path);
}

/** Whether `topPlays` changes nothing. */
export function noTopPlays(topPlays: Readonly<TopPlays> | undefined): boolean {
  return noScoreRows(topPlays);
}

/** The fields of a best score that hold a picture. */
export const TOP_PLAY_PICTURE_FIELDS = ['cover'] as const;

/** The files the covers typed for the scores of `topPlays` name (none for a cover switched off). */
export function topPlaysPictures(topPlays: Readonly<TopPlays> | undefined): AssetRef[] {
  return rowPictures(topPlays, TOP_PLAY_PICTURE_FIELDS);
}
