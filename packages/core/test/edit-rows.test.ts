/**
 * The rows of a leaderboard clip (`setRows`, `addRows`, `removeRows`, `resetRows`): each clip's
 * own, kept through a split, not kept by a layout preset, stored in a shape the check accepts,
 * counted as a use of a picture's file, and leaving a clip that has none drawn as it always was.
 */
import { describe, expect, it } from 'vitest';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import { lookKey, styleKey } from '../src/edit/clip-look.ts';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import { assetUses, removeAssetUses } from '../src/edit/index.ts';
import { applyLayoutPresetTracks } from '../src/edit/preset-tracks-apply.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { elementClipsOf } from '../src/edit/element-look.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { PROJECT_TRACKS, projectOf } from './project-fixtures.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { jobAssetHashes } from '../src/style-packs/style-assets.ts';
import { BOARD_ROWS_LIMITS } from '../src/widgets/board-rows.ts';
import type { AddedRow, BoardRows } from '../src/widgets/board-rows.ts';
import { boardQueryOf } from '../src/scenes/stored-options.ts';
import { boardViewKey, boardQueryKey } from '../src/widgets/board-query.ts';
import { clipOf, ok, refused } from './edit-ops-fixtures.ts';
import { element, timeline, videoTrack } from './edit-fixtures.ts';

const PICTURE = 'b'.repeat(64);
const FILE = { sha256: PICTURE, type: 'png' as const, name: 'me.png' };
const OWN = { asset: FILE, frame: { x: 0.5, y: 0, scale: 2 } };

const ADDED: AddedRow = {
  id: 'mine',
  name: 'Made up',
  score: 1_234_567,
  accuracy: 0.97,
  combo: 1000,
  mods: 'HD',
  pp: 321.5,
};

/** Two leaderboards (A and B) and a text that has no rows. */
function scenario(): EditTimeline {
  return timeline({
    video: [
      videoTrack('boards', [
        element('a', 'leaderboard', 0, 4000),
        element('b', 'leaderboard', 4000, 4000),
      ]),
      videoTrack('text', [element('t', 'text', 0, 8000)]),
    ],
  });
}

const rowsOf = (tl: EditTimeline, id: string): BoardRows | undefined =>
  (clipOf(tl, id) as ElementClip).rows;

describe('setRows', () => {
  it('types a value for a row of the clip named and for no other', () => {
    const result = ok(scenario(), {
      op: 'setRows',
      changes: [{ clip: 'a', row: 's:11', set: { name: 'Hidden', pp: 10 } }],
    });
    expect(rowsOf(result.timeline, 'a')).toEqual({
      edits: { 's:11': { name: 'Hidden', pp: 10 } },
      added: [],
    });
    expect(rowsOf(result.timeline, 'b')).toBeUndefined();
    expect(result.label).toBe('Rows of Leaderboard');
  });

  it('writes each change to its own clip in one step', () => {
    const result = ok(scenario(), {
      op: 'setRows',
      changes: [
        { clip: 'a', row: 's:11', set: { shown: false } },
        { clip: 'b', row: 's:12', set: { combo: 5 } },
      ],
    });
    expect(rowsOf(result.timeline, 'a')!.edits).toEqual({ 's:11': { shown: false } });
    expect(rowsOf(result.timeline, 'b')!.edits).toEqual({ 's:12': { combo: 5 } });
    expect(result.label).toBe('Rows of 2 leaderboards');
  });

  it('puts a field back and leaves no row of its own once nothing is typed', () => {
    let tl = ok(scenario(), {
      op: 'setRows',
      changes: [{ clip: 'a', row: 's:11', set: { name: 'X', shown: false } }],
    }).timeline;
    tl = ok(tl, { op: 'setRows', changes: [{ clip: 'a', row: 's:11', reset: ['name'] }] }).timeline;
    expect(rowsOf(tl, 'a')!.edits).toEqual({ 's:11': { shown: false } });
    tl = ok(tl, {
      op: 'setRows',
      changes: [{ clip: 'a', row: 's:11', reset: ['shown'] }],
    }).timeline;
    expect(rowsOf(tl, 'a')).toBeUndefined();
  });

  it('refuses a clip that is not a leaderboard, a row that has no valid id and a bad value', () => {
    const set = (clip: string, row: string, value: object): string =>
      refused(scenario(), {
        op: 'setRows',
        changes: [{ clip, row: row as 's:1', set: value }],
      });
    expect(set('t', 's:1', { shown: false })).toContain('is not a leaderboard');
    expect(set('a', 'x:1', { shown: false })).toContain('There is no row');
    expect(set('a', 's:1', { score: -1 })).toContain('Not a valid value');
    expect(set('a', 's:1', { accuracy: 1.5 })).toContain('Not a valid value');
    expect(set('a', 's:1', { mods: 'hd' })).toContain('Not a valid value');
    // Mods are written two letters each; a stray letter is no mod.
    expect(set('a', 's:1', { mods: 'HDD' })).toContain('Not a valid value');
    // A country is not part of a row.
    expect(set('a', 's:1', { country: 'NZ' })).toContain('Not a valid value');
    expect(set('a', 's:1', { name: '' })).toContain('Not a valid value');
    expect(set('a', 's:1', { name: 'x'.repeat(BOARD_ROWS_LIMITS.name + 1) })).toContain(
      'Not a valid value',
    );
    expect(set('a', 's:1', { bogus: 1 })).toContain('Not a valid value');
  });

  it('accepts the edges of every value, whitespace-only and 15 wide letters in a name', () => {
    const edge = {
      name: 'W'.repeat(15),
      mods: '',
      score: 0,
      accuracy: 1,
      combo: 99_999,
      pp: 100_000,
    };
    const result = ok(scenario(), {
      op: 'setRows',
      changes: [{ clip: 'a', row: 's:1', set: edge }],
    });
    expect(rowsOf(result.timeline, 'a')!.edits['s:1']).toEqual(edge);
    const cjk = '玩'.repeat(BOARD_ROWS_LIMITS.name);
    expect(
      ok(scenario(), { op: 'setRows', changes: [{ clip: 'a', row: 's:1', set: { name: cjk } }] }),
    ).toBeDefined();
  });

  it('keeps at most 200 changed rows on a clip', () => {
    let tl = scenario();
    for (let batch = 0; batch < 4; batch++) {
      tl = ok(tl, {
        op: 'setRows',
        changes: Array.from({ length: 50 }, (_, i) => ({
          clip: 'a',
          row: `s:${batch * 50 + i + 1}` as 's:1',
          set: { shown: false },
        })),
      }).timeline;
    }
    expect(Object.keys(rowsOf(tl, 'a')!.edits)).toHaveLength(BOARD_ROWS_LIMITS.edited);
    expect(
      refused(tl, {
        op: 'setRows',
        changes: [{ clip: 'a', row: 's:999', set: { shown: false } }],
      }),
    ).toContain('At most 200');
    // A row that has been changed already can still be changed.
    expect(
      ok(tl, { op: 'setRows', changes: [{ clip: 'a', row: 's:1', set: { name: 'Again' } }] }),
    ).toBeDefined();
  });
});

describe('addRows and removeRows', () => {
  it('give each clip its own copy of the row and take it off again', () => {
    let tl = ok(scenario(), { op: 'addRows', clips: ['a', 'b'], row: ADDED }).timeline;
    expect(rowsOf(tl, 'a')!.added).toEqual([ADDED]);
    expect(rowsOf(tl, 'a')!.added[0]).not.toBe(rowsOf(tl, 'b')!.added[0]);
    // Typing into the added row changes it on that clip alone.
    tl = ok(tl, {
      op: 'setRows',
      changes: [{ clip: 'a', row: 'a:mine', set: { name: 'Renamed', shown: false } }],
    }).timeline;
    // What is typed for it is kept with the typed values of the other rows; the row is as it was added.
    expect(rowsOf(tl, 'a')!.edits).toEqual({ 'a:mine': { name: 'Renamed', shown: false } });
    expect(rowsOf(tl, 'a')!.added).toEqual([ADDED]);
    expect(rowsOf(tl, 'b')).toEqual({ edits: {}, added: [ADDED] });
    tl = ok(tl, { op: 'removeRows', clips: ['a'], rows: ['a:mine'] }).timeline;
    expect(rowsOf(tl, 'a')).toBeUndefined();
    expect(rowsOf(tl, 'b')!.added).toHaveLength(1);
  });

  it('refuse a second row with the same id, too many rows and a bad row', () => {
    const tl = ok(scenario(), { op: 'addRows', clips: ['a'], row: ADDED }).timeline;
    expect(refused(tl, { op: 'addRows', clips: ['a'], row: ADDED })).toContain('has this row');
    expect(refused(scenario(), { op: 'addRows', clips: ['t'], row: ADDED })).toContain(
      'is not a leaderboard',
    );
    expect(
      refused(scenario(), { op: 'addRows', clips: ['a'], row: { ...ADDED, id: 'a b' } }),
    ).toContain('Not a valid row');
    let full = scenario();
    for (let i = 0; i < BOARD_ROWS_LIMITS.added; i++) {
      full = ok(full, { op: 'addRows', clips: ['a'], row: { ...ADDED, id: `r${i}` } }).timeline;
    }
    expect(refused(full, { op: 'addRows', clips: ['a'], row: ADDED })).toContain('At most 100');
  });

  it('say so when a row to take off is not an added one', () => {
    expect(refused(scenario(), { op: 'removeRows', clips: ['a'], rows: ['s:1'] })).toContain(
      'has none of these rows',
    );
  });

  it('keep a row with no pp', () => {
    const tl = ok(scenario(), {
      op: 'addRows',
      clips: ['a'],
      row: { ...ADDED, pp: null },
    }).timeline;
    expect(rowsOf(tl, 'a')!.added[0]!.pp).toBeNull();
  });
});

describe('resetRows', () => {
  it('puts the clips named back to the website’s rows', () => {
    let tl = ok(scenario(), { op: 'addRows', clips: ['a', 'b'], row: ADDED }).timeline;
    tl = ok(tl, {
      op: 'setRows',
      changes: [{ clip: 'a', row: 's:1', set: { shown: false } }],
    }).timeline;
    tl = ok(tl, { op: 'resetRows', clips: ['a'] }).timeline;
    expect(rowsOf(tl, 'a')).toBeUndefined();
    expect(rowsOf(tl, 'b')).toBeDefined();
  });

  it('is refused for clips with no row of their own', () => {
    expect(refused(scenario(), { op: 'resetRows', clips: ['a'] })).toContain('no row of its own');
  });
});

describe('the stored rows', () => {
  it('are checked: only a leaderboard has them, and each value must be of its kind', () => {
    const tl = ok(scenario(), { op: 'addRows', clips: ['a'], row: ADDED }).timeline;
    expect(editTimelineProblem(tl, { looks: 'stored', assets: [] })).toBeNull();
    const text = clipOf(tl, 't') as ElementClip;
    text.rows = { edits: { 's:1': { shown: false } }, added: [] };
    expect(editTimelineProblem(tl, { looks: 'stored', assets: [] })).toContain(
      'only a leaderboard',
    );
    delete text.rows;
    (clipOf(tl, 'a') as ElementClip).rows = { edits: {}, added: [] };
    expect(editTimelineProblem(tl, { looks: 'stored', assets: [] })).toContain('no row');
    (clipOf(tl, 'a') as ElementClip).rows = {
      edits: { 'bad id': { shown: false } },
      added: [],
    };
    expect(editTimelineProblem(tl, { looks: 'stored', assets: [] })).toContain('row ids');
    (clipOf(tl, 'a') as ElementClip).rows = {
      edits: { 's:1': { shown: false } },
      added: [ADDED, ADDED],
    };
    expect(editTimelineProblem(tl, { looks: 'stored', assets: [] })).toContain('different');
  });

  it('refuse a stored row with a country, or with mods of an odd length, as any other invalid field', () => {
    const tl = ok(scenario(), { op: 'addRows', clips: ['a'], row: ADDED }).timeline;
    const store = (rows: unknown): string | null => {
      (clipOf(tl, 'a') as ElementClip).rows = rows as BoardRows;
      return editTimelineProblem(tl, { looks: 'stored', assets: [] });
    };
    expect(store({ edits: { 's:1': { country: 'NZ' } }, added: [] })).toContain('rows.edits.s:1');
    expect(store({ edits: {}, added: [{ ...ADDED, country: 'NZ' }] })).toContain('rows.added[0]');
    expect(store({ edits: { 's:1': { mods: 'HDD' } }, added: [] })).toContain(
      'rows.edits.s:1.mods',
    );
    expect(store({ edits: {}, added: [{ ...ADDED, mods: 'HDD' }] })).toContain(
      'rows.added[0].mods',
    );
    expect(store({ edits: { 's:1': { mods: 'HDDT' } }, added: [] })).toBeNull();
  });
});

describe('a split', () => {
  it('copies the rows to both halves, which then change on their own', () => {
    const typed = ok(scenario(), {
      op: 'setRows',
      changes: [{ clip: 'a', row: 's:1', set: { name: 'Typed' } }],
    }).timeline;
    const split = ok(typed, { op: 'split', clips: ['a'], at: 2000, alone: false });
    const halves = split.timeline.video[0]!.clips.filter(
      (clip) => clip.kind === 'element' && clip.type === 'leaderboard' && clip.start < 4000,
    ) as ElementClip[];
    expect(halves).toHaveLength(2);
    expect(halves[0]!.rows).toEqual(halves[1]!.rows);
    expect(halves[0]!.rows).not.toBe(halves[1]!.rows);
    const changed = ok(split.timeline, {
      op: 'setRows',
      changes: [{ clip: halves[0]!.id, row: 's:1', set: { pp: 1 } }],
    });
    expect(rowsOf(changed.timeline, halves[1]!.id)!.edits).toEqual({ 's:1': { name: 'Typed' } });
  });
});

describe('a layout preset', () => {
  it('does not keep the rows when it is saved, and is saved the same with or without them', () => {
    const typed = ok(scenario(), { op: 'addRows', clips: ['a'], row: ADDED }).timeline;
    expect(JSON.stringify(layoutPresetTracksOf(typed, 20))).not.toContain('Made up');
    expect(JSON.stringify(layoutPresetTracksOf(typed, 20))).not.toContain('"rows"');
    expect(JSON.stringify(layoutPresetTracksOf(typed, 20))).toBe(
      JSON.stringify(layoutPresetTracksOf(scenario(), 20)),
    );
  });
});

describe('a layout preset applied to a time line', () => {
  it('keeps the rows of a leaderboard clip that is already there, and the clip the preset brings has none', () => {
    const before = projectOf(PROJECT_TRACKS);
    const board = elementClipsOf(before).find((clip) => clip.type === 'leaderboard')!;
    const typed = ok(before, { op: 'addRows', clips: [board.id], row: ADDED }).timeline;
    const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === 'builtin:arc')!;
    const after = applyLayoutPresetTracks(typed, preset.parts.tracks, { appears: {} }).timeline;
    const boards = elementClipsOf(after).filter((clip) => clip.type === 'leaderboard');
    expect(boards.length).toBeGreaterThan(0);
    const kept = boards.find((clip) => clip.id === board.id)!;
    expect(kept.rows?.added).toEqual([ADDED]);
    expect(boards.filter((clip) => clip.id !== board.id && clip.rows !== undefined)).toEqual([]);
  });
});

describe('the look of a clip', () => {
  it('differs with the rows and is the one it always was without them', () => {
    const plain = element('a', 'leaderboard', 0, 1000);
    const typed = { ...plain, rows: { edits: { 's:1': { name: 'X' } }, added: [] } };
    expect(lookKey(typed)).not.toBe(lookKey(plain));
    expect(lookKey({ ...plain, rows: { edits: {}, added: [ADDED] } })).not.toBe(lookKey(typed));
    // The order the edits were written in does not matter.
    const a = {
      ...plain,
      rows: { edits: { 's:1': { name: 'X', pp: 1 }, 's:2': { combo: 1 } }, added: [] },
    };
    const b = {
      ...plain,
      rows: { edits: { 's:2': { combo: 1 }, 's:1': { pp: 1, name: 'X' } }, added: [] },
    };
    expect(lookKey(a)).toBe(lookKey(b));
    // With no rows the key is the style's own, as it was before rows existed.
    expect(lookKey(plain)).toBe(styleKey(plain));
  });

  it('puts the rows in the board query of a leaderboard only, which has the same data key', () => {
    const rows: BoardRows = { edits: { 's:1': { shown: false } }, added: [] };
    const plain = element('a', 'leaderboard', 0, 1000);
    const owner = {
      type: 'leaderboard' as const,
      styleId: plain.styleId,
      options: plain.options,
      shape: 'horizontal' as const,
    };
    const without = boardQueryOf(BUILTIN_STYLES, owner);
    const withRows = boardQueryOf(BUILTIN_STYLES, { ...owner, rows });
    expect(without.rows).toBeUndefined();
    expect(withRows.rows).toBe(rows);
    expect(boardQueryKey(withRows)).toBe(boardQueryKey(without));
    expect(boardViewKey(withRows)).not.toBe(boardViewKey(without));
    expect(boardViewKey(withRows)).toBe(
      boardViewKey(boardQueryOf(BUILTIN_STYLES, { ...owner, rows })),
    );
    // Without rows it adds only that a leaderboard draws it.
    expect(boardViewKey(without)).toBe(`${boardQueryKey(without)}+`);
    // Empty rows are no rows.
    expect(
      boardQueryOf(BUILTIN_STYLES, { ...owner, rows: { edits: {}, added: [] } }).rows,
    ).toBeUndefined();
    // Another kind of clip has none, whatever it is given.
    const text = element('t', 'text', 0, 1000);
    expect(
      boardQueryOf(BUILTIN_STYLES, {
        shape: 'horizontal',
        type: 'text',
        styleId: text.styleId,
        options: {},
        rows,
      }).rows,
    ).toBeUndefined();
  });
});

describe('the pictures of rows', () => {
  const withPictures = (): EditTimeline => {
    let tl = ok(scenario(), {
      op: 'setRows',
      changes: [{ clip: 'a', row: 's:1', set: { avatar: OWN, name: 'Keep me' } }],
    }).timeline;
    tl = ok(tl, { op: 'addRows', clips: ['b'], row: { ...ADDED, avatar: OWN } }).timeline;
    return tl;
  };

  it('are files the job lists, which must be pictures', () => {
    const clips = withPictures().video.flatMap((track) => track.clips) as ElementClip[];
    expect([...jobAssetHashes({ clips }, BUILTIN_STYLES)]).toEqual([PICTURE]);
    const video = { asset: { sha256: PICTURE, type: 'mp4', name: 'x.mp4' }, frame: OWN.frame };
    expect(
      editTimelineProblem(ok(scenario(), { op: 'addRows', clips: ['a'], row: ADDED }).timeline, {
        looks: 'stored',
        assets: [],
      }),
    ).toBeNull();
    expect(
      refused(scenario(), {
        op: 'setRows',
        changes: [{ clip: 'a', row: 's:1', set: { avatar: video as never } }],
      }),
    ).toContain('Not a valid value');
  });

  it('are listed among the uses of their file and taken off when it is removed', () => {
    const tl = withPictures();
    expect(assetUses(tl, PICTURE, BUILTIN_STYLES).pictures).toEqual([
      { id: 'a', scene: null, type: 'leaderboard', fields: [], rows: 1, badges: 0 },
      { id: 'b', scene: null, type: 'leaderboard', fields: [], rows: 1, badges: 0 },
    ]);
    const removal = removeAssetUses(tl, PICTURE, BUILTIN_STYLES);
    if (!removal.ok) throw new Error(removal.reason);
    // The clips stay with everything else typed; the pictures go.
    expect(rowsOf(removal.timeline, 'a')).toEqual({
      edits: { 's:1': { name: 'Keep me' } },
      added: [],
    });
    expect(rowsOf(removal.timeline, 'b')!.added[0]!.avatar).toBeUndefined();
    expect(editTimelineProblem(removal.timeline, { looks: 'stored', assets: [] })).toBeNull();
  });

  it('leave nothing of a row that held only a picture', () => {
    const tl = ok(scenario(), {
      op: 'setRows',
      changes: [{ clip: 'a', row: 's:1', set: { avatar: OWN } }],
    }).timeline;
    const removal = removeAssetUses(tl, PICTURE, BUILTIN_STYLES);
    if (!removal.ok) throw new Error(removal.reason);
    expect(rowsOf(removal.timeline, 'a')).toBeUndefined();
  });
});
