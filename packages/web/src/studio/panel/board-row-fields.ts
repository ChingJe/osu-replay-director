/**
 * What a row of a leaderboard has to type: its name, picture, score, accuracy, combo, mods and pp,
 * each with what its source gives until a value is typed, and the edits that write them (the Rows
 * list is the one list of scores `score-list.ts` makes). A value is written to every selected row
 * of every selected leaderboard that lists it, in one step of the history; a value typed that is
 * the source's own is no edit.
 */

import { BOARD_ROWS_LIMITS } from '@ord/core';
import type { FramedPicture, LeaderboardRow, RowId } from '@ord/core';
import type { RowEdit } from '@ord/core';
import { pictureControl } from '../../ui/player-controls.ts';
import { NUMBER_KINDS, wholeNumber } from '../../ui/player-numbers.ts';
import type { NumberKind } from '../../ui/player-numbers.ts';
import type { BoardView } from './board-rows.ts';
import type { ListChange, ListField, ScoreListKind, Target } from './score-list.ts';
import { parseMods } from './row-field-rules.ts';

/** How a field of a row is typed as text, before it is told whether it is a number. */
type TextKind = Omit<NonNullable<ListField<LeaderboardRow>['text']>, 'number'>;

/** A field of a row that holds a value to type. */
type FieldKey = 'name' | 'avatar' | 'score' | 'accuracy' | 'combo' | 'mods' | 'pp';

const LABELS: Readonly<Record<FieldKey, string>> = {
  name: 'Name',
  avatar: 'Picture',
  score: 'Score',
  accuracy: 'Accuracy',
  combo: 'Combo',
  mods: 'Mods',
  pp: 'pp',
};

/** The fields in the order they are listed. */
const FIELDS: readonly FieldKey[] = ['name', 'avatar', 'score', 'accuracy', 'combo', 'mods', 'pp'];

const SCORE = wholeNumber(BOARD_ROWS_LIMITS.score, false);
const COMBO = wholeNumber(BOARD_ROWS_LIMITS.combo, false);
const NUMBERS: Readonly<Record<'score' | 'accuracy' | 'combo' | 'pp', NumberKind>> = {
  score: SCORE,
  accuracy: NUMBER_KINDS.accuracy!,
  combo: COMBO,
  pp: NUMBER_KINDS.pp!,
};

/** How each text field is typed. */
const KINDS: Readonly<Record<Exclude<FieldKey, 'avatar'>, TextKind>> = {
  name: {
    maxLength: BOARD_ROWS_LIMITS.name,
    format: String,
    parse: (raw) => raw,
    of: (row) => row.username,
  },
  score: numberKind('score', (row) => row.total),
  accuracy: numberKind('accuracy', (row) => row.accuracy),
  combo: numberKind('combo', (row) => row.maxCombo),
  mods: {
    maxLength: 16,
    format: (value) => (value === '' ? 'none' : String(value)),
    parse: parseMods,
    of: (row) => row.mods.filter((mod) => mod !== 'CL').join(''),
  },
  pp: numberKind('pp', (row) => row.pp),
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

/**
 * What the row has typed for `field` (undefined: it follows its source). A row of the user's own
 * has no source to follow: the field holds the value typed for it, else the one it was added with.
 */
function typedOf(view: BoardView, entry: { id: RowId; origin: string }, field: string): unknown {
  const typed = (view.clip.rows?.edits[entry.id] as Record<string, unknown> | undefined)?.[field];
  if (typed !== undefined || entry.origin !== 'added') return typed;
  const row = view.clip.rows?.added.find((added) => `a:${added.id}` === entry.id);
  return (row as unknown as Record<string, unknown> | undefined)?.[field];
}

/** The picture field of the selected rows: the picture's control and its framing. */
function pictureField(
  ctx: Parameters<NonNullable<ScoreListKind<LeaderboardRow, BoardView>['picture']>>[0],
  _field: ListField<LeaderboardRow>,
  targets: readonly Target<LeaderboardRow, BoardView>[],
  change: ListChange,
): { control: HTMLElement; below: HTMLElement | null } {
  const typed = targets.map((target) => typedOf(target.view, target.entry, 'avatar'));
  const mixed = typed.some((value) => JSON.stringify(value) !== JSON.stringify(typed[0]));
  const own = typed[0] as FramedPicture | undefined;
  const built = pictureControl({
    field: 'avatar',
    value: mixed ? 'mixed' : own,
    files: ctx.files,
    framing: targets.length === 1,
    // Rows of the user's own and the library's replays have no picture of the website.
    dataLabel: targets.every(
      (target) => target.entry.origin === 'added' || target.entry.origin === 'local',
    )
      ? 'None'
      : 'Website',
    toast: (message) => ctx.state.say(message),
    choose: (asset) => change({ avatar: { asset, frame: { x: 0, y: 0, scale: 1 } } }, []),
    none: () => change({ avatar: { asset: null, frame: { x: 0, y: 0, scale: 1 } } }, []),
    frame: (frame) => {
      if (own?.asset != null) change({ avatar: { asset: own.asset, frame } }, []);
    },
  });
  return { control: built.control, below: built.framing };
}

/** The fields of a row, as the list types them. */
const ROW_FIELDS: readonly ListField<LeaderboardRow>[] = FIELDS.map((key) => ({
  key,
  label: LABELS[key],
  ...(key === 'avatar'
    ? {}
    : {
        text: {
          ...KINDS[key],
          number: key !== 'name',
        },
      }),
}));

/** What a new row starts with: the values a row added with the plus button has. */
const NEW_ROW = {
  name: 'New player',
  score: 1_000_000,
  accuracy: 0.98,
  combo: 1000,
  mods: '',
  pp: 300,
} as const;

/** A name for a row the user adds: unique among the rows of a leaderboard. */
function newRowName(): string {
  return `n${Math.random().toString(36).slice(2, 10)}`;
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
    fields: 'What this row shows. A typed value wins over the score’s own.',
    fieldsSeveral: (scores, clips) =>
      `One edit sets the value in each of the ${scores} selected rows (on ${clips} leaderboards).`,
  },
  resetTips: {
    changed: 'Back to the scores as they come: every tick, typed value and added row',
    clean: 'Every row is as it comes',
  },
  nameOf: (row) => row.username,
  typed: typedOf,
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
    add: (clips) => {
      const id = newRowName();
      return {
        edit: { op: 'addRows', clips: [...clips], row: { id, ...NEW_ROW } },
        id: `a:${id}`,
      };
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
