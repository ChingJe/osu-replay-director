/**
 * The fields under the inspector's two lists of scores, a leaderboard's Rows and a results card's
 * Top plays, built on a stand-in document: every row has the same nine fields whatever it is (a
 * score of the website, a row the user added); a value the clip's style does not draw is greyed
 * (disabled with the reason, and its own reset too) while "Reset the row" still clears it; with
 * several clips selected a value can be typed when the style of any of them draws it, and it is
 * written to each; a row the user added keeps the values it was added with under what is typed
 * for it; and the plus button adds the row the play ends on, under one id in every clip selected,
 * and says where the play then stands. Numbers are shown as the lists write them (`98.12%`,
 * `1,412x`, `1,000,000`, `NM` for no mods) and typed either way; a value typed that the field
 * already shows is no edit and no step of the history; the delete button is always there, off
 * with the reason for a row that was not added.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SAMPLE_SCENE_DATA,
  addedTopPlayOfPlay,
  boardRows,
  builtinSceneLooks,
  sceneDataForCard,
  shownTopPlays,
  topPlayEntries,
} from '@ord/core';
import type {
  AddedRow,
  BoardQuery,
  FramedPicture,
  OsuScore,
  RowEdit,
  RowId,
  TopPlayEdit,
} from '@ord/core';
import { cardClipsOf, elementClipsOf } from '@ord/core/edit';
import type { ElementClip, SceneClip } from '@ord/core/edit';
import type { StudioState } from '../src/project/studio-state.ts';
import { toSecondPlay, withSecondPlay } from './clip-independence-world.ts';
import { drawnRowsKey } from '../src/render/pack/board-row-sites.ts';
import type { DrawnRow } from '../src/render/pack/board-row-sites.ts';
import { drawRows, listedBoardKey } from '../src/studio/panel/board-rows.ts';
import { ROWS_KIND } from '../src/studio/panel/board-row-fields.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { RowSelection } from '../src/studio/panel/row-selection.ts';
import { RowsListCache } from '../src/studio/panel/rows-list-cache.ts';
import { clipTopPlayRows } from '../src/studio/panel/top-plays-list.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';
import { LOOK_IDS } from '../../core/src/theme/looks.ts';

/** The notices shown, in order (the toasts are caught here). */
const shown = vi.hoisted(() => [] as string[]);
vi.mock('../src/ui/toast.ts', async (original) => ({
  ...(await original<typeof import('../src/ui/toast.ts')>()),
  showToast: (message: string) => {
    shown.push(message);
    return { dismiss: () => {} };
  },
}));

vi.mock('../src/assets/picture-size.ts', () => ({ pictureSizeOf: () => ({ w: 400, h: 200 }) }));
vi.mock('../src/ui/options-form.ts', async (original) => ({
  ...(await original<typeof import('../src/ui/options-form.ts')>()),
  rangeControl: () => document.createElement('div'),
}));

const OFF_TIP = 'This clip’s style does not draw it.';
const ONLY_ADDED_TIP = 'Only a row you added can be deleted; untick a row to leave it off';
const ROW_FIELDS = [
  'name',
  'avatar',
  'grade',
  'mods',
  'accuracy',
  'combo',
  'misses',
  'pp',
  'score',
];
const SCORE_FIELDS = [
  'title',
  'version',
  'cover',
  'grade',
  'mods',
  'accuracy',
  'combo',
  'pp',
  'date',
];

/** A score of the website's leaderboard (made up). */
function score(id: number, name: string, pp: number, accuracy = 0.99): OsuScore {
  return {
    scoreId: id,
    legacyScoreId: null,
    user: { userId: id, username: name, countryCode: 'NZ', avatarUrl: null },
    beatmapId: 1,
    mods: [],
    statistics: {
      great: 1,
      ok: 0,
      meh: 0,
      miss: 3,
      largeTickHit: 0,
      largeTickMiss: 0,
      smallTickHit: 0,
      smallTickMiss: 0,
      sliderTailHit: 0,
    },
    maxCombo: 100,
    accuracy,
    rank: 'S',
    pp,
    totalScore: 900_000 - id,
    legacyTotalScore: null,
    endedAt: 0,
    passed: true,
    hasReplay: false,
  };
}
/** The last has figures with more decimals than a field shows. */
const SCORES = [
  score(1, 'Alpha', 300),
  score(2, 'Bravo', 200),
  score(3, 'Charlie', 100),
  score(4, 'Delta', 12.3456, 0.98768),
];
/** The place the play has at its end among them: its 120 pp is below two of the scores. */
const END_PLACE = 3;

/** The row the plus button of a leaderboard adds in these tests: the values the play ends on. */
const AT_PLAY_END: Omit<AddedRow, 'id'> = {
  name: 'New player',
  score: 950_000,
  accuracy: 0.9,
  combo: 30,
  mods: 'HD',
  pp: 120,
  grade: 'A',
  misses: 2,
};

beforeEach(() => {
  installFakeDom();
  shown.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** A studio with a second leaderboard and a second results card (each the first cut in two). */
function studio(): { state: StudioState; boards: [string, string]; cards: [string, string] } {
  const state = newState(loadProject('replay:1', builtinSceneLooks(), projectMemory()));
  const cut = (id: string, start: number, duration: number): void => {
    const at = Math.round((start + duration / 2) / (1000 / 60)) * (1000 / 60);
    expect(state.edit({ op: 'split', clips: [id], at, alone: true }).ok).toBe(true);
  };
  const board = elementClipsOf(state.timeline).find((clip) => clip.type === 'leaderboard')!;
  cut(board.id, board.start, board.duration);
  const card = cardClipsOf(state.timeline).find((entry) => entry.scene === 'results')!;
  cut(card.id, card.start, card.duration);
  const boards = elementClipsOf(state.timeline)
    .filter((clip) => clip.type === 'leaderboard')
    .map((clip) => clip.id);
  const cards = cardClipsOf(state.timeline)
    .filter((entry) => entry.scene === 'results')
    .map((entry) => entry.id);
  return { state, boards: boards as [string, string], cards: cards as [string, string] };
}

const boardOf = (state: StudioState, id: string): ElementClip =>
  elementClipsOf(state.timeline).find((clip) => clip.id === id)!;
const cardOf = (state: StudioState, id: string): SceneClip =>
  cardClipsOf(state.timeline).find((entry) => entry.id === id)! as SceneClip;

/** Gives the leaderboard or card `id` the style `styleId`. */
function restyle(state: StudioState, id: string, styleId: string): void {
  expect(state.edit({ op: 'setLook', clips: [id], styleId }).ok).toBe(true);
}

/** What the lists read of the studio, with the rows `rows` selected for the clips `ids`. */
function context(state: StudioState, ids: readonly string[], rows: readonly RowId[]): PanelContext {
  state.select({ clips: [...ids] });
  const rowSelection = new RowSelection();
  rowSelection.set(state.selected.clips, rows);
  return {
    state,
    sceneData: SAMPLE_SCENE_DATA,
    rowSelection,
    rowsList: new RowsListCache(),
    boardsVersion: 0,
    rowPictures: { key: null, play: { userId: null, name: '' }, avatarUrl: () => null },
    files: { pick: async () => null },
    drawnRows: () => null,
    boardRows: (query: BoardQuery) =>
      boardRows(
        { scores: SCORES, order: query.order, size: query.size, rows: query.rows! },
        { client: 'lazer' },
      ),
    boardOrder: (query: BoardQuery) => query.order,
    playEndPlace: () => END_PLACE,
    newRow: (play: number) => (id: string) => ({ id, ...AT_PLAY_END, pp: 119 + play }),
  } as unknown as PanelContext;
}

/** The Rows section of the leaderboards `ids` with the rows `rows` selected. */
function rowsSection(state: StudioState, ids: readonly string[], rows: readonly RowId[]) {
  const ctx = context(state, ids, rows);
  const lines = drawRows(
    ctx,
    ids.map((id) => boardOf(state, id)),
  ) as unknown as FakeElement[];
  return { ctx, lines };
}

/** The Top plays section of the cards `ids` with the scores `rows` selected. */
function topSection(state: StudioState, ids: readonly string[], rows: readonly RowId[]) {
  const ctx = context(state, ids, rows);
  const lines = clipTopPlayRows(
    ctx,
    ids.map((id) => cardOf(state, id)),
  ) as unknown as FakeElement[];
  return { ctx, lines };
}

/** The rows of the fields of the selected scores, in the order they are listed. */
const fieldRows = (lines: FakeElement[]): FakeElement[] =>
  lines.flatMap((line) => allOf(line, '.studio-player-field'));
/** The names of the fields listed (`rows:name` is `name`). */
const fieldNames = (lines: FakeElement[]): string[] =>
  fieldRows(lines).map((row) => row.dataset.prop!.split(':')[1]!);
/** The row of the field `name`. */
const fieldOf = (lines: FakeElement[], name: string): FakeElement =>
  fieldRows(lines).find((row) => row.dataset.prop!.endsWith(`:${name}`))!;
/** The names of the fields that are greyed. */
const greyed = (lines: FakeElement[]): string[] =>
  fieldRows(lines)
    .filter((row) => row.classList.contains('studio-data--off'))
    .map((row) => row.dataset.prop!.split(':')[1]!);
/** The controls of a field's row but its reset button. */
const controlsOf = (row: FakeElement): FakeElement[] =>
  allOf(row, 'button, input').filter((node) => !node.classList.contains('player-reset'));
const resetOf = (row: FakeElement): FakeElement => row.querySelector('.player-reset')!;
const one = (lines: FakeElement[], selector: string): FakeElement =>
  lines.flatMap((line) => allOf(line, selector))[0]!;

/** Types `text` into the text field of `row`, put on the page as a drawn row is, and leaves it. */
function type(row: FakeElement, text: string): void {
  const input = row.querySelector('input') as FakeElement & { value: string };
  const body = document.body as unknown as FakeElement;
  let top = row;
  while (top.parent !== null) top = top.parent;
  if (top !== body) body.append(top);
  input.value = text;
  input.dispatch('change');
}

/** The text field of `row`, as the stand-in document has it. */
const inputOf = (row: FakeElement): FakeElement & { value: string } =>
  row.querySelector('input') as FakeElement & { value: string };
const placeholderOf = (row: FakeElement): string | null =>
  row.querySelector('input')!.getAttribute('placeholder');
const typedOf = (row: FakeElement): string | null =>
  row.querySelector('input')!.getAttribute('value');
/** The `data-studio` names of the buttons beside the name of the selected rows, in order. */
const toolsOf = (lines: FakeElement[]): string[] =>
  lines
    .flatMap((line) => allOf(line, '.studio-sec--sub button'))
    .map((button) => button.dataset.studio!);

/** Picks `value` in the menu of `row`. */
function pick(row: FakeElement, value: string): void {
  row.querySelector(`[data-value="${value}"]`)!.click();
}

describe('the list of the rows', () => {
  it('shows the player’s other rows with the name and picture of the clip’s Player', () => {
    const { state, boards } = studio();
    const [target, other] = boards;
    for (const id of boards) restyle(state, id, 'builtin:leaderboard.arc');
    const mine = SCORES[0]!.user.username;
    const asset = { sha256: 'e'.repeat(64), type: 'png' as const, name: 'me.png' };
    for (const [field, value] of [
      ['name', 'Typed'],
      ['avatar', { asset, frame: { x: 0, y: 0, scale: 1 } }],
    ] as const)
      expect(state.edit({ op: 'setPlayer', clips: [target], field, value }).ok).toBe(true);
    const listed = (id: string) => {
      const ctx = context(state, [id], []);
      const lines = drawRows(
        { ...ctx, rowPictures: { ...ctx.rowPictures, play: { userId: null, name: mine } } },
        [boardOf(state, id)],
      ) as unknown as FakeElement[];
      return SCORES.map((_, at) => {
        const line = one(lines, `[data-row="s:${at + 1}"]`);
        return [line.querySelector('.studio-rows__name')!.text, line.querySelector('img') !== null];
      });
    };
    expect(listed(target)[0]).toEqual(['Typed', true]);
    expect(
      listed(target)
        .slice(1)
        .every(([name, picture]) => name !== 'Typed' && !picture),
    ).toBe(true);
    expect(listed(other)[0]).toEqual([mine, false]);
  });

  it('shows the values of the order the board is in fact ranked by, not the one asked for', () => {
    const { state, boards } = studio();
    // Asked by pp, ranked by score (the scores of the beatmap have no pp).
    const unranked = SCORES.map((entry) => ({ ...entry, pp: null }));
    const drawn: DrawnRow[] = [
      { id: 's:1', live: false, rank: 1, name: 'Alpha', value: 899_999 },
      { id: undefined, live: true, rank: 5, name: 'Player', value: 500_000 },
    ];
    const ctx = {
      ...context(state, [boards[0]], []),
      boardRows: (query: BoardQuery) =>
        boardRows(
          { scores: unranked, order: 'score', size: query.size, rows: query.rows! },
          { client: 'lazer' },
        ),
      boardOrder: () => 'score',
      drawnRows: () => drawn,
    } as unknown as PanelContext;
    expect(boardOf(state, boards[0]).options.order ?? 'pp').toBe('pp');
    const lines = drawRows(ctx, [boardOf(state, boards[0])]) as unknown as FakeElement[];
    const values = lines
      .flatMap((line) => allOf(line, '.studio-rows__value'))
      .map((value) => value.text);
    expect(values).toEqual(['899999', '899998', '899997', '899996', '500000']);
    expect(allOf(one(lines, '.studio-rows__foot'), 'span').at(-1)!.text).toBe('score');
  });
});

describe('the fields of a row of a leaderboard', () => {
  it('are the same nine for a score of the website and for a row the user added', () => {
    const { state, boards } = studio();
    restyle(state, boards[0], 'builtin:leaderboard.arc');
    expect(fieldNames(rowsSection(state, [boards[0]], ['s:1']).lines)).toEqual(ROW_FIELDS);
    expect(
      state.edit({ op: 'addRows', clips: [boards[0]], row: { id: 'mine', ...AT_PLAY_END } }).ok,
    ).toBe(true);
    const { lines } = rowsSection(state, [boards[0]], ['a:mine']);
    expect(fieldNames(lines)).toEqual(ROW_FIELDS);
    expect(fieldRows(lines).map((row) => row.querySelector('.studio-row__label')!.text)).toEqual([
      'Name',
      'Picture',
      'Grade',
      'Mods',
      'Accuracy',
      'Combo',
      'Misses',
      'pp',
      'Score',
    ]);
    // Arc draws every value: nothing is greyed.
    expect(greyed(lines)).toEqual([]);
  });

  it('greys the values the clip’s style does not draw, for every kind of row alike', () => {
    const { state, boards } = studio();
    restyle(state, boards[0], 'builtin:leaderboard.card');
    expect(
      state.edit({ op: 'addRows', clips: [boards[0]], row: { id: 'mine', ...AT_PLAY_END } }).ok,
    ).toBe(true);
    const off = ['avatar', 'combo', 'misses', 'score'];
    for (const row of ['s:1', 'a:mine'] as const) {
      const { lines } = rowsSection(state, [boards[0]], [row]);
      expect(fieldNames(lines), row).toEqual(ROW_FIELDS);
      expect(greyed(lines), row).toEqual(off);
      for (const name of ROW_FIELDS) {
        const field = fieldOf(lines, name);
        const isOff = off.includes(name);
        expect(controlsOf(field).length, name).toBeGreaterThan(0);
        expect(
          controlsOf(field).every((control) => control.disabled === isOff),
          name,
        ).toBe(true);
        expect(resetOf(field).disabled, name).toBe(isOff);
        expect(field.dataset.tip, name).toBe(isOff ? OFF_TIP : undefined);
        if (isOff) {
          expect(controlsOf(field).every((control) => control.dataset.tip === OFF_TIP)).toBe(true);
          expect(resetOf(field).dataset.tip).toBe(OFF_TIP);
        }
      }
    }
  });

  it('lets the value the board is ranked by be typed whatever the style draws', () => {
    const { state, boards } = studio();
    restyle(state, boards[0], 'builtin:leaderboard.classic');
    const byPp = rowsSection(state, [boards[0]], ['s:1']).lines;
    expect(greyed(byPp)).toEqual(['avatar', 'grade', 'accuracy', 'combo', 'misses', 'score']);
    expect(
      state.edit({
        op: 'setLook',
        clips: [boards[0]],
        option: { key: 'order', value: 'score' },
      }).ok,
    ).toBe(true);
    const byScore = rowsSection(state, [boards[0]], ['s:1']).lines;
    expect(greyed(byScore)).toEqual(['avatar', 'grade', 'accuracy', 'combo', 'misses']);
  });

  it('keeps a value typed for a greyed field, with its own reset off, and “Reset the row” clears it', () => {
    const { state, boards } = studio();
    restyle(state, boards[0], 'builtin:leaderboard.classic');
    expect(
      state.edit({
        op: 'setRows',
        changes: [{ clip: boards[0], row: 's:1', set: { combo: 777, name: 'Typed' } }],
      }).ok,
    ).toBe(true);
    const { lines } = rowsSection(state, [boards[0]], ['s:1']);
    const combo = fieldOf(lines, 'combo');
    expect(combo.classList.contains('studio-data--off')).toBe(true);
    expect(combo.querySelector('input')!.getAttribute('value')).toBe('777x');
    expect(resetOf(combo).disabled).toBe(true);
    resetOf(combo).click();
    expect(boardOf(state, boards[0]).rows?.edits['s:1']).toEqual({ combo: 777, name: 'Typed' });
    // The reset of a field the style draws is on.
    expect(resetOf(fieldOf(lines, 'name')).disabled).toBe(false);
    one(lines, '[data-studio="rows-reset-row"]').click();
    expect(boardOf(state, boards[0]).rows).toBeUndefined();
  });

  it('can be typed when the style of any selected leaderboard draws it, and is written to each', () => {
    const { state, boards } = studio();
    restyle(state, boards[0], 'builtin:leaderboard.classic');
    restyle(state, boards[1], 'builtin:leaderboard.arc');
    const { lines } = rowsSection(state, boards, ['s:1']);
    expect(greyed(lines)).toEqual([]);
    type(fieldOf(lines, 'accuracy'), '91.5');
    expect(boardOf(state, boards[0]).rows?.edits['s:1']).toEqual({ accuracy: 0.915 });
    expect(boardOf(state, boards[1]).rows?.edits['s:1']).toEqual({ accuracy: 0.915 });
    // Neither draws it: greyed.
    restyle(state, boards[1], 'builtin:leaderboard.compact');
    expect(greyed(rowsSection(state, boards, ['s:1']).lines)).toContain('accuracy');
  });

  it('shows Mixed where the selected rows differ', () => {
    const { state, boards } = studio();
    restyle(state, boards[0], 'builtin:leaderboard.arc');
    const { lines } = rowsSection(state, [boards[0]], ['s:1', 's:2']);
    expect(fieldOf(lines, 'name').querySelector('input')!.getAttribute('placeholder')).toBe(
      'Mixed',
    );
    // Both scores have the same grade: the menu shows it.
    expect(fieldOf(lines, 'grade').querySelector('.val')!.textContent).toBe('S');
    expect(
      state.edit({ op: 'setRows', changes: [{ clip: boards[0], row: 's:2', set: { grade: 'B' } }] })
        .ok,
    ).toBe(true);
    const mixed = rowsSection(state, [boards[0]], ['s:1', 's:2']).lines;
    expect(fieldOf(mixed, 'grade').querySelector('.val')!.textContent).toBe('Mixed');
  });

  it('types the grade from a menu of the nine grades and the misses as a whole number', () => {
    const { state, boards } = studio();
    restyle(state, boards[0], 'builtin:leaderboard.arc');
    const { lines } = rowsSection(state, [boards[0]], ['s:1']);
    const grade = fieldOf(lines, 'grade');
    expect(allOf(grade, '[role="option"]').map((option) => option.dataset.value)).toEqual([
      'XH',
      'X',
      'SH',
      'S',
      'A',
      'B',
      'C',
      'D',
      'F',
    ]);
    pick(grade, 'XH');
    expect(boardOf(state, boards[0]).rows?.edits['s:1']).toEqual({ grade: 'XH' });
    const misses = fieldOf(lines, 'misses');
    expect(misses.querySelector('input')!.getAttribute('placeholder')).toBe('3');
    type(misses, '12');
    expect(boardOf(state, boards[0]).rows?.edits['s:1']).toEqual({ grade: 'XH', misses: 12 });
    type(fieldOf(lines, 'misses'), '100000');
    expect(boardOf(state, boards[0]).rows?.edits['s:1']?.misses).toBe(12);
    // The grade the score has is no edit: choosing it puts the field back.
    pick(fieldOf(rowsSection(state, [boards[0]], ['s:1']).lines, 'grade'), 'S');
    expect(boardOf(state, boards[0]).rows?.edits['s:1']).toEqual({ misses: 12 });
  });

  it('keeps the values a row was added with under what is typed for it', () => {
    const { state, boards } = studio();
    restyle(state, boards[0], 'builtin:leaderboard.arc');
    expect(
      state.edit({ op: 'addRows', clips: [boards[0]], row: { id: 'mine', ...AT_PLAY_END } }).ok,
    ).toBe(true);
    const added = (): AddedRow => boardOf(state, boards[0]).rows!.added[0]!;
    let { lines } = rowsSection(state, [boards[0]], ['a:mine']);
    // Nothing typed: the fields are empty over the values it was added with, and no reset shows.
    const pp = fieldOf(lines, 'pp');
    expect(pp.querySelector('input')!.getAttribute('value')).toBe('');
    expect(pp.querySelector('input')!.getAttribute('placeholder')).toBe('120');
    expect(resetOf(pp).style.visibility).toBe('hidden');
    type(pp, '500');
    expect(boardOf(state, boards[0]).rows!.edits['a:mine']).toEqual({ pp: 500 });
    expect(added()).toEqual({ id: 'mine', ...AT_PLAY_END });
    ({ lines } = rowsSection(state, [boards[0]], ['a:mine']));
    expect(fieldOf(lines, 'pp').querySelector('input')!.getAttribute('value')).toBe('500');
    expect(resetOf(fieldOf(lines, 'pp')).style.visibility).toBe('visible');
    // The value it was added with typed again is no edit; so is an emptied field.
    type(fieldOf(lines, 'pp'), '120');
    expect(boardOf(state, boards[0]).rows!.edits).toEqual({});
    type(fieldOf(lines, 'name'), 'Renamed');
    ({ lines } = rowsSection(state, [boards[0]], ['a:mine']));
    type(fieldOf(lines, 'name'), '');
    expect(boardOf(state, boards[0]).rows!.edits).toEqual({});
    type(fieldOf(lines, 'combo'), '5');
    ({ lines } = rowsSection(state, [boards[0]], ['a:mine']));
    resetOf(fieldOf(lines, 'combo')).click();
    expect(boardOf(state, boards[0]).rows).toEqual({ edits: {}, added: [added()] });
  });

  it('gives the leaderboards of each play the row that play ends on, in one step', () => {
    const { state, boards } = studio();
    const timeline = toSecondPlay(withSecondPlay(state.timeline), boards[1]);
    state.commit({ timeline }, 'Test');
    const { lines } = rowsSection(state, boards, []);
    one(lines, '[data-studio="rows-add"]').click();
    const [first, second] = boards.map((id) => boardOf(state, id).rows!.added[0]!);
    expect(first).toEqual({ id: first!.id, ...AT_PLAY_END });
    expect(second).toEqual({ ...first, pp: 121 });
    state.undo();
    expect(state.timeline).toEqual(timeline);
  });

  it('adds the row the play ends on with the plus button, under one id in every leaderboard selected', () => {
    const { state, boards } = studio();
    const { ctx, lines } = rowsSection(state, boards, []);
    one(lines, '[data-studio="rows-add"]').click();
    const [first, second] = boards.map((id) => boardOf(state, id).rows!.added);
    expect(first).toHaveLength(1);
    expect(first![0]).toEqual({ id: first![0]!.id, ...AT_PLAY_END });
    expect(second).toEqual(first);
    // The new row is the one selected.
    expect(ctx.rowSelection.rowsFor(state.selected.clips)).toEqual([`a:${first![0]!.id}`]);
    expect(shown).toEqual([`Added. The player’s place at the end stays #${END_PLACE}.`]);
  });

  it('says after the plus button where the play stands at its end, on the first leaderboard', () => {
    const { state, boards } = studio();
    const add = (playEndPlace: (query: BoardQuery) => number | null): string => {
      shown.length = 0;
      const ctx = { ...context(state, [boards[0]], []), playEndPlace } as PanelContext;
      const lines = drawRows(ctx, [boardOf(state, boards[0])]) as unknown as FakeElement[];
      one(lines, '[data-studio="rows-add"]').click();
      expect(shown).toHaveLength(1);
      return shown[0]!;
    };
    const added = (query: BoardQuery): number => query.rows?.added.length ?? 0;
    // The place is asked for the board as it was and as it is with the row.
    expect(add((query) => 3 + added(query))).toBe(
      'Added. The player’s place at the end went from #3 to #4.',
    );
    expect(add(() => null)).toBe('Added. The player’s place at the end is not known.');
    expect(add((query) => (added(query) > 2 ? 2 : null))).toBe(
      'Added. The player’s place at the end is #2.',
    );
    // A row that was refused says nothing.
    shown.length = 0;
    const refused = {
      ...context(state, [boards[0]], []),
      newRow: () => (id: string) => ({ id, ...AT_PLAY_END, pp: -1 }),
    } as PanelContext;
    one(
      drawRows(refused, [boardOf(state, boards[0])]) as unknown as FakeElement[],
      '[data-studio="rows-add"]',
    ).click();
    expect(shown).toEqual([]);
  });

  it('always has the delete button, off with the reason unless every selected row was added', () => {
    const { state, boards } = studio();
    expect(
      state.edit({ op: 'addRows', clips: [boards[0]], row: { id: 'mine', ...AT_PLAY_END } }).ok,
    ).toBe(true);
    for (const rows of [['s:1'], ['s:1', 'a:mine']] as const) {
      const { lines } = rowsSection(state, [boards[0]], rows);
      expect(toolsOf(lines)).toEqual(['rows-same-name', 'rows-reset-row', 'rows-delete']);
      const off = one(lines, '[data-studio="rows-delete"]');
      expect(off.disabled).toBe(true);
      expect(off.dataset.tip).toBe(ONLY_ADDED_TIP);
      off.click();
      expect(boardOf(state, boards[0]).rows!.added).toHaveLength(1);
    }
    const { lines } = rowsSection(state, [boards[0]], ['a:mine']);
    expect(toolsOf(lines)).toEqual(['rows-same-name', 'rows-reset-row', 'rows-delete']);
    const on = one(lines, '[data-studio="rows-delete"]');
    expect(on.disabled).toBe(false);
    expect(on.dataset.tip).toBe('Delete the row');
    expect(on.getAttribute('aria-label')).toBe('Delete the row');
    on.click();
    expect(boardOf(state, boards[0]).rows).toBeUndefined();
  });

  it('writes numbers as the lists do and takes them back typed either way', () => {
    const { state, boards } = studio();
    restyle(state, boards[0], 'builtin:leaderboard.arc');
    const fields = (): FakeElement[] => rowsSection(state, [boards[0]], ['s:1']).lines;
    const typed = (): unknown => boardOf(state, boards[0]).rows?.edits['s:1'];
    const lines = fields();
    expect(
      ['mods', 'accuracy', 'combo', 'misses', 'pp', 'score'].map((name) =>
        placeholderOf(fieldOf(lines, name)),
      ),
    ).toEqual(['NM', '99.00%', '100x', '3', '300', '899,999']);
    // The text a field shows is taken back as it is, and so is the bare number.
    type(fieldOf(lines, 'combo'), '1,412x');
    expect(typed()).toEqual({ combo: 1412 });
    expect(typedOf(fieldOf(fields(), 'combo'))).toBe('1,412x');
    type(fieldOf(fields(), 'combo'), '2500');
    expect(typed()).toEqual({ combo: 2500 });
    type(fieldOf(fields(), 'score'), '1,000,000');
    type(fieldOf(fields(), 'accuracy'), '98.12%');
    type(fieldOf(fields(), 'misses'), '1,200');
    expect(typed()).toEqual({ combo: 2500, score: 1_000_000, accuracy: 0.9812, misses: 1200 });
    type(fieldOf(fields(), 'accuracy'), '97.5');
    expect(typed()).toMatchObject({ accuracy: 0.975 });
    const after = fields();
    expect(
      ['accuracy', 'combo', 'misses', 'score'].map((name) => typedOf(fieldOf(after, name))),
    ).toEqual(['97.50%', '2,500x', '1,200', '1,000,000']);
    // No mods is NM, typed so too.
    type(fieldOf(after, 'mods'), 'hddt');
    expect(typed()).toMatchObject({ mods: 'HDDT' });
    type(fieldOf(fields(), 'mods'), 'NM');
    expect(typed()).not.toHaveProperty('mods');
    expect(
      state.edit({ op: 'addRows', clips: [boards[0]], row: { id: 'mine', ...AT_PLAY_END } }).ok,
    ).toBe(true);
    const own = (): FakeElement[] => rowsSection(state, [boards[0]], ['a:mine']).lines;
    expect(placeholderOf(fieldOf(own(), 'mods'))).toBe('HD');
    expect(
      state.edit({
        op: 'addRows',
        clips: [boards[0]],
        row: { id: 'many', ...AT_PLAY_END, mods: 'HRDTHD' },
      }).ok,
    ).toBe(true);
    const many = rowsSection(state, [boards[0]], ['a:many']).lines;
    expect(placeholderOf(fieldOf(many, 'mods'))).toBe('HDDTHR');
    type(fieldOf(own(), 'mods'), 'nm');
    expect(boardOf(state, boards[0]).rows!.edits['a:mine']).toEqual({ mods: '' });
    expect(typedOf(fieldOf(own(), 'mods'))).toBe('NM');
  });

  it('takes a value typed as the field shows it for the starting value, though the stored one has more decimals', () => {
    const { state, boards } = studio();
    restyle(state, boards[0], 'builtin:leaderboard.arc');
    const { lines } = rowsSection(state, [boards[0]], ['s:4']);
    expect(placeholderOf(fieldOf(lines, 'accuracy'))).toBe('98.77%');
    expect(placeholderOf(fieldOf(lines, 'pp'))).toBe('12.35');
    type(fieldOf(lines, 'accuracy'), '98.77%');
    type(fieldOf(lines, 'pp'), '12.35');
    expect(boardOf(state, boards[0]).rows).toBeUndefined();
    // Typed over another value, it puts the field back.
    type(fieldOf(lines, 'pp'), '50');
    expect(boardOf(state, boards[0]).rows?.edits['s:4']).toEqual({ pp: 50 });
    type(fieldOf(rowsSection(state, [boards[0]], ['s:4']).lines, 'pp'), '12.35');
    expect(boardOf(state, boards[0]).rows).toBeUndefined();
  });

  it('makes no step of the history for the starting value typed into a field with nothing typed', () => {
    const { state, boards } = studio();
    restyle(state, boards[0], 'builtin:leaderboard.arc');
    expect(
      state.edit({ op: 'addRows', clips: [boards[0]], row: { id: 'mine', ...AT_PLAY_END } }).ok,
    ).toBe(true);
    const step = state.undoStep;
    for (const [row, text] of [
      ['s:1', '300'],
      ['a:mine', '120'],
    ] as const) {
      const pp = fieldOf(rowsSection(state, [boards[0]], [row]).lines, 'pp');
      type(pp, text);
      expect(state.undoStep, row).toBe(step);
      expect(boardOf(state, boards[0]).rows!.edits, row).toEqual({});
      // The field is empty over the starting value again.
      expect(inputOf(pp).value, row).toBe('');
    }
    // The menu: the grade the row has, picked again.
    pick(fieldOf(rowsSection(state, [boards[0]], ['s:1']).lines, 'grade'), 'S');
    expect(state.undoStep).toBe(step);
  });

  it('stores a grade picked for a row that was added without one, whatever its accuracy says', () => {
    const { state, boards } = studio();
    restyle(state, boards[0], 'builtin:leaderboard.arc');
    // As a version before rows had grades stored one: its grade is the band of its accuracy.
    const old = { id: 'old', name: 'Old', score: 1000, accuracy: 0.98, combo: 5, mods: '', pp: 50 };
    expect(state.edit({ op: 'addRows', clips: [boards[0]], row: old }).ok).toBe(true);
    expect(
      state.edit({
        op: 'setRows',
        changes: [{ clip: boards[0], row: 'a:old', set: { accuracy: 0.85 } }],
      }).ok,
    ).toBe(true);
    const { lines } = rowsSection(state, [boards[0]], ['a:old']);
    expect(fieldOf(lines, 'grade').querySelector('.val')!.textContent).toBe('B');
    // S is the grade of the accuracy it was added with, not the one it shows.
    pick(fieldOf(lines, 'grade'), 'S');
    expect(boardOf(state, boards[0]).rows!.edits['a:old']).toEqual({ accuracy: 0.85, grade: 'S' });
    const typed = rowsSection(state, [boards[0]], ['a:old']).lines;
    expect(fieldOf(typed, 'grade').querySelector('.val')!.textContent).toBe('S');
  });

  it('judges the greyed fields by the order the board is in fact ranked by, not the one asked for', () => {
    const { state, boards } = studio();
    restyle(state, boards[0], 'builtin:leaderboard.classic');
    // Asked by pp, ranked by score (scores without pp): the score can be typed.
    const ctx = { ...context(state, [boards[0]], ['s:1']), boardOrder: () => 'score' };
    const lines = drawRows(ctx as PanelContext, [
      boardOf(state, boards[0]),
    ]) as unknown as FakeElement[];
    expect(boardOf(state, boards[0]).options.order ?? 'pp').toBe('pp');
    expect(greyed(lines)).toEqual(['avatar', 'grade', 'accuracy', 'combo', 'misses']);
  });

  it('has its list drawn again for the board of the first leaderboard listed, whichever clip was selected last', () => {
    const { state, boards } = studio();
    const other = elementClipsOf(state.timeline).find((clip) => clip.type !== 'leaderboard')!;
    const board: DrawnRow[] = [
      { id: 's:1', live: false, rank: 1, name: 'Alpha', value: 300 },
      { id: undefined, live: true, rank: 2, name: 'Player', value: 250 },
    ];
    const drawn = (clip: Readonly<ElementClip>): readonly DrawnRow[] | null =>
      clip.id === boards[0] ? board : null;
    // The leaderboard and another clip, the other one selected last.
    const ids = [boards[0], other.id];
    const ctx = { ...context(state, ids, []), drawnRows: drawn } as PanelContext;
    expect(state.clip).not.toBe(boards[0]);
    const lines = drawRows(ctx, [boardOf(state, boards[0]), other]) as unknown as FakeElement[];
    // The list reads the places of that board: so does what tells it to be drawn again.
    expect(one(lines, '[data-row="live"] .studio-rows__place').text).toBe('2');
    expect(listedBoardKey(state.timeline, ids, drawn)).toBe(drawnRowsKey(board));
    expect(listedBoardKey(state.timeline, [other.id, boards[0]], drawn)).toBe(drawnRowsKey(board));
    expect(listedBoardKey(state.timeline, [other.id, boards[1]], drawn)).toBeNull();
    expect(listedBoardKey(state.timeline, [other.id], drawn)).toBeNull();
  });

  it('adds nothing while the values the play ends on are not known', () => {
    const { state, boards } = studio();
    const ctx = { ...context(state, [boards[0]], []), newRow: () => null } as PanelContext;
    const lines = drawRows(ctx, [boardOf(state, boards[0])]) as unknown as FakeElement[];
    const add = one(lines, '[data-studio="rows-add"]');
    expect(add.disabled).toBe(true);
    add.click();
    expect(boardOf(state, boards[0]).rows).toBeUndefined();
  });

  it('adds nothing to the leaderboards of two plays while one of them is not known', () => {
    const { state, boards } = studio();
    const views = boards.map((id, at) => {
      const clip = structuredClone(boardOf(state, id));
      return { clip: at === 0 ? clip : { ...clip, play: 2 } };
    });
    const { newRow } = context(state, boards, []);
    const add = (known: readonly number[]) =>
      ROWS_KIND.edit.add(
        { newRow: (play: number) => (known.includes(play) ? newRow(play as 1) : null) } as never,
        views as never,
      );
    expect(add([1, 2])!('mine')).toHaveLength(2);
    expect(add([1])).toBeNull();
    expect(add([2])).toBeNull();
  });
});

describe('the fields of a best score of a results card', () => {
  const first = topPlayEntries(SAMPLE_SCENE_DATA)[0]!;

  it('are the same nine for a score of the website and for a score the user added', () => {
    const { state, cards } = studio();
    expect(fieldNames(topSection(state, [cards[0]], [first.id]).lines)).toEqual(SCORE_FIELDS);
    const play = addedTopPlayOfPlay('mine', SAMPLE_SCENE_DATA);
    expect(state.edit({ op: 'addTopPlays', clips: [cards[0]], play }).ok).toBe(true);
    const { lines } = topSection(state, [cards[0]], ['a:mine']);
    expect(fieldNames(lines)).toEqual(SCORE_FIELDS);
    expect(fieldRows(lines).map((row) => row.querySelector('.studio-row__label')!.text)).toEqual([
      'Beatmap',
      'Difficulty',
      'Cover',
      'Grade',
      'Mods',
      'Accuracy',
      'Combo',
      'pp',
      'Date',
    ]);
  });

  it('greys the difficulty, the accuracy and the combo on the cards of the application', () => {
    const { state, cards } = studio();
    for (const look of LOOK_IDS) {
      restyle(state, cards[0], `builtin:results.${look}`);
      const { lines } = topSection(state, [cards[0]], [first.id]);
      expect(greyed(lines), look).toEqual(['version', 'accuracy', 'combo']);
      for (const name of ['version', 'accuracy', 'combo']) {
        const field = fieldOf(lines, name);
        expect(field.querySelector('input')!.disabled, name).toBe(true);
        expect(field.dataset.tip, name).toBe(OFF_TIP);
        expect(resetOf(field).disabled, name).toBe(true);
      }
      expect(fieldOf(lines, 'title').querySelector('input')!.disabled, look).toBe(false);
    }
  });

  it('types every value when the card’s style is not installed', () => {
    const { state, cards } = studio();
    const card = cardOf(state, cards[0]);
    const lines = clipTopPlayRows(context(state, [cards[0]], [first.id]), [
      { ...card, styleId: 'example:results.gone' } as { kind: string },
    ]) as unknown as FakeElement[];
    expect(fieldNames(lines)).toEqual(SCORE_FIELDS);
    expect(greyed(lines)).toEqual([]);
  });

  it('types the date as a day, shown over the day the score was set', () => {
    const { state, cards } = studio();
    const { lines } = topSection(state, [cards[0]], [first.id]);
    const date = fieldOf(lines, 'date');
    const day = new Date(first.source.endedAt!).toISOString().slice(0, 10);
    expect(date.querySelector('input')!.getAttribute('placeholder')).toBe(day);
    type(date, '2020-02-29');
    expect(cardOf(state, cards[0]).topPlays?.edits[first!.id]).toEqual({
      date: Date.UTC(2020, 1, 29),
    });
    // Not a day of the calendar, or outside what a date may be: nothing is written.
    for (const text of ['2021-02-29', 'yesterday', '1999-01-01', '2100-01-01']) {
      type(fieldOf(topSection(state, [cards[0]], [first.id]).lines, 'date'), text);
      expect(cardOf(state, cards[0]).topPlays?.edits[first!.id]?.date, text).toBe(
        Date.UTC(2020, 1, 29),
      );
    }
    const typed = topSection(state, [cards[0]], [first.id]).lines;
    expect(fieldOf(typed, 'date').querySelector('input')!.getAttribute('value')).toBe('2020-02-29');
    // The day the score was set is no edit.
    type(fieldOf(typed, 'date'), day);
    expect(cardOf(state, cards[0]).topPlays).toBeUndefined();
  });

  it('has no day to show for a score the user added until one is typed', () => {
    const { state, cards } = studio();
    const play = addedTopPlayOfPlay('mine', SAMPLE_SCENE_DATA);
    expect(state.edit({ op: 'addTopPlays', clips: [cards[0]], play }).ok).toBe(true);
    const { lines } = topSection(state, [cards[0]], ['a:mine']);
    expect(fieldOf(lines, 'date').querySelector('input')!.getAttribute('placeholder')).toBe(
      'YYYY-MM-DD',
    );
  });

  it('has a picture control for the cover and a menu for the grade', () => {
    const { state, cards } = studio();
    const { lines } = topSection(state, [cards[0]], [first.id]);
    expect(fieldOf(lines, 'cover').querySelector('[data-asset-pick="cover"]')).not.toBeNull();
    pick(fieldOf(lines, 'grade'), 'D');
    expect(cardOf(state, cards[0]).topPlays?.edits[first!.id]).toEqual({ grade: 'D' });
  });

  it('adds a score with the values of this play with the plus button, under one id in every card selected', () => {
    const { state, cards } = studio();
    const { lines } = topSection(state, cards, []);
    one(lines, '[data-studio="top-plays-add"]').click();
    const [a, b] = cards.map((id) => cardOf(state, id).topPlays!.added);
    expect(a).toHaveLength(1);
    expect(a![0]).toEqual(addedTopPlayOfPlay(a![0]!.id, SAMPLE_SCENE_DATA));
    expect(a![0]!.title).toBe('New score');
    expect(b).toEqual(a);
    // The place this play has among the scores of the first card, which the score did not move.
    const at = shownTopPlays(
      sceneDataForCard(SAMPLE_SCENE_DATA, { topPlays: cardOf(state, cards[0]).topPlays }),
    ).index;
    expect(at).toBe(shownTopPlays(SAMPLE_SCENE_DATA).index);
    expect(at).not.toBeNull();
    expect(shown).toEqual([`Added. This play’s place among the top plays stays #${at! + 1}.`]);
  });

  it('says so after the plus button when this play is not among the best scores', () => {
    const { state, cards } = studio();
    // Nothing of the website: the card lists no best scores.
    const ctx = {
      ...context(state, [cards[0]], []),
      sceneData: { ...SAMPLE_SCENE_DATA, online: null },
    } as PanelContext;
    const lines = clipTopPlayRows(ctx, [cardOf(state, cards[0])]) as unknown as FakeElement[];
    one(lines, '[data-studio="top-plays-add"]').click();
    expect(cardOf(state, cards[0]).topPlays!.added).toHaveLength(1);
    expect(shown).toEqual(['Added. This play is not among the top plays.']);
  });

  it('has the buttons of a row of a leaderboard beside the name of the score, worded alike', () => {
    const { state, cards } = studio();
    const { lines } = topSection(state, [cards[0]], [first.id]);
    expect(toolsOf(lines)).toEqual(['top-plays-reset-row', 'top-plays-delete']);
    const reset = one(lines, '[data-studio="top-plays-reset-row"]');
    expect(reset.getAttribute('aria-label')).toBe('Reset the row');
    expect(reset.dataset.tip).toBe('Reset the row: back to its starting values');
    const off = one(lines, '[data-studio="top-plays-delete"]');
    expect(off.disabled).toBe(true);
    expect(off.dataset.tip).toBe(ONLY_ADDED_TIP);
    const play = addedTopPlayOfPlay('mine', SAMPLE_SCENE_DATA);
    expect(state.edit({ op: 'addTopPlays', clips: [cards[0]], play }).ok).toBe(true);
    const own = one(
      topSection(state, [cards[0]], ['a:mine']).lines,
      '[data-studio="top-plays-delete"]',
    );
    expect(own.disabled).toBe(false);
    expect(own.dataset.tip).toBe('Delete the row');
    own.click();
    expect(cardOf(state, cards[0]).topPlays).toBeUndefined();
  });

  it('writes the accuracy, the combo and the mods of a score as a leaderboard’s rows are written', () => {
    const { state, cards } = studio();
    // A style that is not installed greys nothing: every field can be typed.
    const lines = clipTopPlayRows(context(state, [cards[0]], [first.id]), [
      { ...cardOf(state, cards[0]), styleId: 'example:results.gone' } as { kind: string },
    ]) as unknown as FakeElement[];
    const { accuracy, maxCombo, mods } = first.source;
    expect(placeholderOf(fieldOf(lines, 'accuracy'))).toBe(`${(accuracy! * 100).toFixed(2)}%`);
    expect(placeholderOf(fieldOf(lines, 'combo'))).toBe(`${maxCombo!.toLocaleString('en-US')}x`);
    expect(placeholderOf(fieldOf(lines, 'mods'))).toBe(
      mods.filter((mod) => mod !== 'NM').join('') || 'NM',
    );
    type(fieldOf(lines, 'combo'), '1,412x');
    type(fieldOf(lines, 'accuracy'), '98.12%');
    expect(cardOf(state, cards[0]).topPlays?.edits[first!.id]).toEqual({
      combo: 1412,
      accuracy: 0.9812,
    });
  });

  it('changes one card and leaves the other as it was', () => {
    const { state, cards } = studio();
    const before = JSON.stringify(cardOf(state, cards[1]));
    const { lines } = topSection(state, [cards[0]], [first.id]);
    type(fieldOf(lines, 'title'), 'Typed beatmap');
    type(fieldOf(lines, 'date'), '2015-06-01');
    one(lines, '[data-studio="top-plays-add"]').click();
    expect(cardOf(state, cards[0]).topPlays?.edits[first!.id]).toEqual({
      title: 'Typed beatmap',
      date: Date.UTC(2015, 5, 1),
    });
    expect(JSON.stringify(cardOf(state, cards[1]))).toBe(before);
  });
});

describe('the framing of the pictures of several rows selected together', () => {
  const [first, second] = topPlayEntries(SAMPLE_SCENE_DATA);
  const picture = (letter: string, scale: number): FramedPicture => ({
    asset: { sha256: letter.repeat(64), type: 'png', name: `${letter}.png` },
    frame: { x: 0.5, y: -0.5, scale },
  });
  const RESET_FRAME = { x: 0, y: 0, scale: 1 };

  it('writes Reset framing of the avatars to each row, keeping the other values of each, as one step', () => {
    const { state, boards } = studio();
    restyle(state, boards[0], 'builtin:leaderboard.avatar');
    const set = (row: RowId, values: RowEdit): void => {
      expect(
        state.edit({ op: 'setRows', changes: [{ clip: boards[0], row, set: values }] }).ok,
      ).toBe(true);
    };
    set('s:1', { avatar: picture('a', 2), grade: 'B' });
    set('s:2', { avatar: picture('b', 3), name: 'Typed' });
    const { lines } = rowsSection(state, [boards[0]], ['s:1', 's:2', 's:3']);
    const before = structuredClone(boardOf(state, boards[0]).rows);
    one(lines, '[data-studio="player-reframe-avatar"]').click();
    const { edits } = boardOf(state, boards[0]).rows!;
    expect(edits['s:1']).toEqual({
      avatar: { ...picture('a', 1), frame: RESET_FRAME },
      grade: 'B',
    });
    expect(edits['s:2']).toEqual({
      avatar: { ...picture('b', 1), frame: RESET_FRAME },
      name: 'Typed',
    });
    // The third row has no picture of its own: it is left as it was.
    expect(edits['s:3']).toBeUndefined();
    state.undo();
    expect(boardOf(state, boards[0]).rows).toEqual(before);
  });

  it('writes Reset framing of the covers to each score, keeping the other values of each, as one step', () => {
    const { state, cards } = studio();
    const edit = (row: RowId, values: TopPlayEdit): void => {
      expect(
        state.edit({ op: 'setTopPlays', changes: [{ clip: cards[0], row, set: values }] }).ok,
      ).toBe(true);
    };
    edit(first!.id, { cover: picture('a', 2), grade: 'D' });
    edit(second!.id, { cover: picture('b', 3), title: 'Typed' });
    const { lines } = topSection(state, [cards[0]], [first!.id, second!.id]);
    const before = structuredClone(cardOf(state, cards[0]).topPlays);
    one(lines, '[data-studio="player-reframe-cover"]').click();
    const { edits } = cardOf(state, cards[0]).topPlays!;
    expect(edits[first!.id]).toEqual({
      cover: { ...picture('a', 1), frame: RESET_FRAME },
      grade: 'D',
    });
    expect(edits[second!.id]).toEqual({
      cover: { ...picture('b', 1), frame: RESET_FRAME },
      title: 'Typed',
    });
    state.undo();
    expect(cardOf(state, cards[0]).topPlays).toEqual(before);
  });
});

describe('the rows of a list of scores by keyboard', () => {
  const sections = {
    leaderboard: (rows: readonly RowId[]) => {
      const { state, boards } = studio();
      return rowsSection(state, [boards[0]], rows);
    },
    'top plays': (rows: readonly RowId[]) => {
      const { state, cards } = studio();
      return topSection(state, [cards[0]], rows);
    },
  };
  const listed = (lines: FakeElement[]): FakeElement[] =>
    allOf(one(lines, '.studio-rows'), '.studio-rows__row').filter(
      (row) => row.dataset.row !== 'live',
    );
  const idOf = (row: FakeElement): RowId => row.dataset.row as RowId;
  const press = (row: FakeElement, key: string, more: object = {}, target = row): boolean => {
    let taken = false;
    const event = { key, target, preventDefault: () => {}, stopPropagation: () => (taken = true) };
    for (const listener of row.listeners.get('keydown') ?? []) {
      listener({ ...event, ...more } as never);
    }
    return taken;
  };
  const focused = (): FakeElement | null => document.activeElement as unknown as FakeElement | null;
  const stops = (lines: FakeElement[], tabindex: string): RowId[] =>
    listed(lines)
      .filter((row) => row.getAttribute('tabindex') === tabindex)
      .map(idOf);

  it.each(['leaderboard', 'top plays'] as const)('of a %s are moved over and chosen', (name) => {
    const { ctx, lines } = sections[name]([]);
    const rows = listed(lines);
    expect(rows.length).toBeGreaterThan(2);
    const chosen = (): readonly RowId[] => ctx.rowSelection.rowsFor(ctx.state.selected.clips);
    expect(stops(lines, '0')).toEqual([idOf(rows[0]!)]);
    rows[0]!.focus();
    expect(press(rows[0]!, 'ArrowDown')).toBe(true);
    expect(focused()).toBe(rows[1]);
    expect(chosen()).toEqual([]);
    expect(press(rows[1]!, ' ')).toBe(true);
    expect(chosen()).toEqual([idOf(rows[1]!)]);
    press(rows[1]!, 'ArrowUp');
    expect(focused()).toBe(rows[0]);
    expect(press(rows[0]!, 'ArrowUp')).toBe(true);
    expect(focused()).toBe(rows[0]);
    press(rows[0]!, 'Enter');
    expect(chosen()).toEqual([idOf(rows[0]!)]);
  });

  it.each(['leaderboard', 'top plays'] as const)(
    'of a %s are read as rows of cells, the play’s own among them',
    (name) => {
      const { lines } = sections[name]([]);
      const rows = allOf(one(lines, '[role="grid"]'), '.studio-rows__row');
      expect(rows.some((row) => row.dataset.row === 'live')).toBe(true);
      for (const row of rows) {
        expect(row.getAttribute('role')).toBe('row');
        const cells = row.children.map((cell) => cell.getAttribute('role'));
        expect(cells).toEqual(Array.from({ length: 6 }, () => 'gridcell'));
        expect(allOf(row.children[0]!, 'input')).toHaveLength(1);
      }
    },
  );

  it('add a row with Ctrl and extend to one with Shift, as a click does', () => {
    const { ctx, lines } = sections.leaderboard(['s:1']);
    const rows = listed(lines);
    press(rows[2]!, ' ', { ctrlKey: true });
    expect(ctx.rowSelection.rowsFor(ctx.state.selected.clips)).toEqual(['s:1', 's:3']);
    press(rows[2]!, 'Enter', { shiftKey: true });
    expect(ctx.rowSelection.rowsFor(ctx.state.selected.clips)).toEqual(['s:1', 's:2', 's:3']);
  });

  it('have one stop of Tab, at the row chosen last or the one the focus is in', () => {
    const { lines } = sections.leaderboard(['s:3', 's:2']);
    const rows = listed(lines);
    expect(stops(lines, '0')).toEqual(['s:2']);
    expect(rows[1]!.getAttribute('aria-selected')).toBe('true');
    rows[3]!.querySelector('input')!.dispatch('focusin');
    expect(stops(lines, '0')).toEqual(['s:4']);
    expect(rows.map((row) => row.querySelector('input')!.getAttribute('tabindex'))).toEqual([
      '-1',
      '-1',
      '-1',
      '0',
    ]);
  });

  it('leave the keys of the tick, and Alt with an arrow, to others', () => {
    const { ctx, lines } = sections.leaderboard([]);
    const rows = listed(lines);
    expect(press(rows[0]!, ' ', {}, rows[0]!.querySelector('input')!)).toBe(false);
    expect(press(rows[0]!, 'ArrowDown', { altKey: true })).toBe(false);
    expect(press(rows[0]!, 'Delete')).toBe(false);
    expect(ctx.rowSelection.rowsFor(ctx.state.selected.clips)).toEqual([]);
  });

  it('do not take the focus at a press of the mouse, which leaves the field typed in', () => {
    const { lines } = sections.leaderboard([]);
    const left = vi.fn();
    Object.defineProperty(document, 'activeElement', { value: { blur: left } });
    const row = listed(lines)[0]!;
    const kept = vi.fn();
    const down = (target: FakeElement): void => {
      for (const listener of row.listeners.get('mousedown') ?? []) {
        listener({ type: 'mousedown', target, preventDefault: kept } as never);
      }
    };
    down(row.querySelector('input')!);
    expect(kept).not.toHaveBeenCalled();
    down(row.querySelector('.studio-rows__name')!);
    expect(kept).toHaveBeenCalledOnce();
    expect(left).toHaveBeenCalledOnce();
  });
});
