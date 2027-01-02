/**
 * What a row of a leaderboard has to type: its name, picture, grade, mods, accuracy, combo,
 * misses, pp and score, the same nine for every row, each with the value the row started with
 * until one is typed, and the edits that write them (the Rows list is the one list of scores
 * `score-list.ts` makes). A value is written to every selected row of every selected leaderboard
 * that lists it, in one step of the history; a value typed that is the one the row started with
 * is no edit. Which of the nine a leaderboard can type is up to its style and the order its board
 * is ranked by (`boardRowFieldsOf`).
 */

import {
  BOARD_ROWS_LIMITS,
  ROW_GRADES,
  ROW_VALUE_FIELDS,
  acronymsInWrittenOrder,
  boardQueryOf,
  boardRowFieldsOf,
} from '@ord/core';
import type {
  AddedRow,
  BoardQuery,
  FramedPicture,
  LeaderboardRow,
  RowEdit,
  FrameShape,
} from '@ord/core';
import { playOf, shapeOf, styledOwnerOf } from '@ord/core/edit';
import type { ElementClip, TimelineEdit } from '@ord/core/edit';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { pictureControl } from '../../ui/player-controls.ts';
import { NUMBER_KINDS, wholeNumber } from '../../ui/player-numbers.ts';
import { elementClipOf } from '../timeline/key-model.ts';
import type { NumberKind } from '../../ui/player-numbers.ts';
import type { BoardView } from './board-rows.ts';
import type { ListChange, ListChangeEach, ListField, ScoreListKind, Target } from './score-list.ts';
import { NO_MODS_TEXT, groupedNumber, parseMods, percentNumber } from './row-field-rules.ts';

/** How a field of a row is typed as text, before it is told whether it is a number. */
type TextKind = Omit<NonNullable<ListField<LeaderboardRow>['text']>, 'number'>;

/** A field of a row that holds a value to type. */
type FieldKey = (typeof ROW_VALUE_FIELDS)[number];
/** The fields typed as text. */
type TextKey = Exclude<FieldKey, 'avatar' | 'grade'>;

const LABELS: Readonly<Record<FieldKey, string>> = {
  name: 'Name',
  avatar: 'Picture',
  grade: 'Grade',
  mods: 'Mods',
  accuracy: 'Accuracy',
  combo: 'Combo',
  misses: 'Misses',
  pp: 'pp',
  score: 'Score',
};

/** How each number is typed, and written as the lists write it: `1,000,000`, `98.12%`, `1,412x`. */
const NUMBERS: Readonly<Record<'score' | 'accuracy' | 'combo' | 'misses' | 'pp', NumberKind>> = {
  score: groupedNumber(wholeNumber(BOARD_ROWS_LIMITS.score, false)),
  accuracy: percentNumber(NUMBER_KINDS.accuracy!),
  combo: groupedNumber(wholeNumber(BOARD_ROWS_LIMITS.combo, false), 'x'),
  misses: groupedNumber(wholeNumber(BOARD_ROWS_LIMITS.misses, false)),
  pp: NUMBER_KINDS.pp!,
};

/** How each text field is typed. */
const KINDS: Readonly<Record<TextKey, TextKind>> = {
  name: {
    maxLength: BOARD_ROWS_LIMITS.name,
    format: String,
    parse: (raw) => raw,
    of: (row) => row.username,
  },
  mods: {
    maxLength: 16,
    format: (value) => (value === '' ? NO_MODS_TEXT : String(value)),
    parse: parseMods,
    of: (row) =>
      acronymsInWrittenOrder(row.mods)
        .filter((mod) => mod !== 'CL')
        .join(''),
  },
  accuracy: numberKind('accuracy', (row) => row.accuracy),
  combo: numberKind('combo', (row) => row.maxCombo),
  misses: numberKind('misses', (row) => row.misses),
  pp: numberKind('pp', (row) => row.pp),
  score: numberKind('score', (row) => row.total),
};

function numberKind(
  key: keyof typeof NUMBERS,
  of: (row: LeaderboardRow) => number | null,
): TextKind {
  const kind = NUMBERS[key];
  return {
    maxLength: 16,
    format: (value) => kind.format(Number(value)),
    parse: (raw) => {
      const value = kind.parse(raw);
      return value === null ? undefined : value;
    },
    of,
  };
}

/** The picture field of the selected rows: the picture's control and its framing. */
function pictureField(
  ctx: Parameters<ScoreListKind<LeaderboardRow, BoardView>['picture']>[0],
  _field: ListField<LeaderboardRow>,
  targets: readonly Target<LeaderboardRow, BoardView>[],
  change: ListChange,
  each: ListChangeEach,
  off: boolean,
): { control: HTMLElement; below: HTMLElement | null } {
  // The picture the row shows of its own: the one typed, else the one a row was added with.
  const built = pictureControl({
    field: 'avatar',
    targets: targets.map((target) => ({
      picture: target.entry.row.typed?.avatar as FramedPicture | undefined,
    })),
    noun: 'selected rows',
    files: ctx.files,
    framing: !off,
    // A row of the user's own has no picture of the website, and a library replay has one only
    // where its name is a player the play knows (`LeaderboardRow.pictureOf`).
    dataLabel: targets.every(
      (target) =>
        target.entry.origin === 'added' ||
        (target.entry.origin === 'local' && target.entry.row.pictureOf === undefined),
    )
      ? 'None'
      : 'Website',
    toast: (message) => ctx.state.say(message),
    choose: (asset) => change({ avatar: { asset, frame: { x: 0, y: 0, scale: 1 } } }, []),
    none: () => change({ avatar: { asset: null, frame: { x: 0, y: 0, scale: 1 } } }, []),
    frames: (writes) =>
      each(writes.map(({ target, picture }) => ({ target, set: { avatar: picture } }))),
  });
  return { control: built.control, below: built.framing };
}

/** The grade of a row: one of the nine, or the band of its accuracy while it has none of its own. */
const GRADE_CHOICE: NonNullable<ListField<LeaderboardRow>['choice']> = {
  options: ROW_GRADES,
  of: (row) => row.grade,
  derived: (entry) => entry.gradeFollowsAccuracy,
};

/** The fields of a row, as the list types them, in the order a row's values are listed. */
const ROW_FIELDS: readonly ListField<LeaderboardRow>[] = ROW_VALUE_FIELDS.map((key) => {
  const field = { key, label: LABELS[key] };
  if (key === 'avatar') return field;
  if (key === 'grade') return { ...field, choice: GRADE_CHOICE };
  return { ...field, text: { ...KINDS[key], number: key !== 'name' } };
});

/** The clip's query of its board: what it asks for, and the rows it changed. */
export function boardQueryOfClip(clip: Readonly<ElementClip>, shape: FrameShape): BoardQuery {
  return boardQueryOf(currentStyles(), { ...styledOwnerOf(clip, shape), rows: clip.rows });
}

/** What the Rows list says of itself and how it edits a leaderboard. */
export const ROWS_KIND: ScoreListKind<LeaderboardRow, BoardView> = {
  name: 'rows',
  field: 'row',
  studio: 'rows',
  title: 'Rows',
  noun: { one: 'row', many: 'rows' },
  fields: ROW_FIELDS,
  tips: {
    section:
      'Untick a row to leave it off; select a row (Ctrl or Shift for more) to change what it shows. These rows belong to this leaderboard; a layout preset does not keep them.',
    several:
      'The rows of the selected leaderboards; a score of the website is the same row in each. A change is written to the leaderboards that list the row.',
    fields: 'What this row shows on this clip. A typed value wins over the starting value.',
    fieldsSeveral: (scores, clips) =>
      `One edit sets the value in each of the ${scores} selected rows (on ${clips} leaderboards).`,
  },
  resetTips: {
    changed: 'Back to the scores as they come: every tick, typed value and added row',
    clean: 'Every row is as it comes',
  },
  nameOf: (row) => row.username,
  typed: (view, entry, field) =>
    (view.clip.rows?.edits[entry.id] as Record<string, unknown> | undefined)?.[field],
  typable: (view) => boardRowFieldsOf(currentStyles(), view.clip.styleId, view.order),
  playPlace: (ctx, id) => {
    const clip = elementClipOf(ctx.state.timeline, id);
    return clip === undefined
      ? null
      : ctx.playEndPlace(boardQueryOfClip(clip, shapeOf(ctx.state.timeline)), playOf(clip));
  },
  added: {
    place: 'The player’s place at the end',
    unknown: 'The player’s place at the end is not known.',
  },
  changed: (view) => view.clip.rows !== undefined,
  edit: {
    set: (changes) => ({
      op: 'setRows',
      changes: changes.map((change) => ({
        clip: change.clip,
        row: change.row,
        ...(change.set === undefined ? {} : { set: change.set as Partial<RowEdit> }),
        ...(change.reset === undefined ? {} : { reset: [...change.reset] as (keyof RowEdit)[] }),
      })),
    }),
    add: (ctx, views) => {
      const plays = [...new Set(views.map((view) => playOf(view.clip)))].map((play) => ({
        clips: views.filter((view) => playOf(view.clip) === play).map((view) => view.clip.id),
        newRow: ctx.newRow(play),
      }));
      if (plays.some(({ newRow }) => newRow === null)) return null;
      return (id) =>
        plays.map(({ clips, newRow }): TimelineEdit => ({
          op: 'addRows',
          clips,
          row: newRow!(id) satisfies AddedRow,
        }));
    },
    remove: (clips, rows) => ({ op: 'removeRows', clips: [...clips], rows: [...rows] }),
    reset: (clips) => ({ op: 'resetRows', clips: [...clips] }),
  },
  picture: pictureField,
  sameName: {
    // The name a row's source gives it; a row of the user's own has the one it shows.
    nameOf: (row) => {
      const { entry } = row.per[0]!;
      return entry.origin === 'added' ? entry.row.username : entry.source.username;
    },
    tip: 'Select the rows with the same name',
  },
};
