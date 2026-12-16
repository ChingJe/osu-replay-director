/**
 * Which values of a row a clip can type: those its style shows (told from the names the style's
 * pack reads in the rows), and always the value the list is ranked by, which decides where the
 * row stands whether or not the style writes it. A value the style does not show is not typed
 * (the inspector greys it); what was typed for it stays with the clip. A clip whose style is not
 * installed, or is not made of a pack, can type every value: what draws it is not known.
 */
import { describe, expect, it } from 'vitest';
import type { OsuScore } from '../src/api-osu.ts';
import {
  boardRowFieldsOf,
  rowFieldEditable,
  rowFieldEditableInAny,
  topPlayFieldsOf,
} from '../src/style-packs/row-fields.ts';
import { sceneDataForCard } from '../src/scenes/player-values.ts';
import { topPlayEntries } from '../src/scenes/top-plays-shown.ts';
import type { TopPlayEntry } from '../src/scenes/top-plays-shown.ts';
import type { TopPlayEdit } from '../src/scenes/top-plays.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { BOARD_ROW_FIELDS, TOP_PLAY_FIELDS } from '../src/style-packs/row-reads.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import type { StyleDefinition, StyleReads } from '../src/styles/registry.ts';
import { boardRowEntries } from '../src/widgets/board-row-entries.ts';
import type { BoardRowEntry } from '../src/widgets/board-row-entries.ts';
import type { AddedRow, RowEdit } from '../src/widgets/board-rows.ts';
import { rankingOrder } from '../src/widgets/leaderboard-merge.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { SCORES } from './leaderboard-fixtures.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';

/** A leaderboard style of a pack that reads `names` in the rows of `leaderboard.rows`. */
function boardStyle(id: string, names: readonly string[]): StyleDefinition {
  const reads: StyleReads = {
    items: { 'leaderboard.rows': [...names] },
    topPlayMods: false,
    rowMods: false,
  };
  return {
    id: `test:leaderboard.${id}`,
    type: 'leaderboard',
    name: id,
    options: [],
    needs: [],
    reads,
  };
}

/** A results card of a pack that reads `names` in the items of `online.topPlays`. */
function cardStyle(id: string, names: readonly string[]): StyleDefinition {
  const reads: StyleReads = {
    items: { 'online.topPlays': [...names] },
    topPlayMods: false,
    rowMods: false,
  };
  return { id: `test:results.${id}`, type: 'results', name: id, options: [], needs: [], reads };
}

const STYLES = registryWithPacks(BUILTIN_STYLES, [
  boardStyle('name', ['item.name']),
  boardStyle('value', ['item.name', 'item.score']),
  boardStyle('grade', ['item.name', 'item.grade.colour']),
  boardStyle('accuracy', ['item.name', 'item.accuracy.text']),
  cardStyle('title', ['item.title']),
  cardStyle('version', ['item.title', 'item.version']),
  cardStyle('grade', ['item.title', 'item.grade']),
  // A style the renderer draws itself: it is made of no pack, so nothing says what it reads.
  { id: 'test:leaderboard.native', type: 'leaderboard', name: 'Native', options: [], needs: [] },
]);

const board = (id: string, order: 'pp' | 'score' = 'pp'): string[] => [
  ...boardRowFieldsOf(STYLES, id, order),
];
const card = (id: string): string[] => [...topPlayFieldsOf(STYLES, id)];

const PLAIN = { gradeFollowsAccuracy: false };

describe('the values of a leaderboard’s rows a clip can type', () => {
  it('are those its style shows', () => {
    expect(board('builtin:leaderboard.classic')).toEqual(['name', 'mods', 'pp']);
    expect(board('builtin:leaderboard.arc')).toEqual([...BOARD_ROW_FIELDS]);
    expect(board('builtin:leaderboard.hairline')).toEqual(
      BOARD_ROW_FIELDS.filter((field) => field !== 'avatar' && field !== 'grade'),
    );
  });

  it('always have the value the board is ranked by, shown or not', () => {
    // The style writes neither the pp nor the value of the order.
    expect(board('test:leaderboard.name', 'pp')).toEqual(['name', 'pp']);
    expect(board('test:leaderboard.name', 'score')).toEqual(['name', 'score']);
  });

  it('follow the order the board is in fact ranked by, not the one the clip asks for', () => {
    // The clip asks for pp; the scores of a beatmap that is not ranked have none.
    const loved: OsuScore[] = SCORES.map((score) => ({ ...score, pp: null }));
    const ranked = rankingOrder(loved, 'pp', 'lazer');
    expect(ranked).toBe('score');
    const fields = boardRowFieldsOf(STYLES, 'test:leaderboard.value', ranked);
    // `item.score` is the score there: it can be typed, and it is the value of the order.
    expect(rowFieldEditable(fields, 'score', PLAIN)).toBe(true);
    // The pp is neither shown nor what the rows are ranked by.
    expect(rowFieldEditable(fields, 'pp', PLAIN)).toBe(false);
    // Ranked by pp the same style shows the pp instead.
    expect(board('test:leaderboard.value', 'pp')).toEqual(['name', 'pp']);
  });

  it('are all nine for a style that is not installed, or that is made of no pack', () => {
    expect(board('thirdparty:leaderboard.gone')).toEqual([...BOARD_ROW_FIELDS]);
    expect(board('test:leaderboard.native')).toEqual([...BOARD_ROW_FIELDS]);
  });

  it('are worked out once for a style and an order', () => {
    const first = boardRowFieldsOf(STYLES, 'builtin:leaderboard.card', 'pp');
    expect(boardRowFieldsOf(STYLES, 'builtin:leaderboard.card', 'pp')).toBe(first);
    expect(boardRowFieldsOf(STYLES, 'builtin:leaderboard.card', 'score')).not.toBe(first);
    expect([...boardRowFieldsOf(STYLES, 'builtin:leaderboard.card', 'score')]).toContain('score');
  });

  it('are the same for a row the user added and a score of the website', () => {
    const added: AddedRow = {
      id: 'mine',
      name: 'Made up',
      score: 1,
      accuracy: 0.9,
      combo: 1,
      mods: '',
      pp: 1,
      grade: 'A',
      misses: 0,
    };
    const entries = boardRowEntries(
      { scores: SCORES, order: 'pp', rows: { edits: {}, added: [added] } },
      false,
    );
    const website = entries.find((entry) => entry.origin === 'website')!;
    const own = entries.find((entry) => entry.origin === 'added')!;
    for (const style of ['builtin:leaderboard.classic', 'builtin:leaderboard.card']) {
      const fields = boardRowFieldsOf(STYLES, style, 'pp');
      const of = (row: typeof own): boolean[] =>
        BOARD_ROW_FIELDS.map((field) => rowFieldEditable(fields, field, row));
      expect(of(own)).toEqual(of(website));
      expect(of(own)).toContain(false);
    }
  });

  it('have the accuracy of a row whose grade follows it, when the style shows the grade', () => {
    // Stored before rows had grades: its grade is the band of the accuracy it shows.
    const old: AddedRow = {
      id: 'old',
      name: 'Old',
      score: 1,
      accuracy: 0.9,
      combo: 1,
      mods: '',
      pp: 1,
    };
    const [entry] = boardRowEntries(
      { scores: [], order: 'pp', rows: { edits: {}, added: [old] } },
      false,
    );
    const grade = boardRowFieldsOf(STYLES, 'test:leaderboard.grade', 'pp');
    expect([...grade]).toEqual(['name', 'grade', 'pp']);
    expect(rowFieldEditable(grade, 'accuracy', entry!)).toBe(true);
    // A row with a grade of its own: the accuracy changes nothing the style draws.
    expect(rowFieldEditable(grade, 'accuracy', PLAIN)).toBe(false);
    // A style that shows neither greys it for both.
    const name = boardRowFieldsOf(STYLES, 'test:leaderboard.name', 'pp');
    expect(rowFieldEditable(name, 'accuracy', entry!)).toBe(false);
  });

  it('have no accuracy for such a row once a grade is typed for it', () => {
    const old: AddedRow = {
      id: 'old',
      name: 'Old',
      score: 1,
      accuracy: 0.9,
      combo: 1,
      mods: '',
      pp: 1,
    };
    const entryWith = (edit: RowEdit): BoardRowEntry =>
      boardRowEntries(
        { scores: [], order: 'pp', rows: { edits: { 'a:old': edit }, added: [old] } },
        false,
      )[0]!;
    const grade = boardRowFieldsOf(STYLES, 'test:leaderboard.grade', 'pp');
    // The grade typed is the one drawn: the accuracy no longer changes it.
    const graded = entryWith({ grade: 'D' });
    expect(graded.row.grade).toBe('D');
    expect(rowFieldEditable(grade, 'accuracy', graded)).toBe(false);
    // Another value typed for the row leaves its grade following the accuracy.
    const named = entryWith({ name: 'Renamed' });
    expect(named.row.grade).toBe('A');
    expect(rowFieldEditable(grade, 'accuracy', named)).toBe(true);
  });
});

describe('the values of a card’s best scores a clip can type', () => {
  it('are those its style shows: the built-in cards write no difficulty, accuracy or combo', () => {
    for (const look of LOOK_IDS) {
      expect(card(`builtin:results.${look}`)).toEqual(
        TOP_PLAY_FIELDS.filter(
          (field) => field !== 'version' && field !== 'accuracy' && field !== 'combo',
        ),
      );
    }
  });

  it('always have the pp, which the list is ranked by', () => {
    expect(card('test:results.title')).toEqual(['title', 'pp']);
  });

  it('are all nine for a style that is not installed', () => {
    expect(card('thirdparty:results.gone')).toEqual([...TOP_PLAY_FIELDS]);
  });

  it('are each clip’s own: a card in a style that shows the difficulty changes no other card', () => {
    const one = topPlayFieldsOf(STYLES, 'test:results.version');
    const other = topPlayFieldsOf(STYLES, 'builtin:results.arc');
    expect(rowFieldEditable(one, 'version', PLAIN)).toBe(true);
    expect(rowFieldEditable(other, 'version', PLAIN)).toBe(false);
  });

  it('have the accuracy of a score whose grade follows it, when the style shows the grade', () => {
    const data = sceneDataForCard(sampleSceneData({ online: true, failed: false }), {
      topPlays: {
        edits: {},
        added: [{ id: 'old', title: 'Old', mods: '', accuracy: 0.9, pp: 1 }],
      },
    });
    const old = topPlayEntries(data).find((entry) => entry.id === 'a:old')!;
    const fields = topPlayFieldsOf(STYLES, 'test:results.grade');
    expect(rowFieldEditable(fields, 'accuracy', old)).toBe(true);
    expect(rowFieldEditable(fields, 'accuracy', PLAIN)).toBe(false);
  });

  it('have no accuracy for such a score once a grade is typed for it', () => {
    const entryWith = (edit: TopPlayEdit): TopPlayEntry => {
      const data = sceneDataForCard(sampleSceneData({ online: true, failed: false }), {
        topPlays: {
          edits: { 'a:old': edit },
          added: [{ id: 'old', title: 'Old', mods: '', accuracy: 0.9, pp: 1 }],
        },
      });
      return topPlayEntries(data).find((entry) => entry.id === 'a:old')!;
    };
    const fields = topPlayFieldsOf(STYLES, 'test:results.grade');
    const graded = entryWith({ grade: 'D' });
    expect(graded.row.grade).toBe('D');
    expect(rowFieldEditable(fields, 'accuracy', graded)).toBe(false);
    expect(rowFieldEditable(fields, 'accuracy', entryWith({ title: 'Renamed' }))).toBe(true);
  });
});

describe('a value of the rows of several clips', () => {
  const reads = boardRowFieldsOf(STYLES, 'test:leaderboard.accuracy', 'pp');
  const not = boardRowFieldsOf(STYLES, 'test:leaderboard.name', 'pp');

  it('can be typed when the style of one of them shows it', () => {
    expect(
      rowFieldEditableInAny(
        [
          { fields: reads, row: PLAIN },
          { fields: not, row: PLAIN },
        ],
        'accuracy',
      ),
    ).toBe(true);
  });

  it('cannot when none of their styles shows it', () => {
    expect(
      rowFieldEditableInAny(
        [
          { fields: not, row: PLAIN },
          { fields: boardRowFieldsOf(STYLES, 'builtin:leaderboard.classic', 'pp'), row: PLAIN },
        ],
        'accuracy',
      ),
    ).toBe(false);
  });
});
