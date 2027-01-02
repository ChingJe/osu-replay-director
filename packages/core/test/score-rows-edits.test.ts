/**
 * Editing the rows of leaderboards and the best scores of results cards with every value a row
 * has: what is typed is stored on the clip named and on no other, goes with the clip through a
 * split and a change of style, is left out of a layout preset, is refused outside its limits, and
 * a picture typed for a best score is a file the project uses.
 */
import { describe, expect, it } from 'vitest';
import { cardLooksOf } from '../src/edit/card-look.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import { clipProperties } from '../src/edit/clip-properties.ts';
import type { EditTimeline, ElementClip, SceneClip } from '../src/edit/edit-timeline.ts';
import { assetUses, removeAssetUses } from '../src/edit/index.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import {
  boardRowFieldsOf,
  rowFieldEditable,
  topPlayFieldsOf,
} from '../src/style-packs/row-fields.ts';
import { sceneDataForCard } from '../src/scenes/player-values.ts';
import { TOP_PLAYS_LIMITS } from '../src/scenes/top-plays.ts';
import type { TopPlayEdit, TopPlays } from '../src/scenes/top-plays.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { BOARD_ROW_FIELDS, TOP_PLAY_FIELDS } from '../src/style-packs/row-reads.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import { jobAssetHashes } from '../src/style-packs/style-assets.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import type { StyleDefinition } from '../src/styles/registry.ts';
import { BOARD_ROWS_LIMITS } from '../src/widgets/board-rows.ts';
import type { AddedRow, BoardRows, RowEdit } from '../src/widgets/board-rows.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { element, scene, timeline, videoTrack } from './edit-fixtures.ts';
import { CTX, clipOf, ok, refused } from './edit-ops-fixtures.ts';

const PICTURE = 'b'.repeat(64);
const OWN = {
  asset: { sha256: PICTURE, type: 'png' as const, name: 'cover.png' },
  frame: { x: 0.5, y: 0, scale: 2 },
};
const DATE = Date.UTC(2021, 0, 2);

/** Every value of a row typed at once: the two a row gained among them. */
const ROW: RowEdit = {
  name: 'Typed',
  grade: 'XH',
  mods: 'HD',
  accuracy: 0.5,
  combo: 7,
  misses: 42,
  pp: 75,
  score: 123,
};
/** Every value of a best score typed at once: the five a score gained among them. */
const SCORE: TopPlayEdit = {
  title: 'Typed',
  version: 'Typed diff',
  cover: OWN,
  grade: 'D',
  mods: 'HR',
  accuracy: 0.5,
  combo: 77,
  pp: 450,
  date: DATE,
};

const ADDED: AddedRow = {
  id: 'mine',
  name: 'Made up',
  score: 1_234_567,
  accuracy: 0.97,
  combo: 1000,
  mods: 'HD',
  pp: 321.5,
  grade: 'A',
  misses: 4,
};

/** A card of a pack that writes the accuracy of each best score, which the built-in cards do not. */
const ACCURACY_CARD: StyleDefinition = {
  id: 'test:results.accuracy',
  type: 'results',
  name: 'Accuracy',
  options: [],
  needs: ['online'],
  reads: {
    items: { 'online.topPlays': ['item.title', 'item.accuracy.text'] },
    topPlayMods: false,
    rowMods: false,
  },
};
/** A card of a pack that writes the difficulty of each best score, which the built-in cards do not. */
const DIFFICULTY_CARD: StyleDefinition = {
  id: 'test:results.difficulty',
  type: 'results',
  name: 'Difficulty',
  options: [],
  needs: ['online'],
  reads: {
    items: { 'online.topPlays': ['item.title', 'item.version'] },
    topPlayMods: false,
    rowMods: false,
  },
};
const STYLES = registryWithPacks(BUILTIN_STYLES, [ACCURACY_CARD, DIFFICULTY_CARD]);
const WITH_PACK = { ...CTX, styles: STYLES };

/** Two leaderboards (A in Arc, B in Classic) and two results cards (C and D). */
function scenario(): EditTimeline {
  return timeline({
    video: [
      videoTrack('boards', [
        element('a', 'leaderboard', 0, 4000, { styleId: 'builtin:leaderboard.arc' }),
        element('b', 'leaderboard', 4000, 4000, { styleId: 'builtin:leaderboard.classic' }),
      ]),
      videoTrack('cards', [
        scene('c', 0, 4000, { scene: 'results' }),
        scene('d', 4000, 4000, { scene: 'results' }),
      ]),
    ],
  });
}

const rowsOf = (tl: EditTimeline, id: string): BoardRows | undefined =>
  (clipOf(tl, id) as ElementClip).rows;
const topOf = (tl: EditTimeline, id: string): TopPlays | undefined =>
  (clipOf(tl, id) as SceneClip).topPlays;

describe('a row added to several leaderboards at once', () => {
  it('is the same row in each: typing its pp once sets it in both', () => {
    let tl = ok(scenario(), { op: 'addRows', clips: ['a', 'b'], row: ADDED }).timeline;
    expect(rowsOf(tl, 'a')!.added[0]!.id).toBe(rowsOf(tl, 'b')!.added[0]!.id);
    tl = ok(tl, {
      op: 'setRows',
      changes: ['a', 'b'].map((clip) => ({ clip, row: 'a:mine' as const, set: { pp: 999 } })),
    }).timeline;
    for (const clip of ['a', 'b']) {
      expect(rowsOf(tl, clip)).toEqual({ edits: { 'a:mine': { pp: 999 } }, added: [ADDED] });
    }
    // Each has its own copy: one changed alone leaves the other.
    tl = ok(tl, {
      op: 'setRows',
      changes: [{ clip: 'a', row: 'a:mine', set: { pp: 1 } }],
    }).timeline;
    expect(rowsOf(tl, 'b')!.edits['a:mine']).toEqual({ pp: 999 });
  });

  it('typed for a row a clip does not have is refused', () => {
    expect(
      refused(scenario(), {
        op: 'setRows',
        changes: [{ clip: 'a', row: 'a:none', set: { pp: 1 } }],
      }),
    ).toContain('There is no row a:none');
    expect(
      refused(scenario(), {
        op: 'setTopPlays',
        changes: [{ clip: 'c', row: 'a:none', set: { pp: 1 } }],
      }),
    ).toContain('There is no score a:none');
  });

  it('taken off again takes what was typed for it too', () => {
    let tl = ok(scenario(), { op: 'addRows', clips: ['a'], row: ADDED }).timeline;
    tl = ok(tl, {
      op: 'setRows',
      changes: [{ clip: 'a', row: 'a:mine', set: { pp: 1 } }],
    }).timeline;
    tl = ok(tl, { op: 'removeRows', clips: ['a'], rows: ['a:mine'] }).timeline;
    expect(rowsOf(tl, 'a')).toBeUndefined();
  });
});

describe('a split', () => {
  it('copies every value typed for a row to both halves, which then change on their own', () => {
    const typed = ok(scenario(), {
      op: 'setRows',
      changes: [{ clip: 'a', row: 's:1', set: ROW }],
    }).timeline;
    const split = ok(typed, { op: 'split', clips: ['a'], at: 2000, alone: false }).timeline;
    const halves = split.video[0]!.clips.filter((clip) => clip.start < 4000) as ElementClip[];
    expect(halves).toHaveLength(2);
    expect(halves[0]!.rows!.edits['s:1']).toEqual(ROW);
    expect(halves[1]!.rows!.edits['s:1']).toEqual(ROW);
    const changed = ok(split, {
      op: 'setRows',
      changes: [{ clip: halves[0]!.id, row: 's:1', set: { grade: 'F', misses: 1 } }],
    }).timeline;
    expect(rowsOf(changed, halves[0]!.id)!.edits['s:1']).toMatchObject({ grade: 'F', misses: 1 });
    expect(rowsOf(changed, halves[1]!.id)!.edits['s:1']).toEqual(ROW);
  });

  it('copies every value typed for a best score to both halves', () => {
    const typed = ok(scenario(), {
      op: 'setTopPlays',
      changes: [{ clip: 'c', row: 's:1', set: SCORE }],
    }).timeline;
    const split = ok(typed, { op: 'split', clips: ['c'], at: 2000, alone: false }).timeline;
    const halves = split.video[1]!.clips.filter((clip) => clip.start < 4000) as SceneClip[];
    expect(halves).toHaveLength(2);
    expect(halves[0]!.topPlays!.edits['s:1']).toEqual(SCORE);
    expect(halves[1]!.topPlays!.edits['s:1']).toEqual(SCORE);
    const changed = ok(split, {
      op: 'setTopPlays',
      changes: [{ clip: halves[0]!.id, row: 's:1', set: { version: 'Other', combo: 1 } }],
    }).timeline;
    expect(topOf(changed, halves[1]!.id)!.edits['s:1']).toEqual(SCORE);
  });
});

describe('a layout preset', () => {
  it('keeps neither the rows nor the best scores, whatever was typed', () => {
    let tl = ok(scenario(), {
      op: 'setRows',
      changes: [{ clip: 'a', row: 's:1', set: ROW }],
    }).timeline;
    tl = ok(tl, { op: 'addRows', clips: ['a'], row: ADDED }).timeline;
    tl = ok(tl, { op: 'setTopPlays', changes: [{ clip: 'c', row: 's:1', set: SCORE }] }).timeline;
    const saved = JSON.stringify([
      layoutPresetTracksOf(tl, 20),
      cardLooksOf(tl, { playerCard: [], beatmapCard: [], results: [] }),
    ]);
    expect(saved).toBe(
      JSON.stringify([
        layoutPresetTracksOf(scenario(), 20),
        cardLooksOf(scenario(), { playerCard: [], beatmapCard: [], results: [] }),
      ]),
    );
    for (const word of ['"rows"', '"topPlays"', '"misses"', '"grade"', 'Typed diff', PICTURE]) {
      expect(saved).not.toContain(word);
    }
  });
});

describe('another style', () => {
  it('leaves the rows of a leaderboard as they are', () => {
    let tl = ok(scenario(), {
      op: 'setRows',
      changes: [{ clip: 'a', row: 's:1', set: ROW }],
    }).timeline;
    tl = ok(tl, { op: 'addRows', clips: ['a'], row: ADDED }).timeline;
    const before = rowsOf(tl, 'a');
    tl = ok(tl, { op: 'setLook', clips: ['a'], styleId: 'builtin:leaderboard.classic' }).timeline;
    expect((clipOf(tl, 'a') as ElementClip).styleId).toBe('builtin:leaderboard.classic');
    expect(rowsOf(tl, 'a')).toEqual(before);
  });

  it('keeps an accuracy typed for a best score that it does not show, and draws it when shown again', () => {
    const start = timeline({
      video: [
        videoTrack('cards', [scene('c', 0, 4000, { scene: 'results', styleId: ACCURACY_CARD.id })]),
      ],
    });
    let tl = ok(
      start,
      { op: 'setTopPlays', changes: [{ clip: 'c', row: 's:1400', set: { accuracy: 0.5 } }] },
      WITH_PACK,
    ).timeline;
    const stored = topOf(tl, 'c');
    const editable = (): boolean =>
      rowFieldEditable(
        topPlayFieldsOf(STYLES, (clipOf(tl, 'c') as SceneClip).styleId),
        'accuracy',
        { gradeFollowsAccuracy: false },
      );
    expect(editable()).toBe(true);
    // A built-in card writes no accuracy: the value stays with the clip, greyed.
    tl = ok(
      tl,
      { op: 'setLook', clips: ['c'], styleId: 'builtin:results.arc' },
      WITH_PACK,
    ).timeline;
    expect(topOf(tl, 'c')).toEqual(stored);
    expect(editable()).toBe(false);
    // Back in the style that writes it, it is what the style reads.
    tl = ok(tl, { op: 'setLook', clips: ['c'], styleId: ACCURACY_CARD.id }, WITH_PACK).timeline;
    expect(topOf(tl, 'c')).toEqual(stored);
    expect(editable()).toBe(true);
    const data = sampleSceneData({ online: true, failed: false });
    data.online = {
      ...data.online!,
      topPlays: [{ ...data.online!.topPlays[0]!, scoreId: 1400 }],
    };
    const items = sceneValues(sceneDataForCard(data, { topPlays: topOf(tl, 'c') })).get(
      'online.topPlays',
    ) as Item[];
    expect(items.find((item) => item.live !== true)!['accuracy.text']).toBe('50.00%');
  });

  it('of one card leaves the difficulty typed for another card as it is, greyed there as before', () => {
    let tl = ok(
      scenario(),
      {
        op: 'setTopPlays',
        changes: [
          { clip: 'c', row: 's:1', set: { version: 'Typed diff' } },
          { clip: 'd', row: 's:1', set: { version: 'Other diff' } },
        ],
      },
      WITH_PACK,
    ).timeline;
    const styleOf = (id: string): string => (clipOf(tl, id) as SceneClip).styleId;
    const editable = (id: string): boolean =>
      rowFieldEditable(topPlayFieldsOf(STYLES, styleOf(id)), 'version', {
        gradeFollowsAccuracy: false,
      });
    const before = { style: styleOf('d'), own: topOf(tl, 'd'), changed: topOf(tl, 'c') };
    expect(before.own).toEqual({ edits: { 's:1': { version: 'Other diff' } }, added: [] });
    // Neither card's style writes the difficulty: it is greyed on both.
    expect([editable('c'), editable('d')]).toEqual([false, false]);
    tl = ok(tl, { op: 'setLook', clips: ['c'], styleId: DIFFICULTY_CARD.id }, WITH_PACK).timeline;
    expect(styleOf('c')).toBe(DIFFICULTY_CARD.id);
    expect(editable('c')).toBe(true);
    expect(topOf(tl, 'c')).toEqual(before.changed);
    // The other card is in the style it was in, with what was typed for it, still greyed.
    expect(styleOf('d')).toBe(before.style);
    expect(topOf(tl, 'd')).toEqual(before.own);
    expect(editable('d')).toBe(false);
  });
});

describe('a value typed with clips of several styles selected', () => {
  it('is written to every clip named, also the one whose style does not show it', () => {
    // Arc shows the accuracy of a row, Classic does not.
    const arc = boardRowFieldsOf(BUILTIN_STYLES, 'builtin:leaderboard.arc', 'pp');
    const classic = boardRowFieldsOf(BUILTIN_STYLES, 'builtin:leaderboard.classic', 'pp');
    expect([arc.has('accuracy'), classic.has('accuracy')]).toEqual([true, false]);
    const tl = ok(scenario(), {
      op: 'setRows',
      changes: ['a', 'b'].map((clip) => ({ clip, row: 's:1' as const, set: { accuracy: 0.5 } })),
    }).timeline;
    expect(rowsOf(tl, 'a')!.edits['s:1']).toEqual({ accuracy: 0.5 });
    expect(rowsOf(tl, 'b')!.edits['s:1']).toEqual({ accuracy: 0.5 });
  });

  it('is cleared with the row, greyed or not, when the row is reset', () => {
    // A built-in card shows no accuracy, difficulty or combo of a best score.
    const fields = topPlayFieldsOf(BUILTIN_STYLES, 'builtin:results.arc');
    expect(TOP_PLAY_FIELDS.filter((field) => !fields.has(field))).toEqual([
      'version',
      'accuracy',
      'combo',
    ]);
    let tl = ok(scenario(), {
      op: 'setTopPlays',
      changes: [{ clip: 'c', row: 's:1', set: SCORE }],
    }).timeline;
    // "Reset the row" puts back every value of the row.
    tl = ok(tl, {
      op: 'setTopPlays',
      changes: [{ clip: 'c', row: 's:1', reset: [...TOP_PLAY_FIELDS] }],
    }).timeline;
    expect(topOf(tl, 'c')).toBeUndefined();
    // The same for a leaderboard in a style that shows only the name and the pp.
    tl = ok(tl, { op: 'setRows', changes: [{ clip: 'b', row: 's:1', set: ROW }] }).timeline;
    tl = ok(tl, {
      op: 'setRows',
      changes: [{ clip: 'b', row: 's:1', reset: [...BOARD_ROW_FIELDS] }],
    }).timeline;
    expect(rowsOf(tl, 'b')).toBeUndefined();
  });
});

describe('a value outside its limits', () => {
  const row = (set: object): string =>
    refused(scenario(), {
      op: 'setRows',
      changes: [{ clip: 'a', row: 's:1', set: set as RowEdit }],
    });
  const top = (set: object): string =>
    refused(scenario(), {
      op: 'setTopPlays',
      changes: [{ clip: 'c', row: 's:1', set: set as TopPlayEdit }],
    });

  it('is refused for a row of a leaderboard', () => {
    expect(BOARD_ROWS_LIMITS.misses).toEqual({ min: 0, max: 99_999 });
    expect(row({ misses: 100_000 })).toContain('s:1.misses');
    expect(row({ misses: -1 })).toContain('s:1.misses');
    expect(row({ misses: 1.5 })).toContain('s:1.misses');
    expect(row({ grade: 'E' })).toContain('s:1.grade');
    expect(row({ grade: 's' })).toContain('s:1.grade');
    for (const grade of ['XH', 'X', 'SH', 'S', 'A', 'B', 'C', 'D', 'F'] as const) {
      expect(
        rowsOf(
          ok(scenario(), { op: 'setRows', changes: [{ clip: 'a', row: 's:1', set: { grade } }] })
            .timeline,
          'a',
        )!.edits['s:1'],
      ).toEqual({ grade });
    }
    // An added row is checked the same.
    const add = (extra: object): string =>
      refused(scenario(), { op: 'addRows', clips: ['a'], row: { ...ADDED, ...extra } as AddedRow });
    expect(add({ misses: 100_000 })).toContain('misses');
    expect(add({ grade: 'E' })).toContain('grade');
  });

  it('is refused for a best score of a card', () => {
    expect(TOP_PLAYS_LIMITS.version).toBe(80);
    expect(TOP_PLAYS_LIMITS.combo).toEqual({ min: 0, max: 99_999 });
    expect(TOP_PLAYS_LIMITS.date).toEqual({
      min: Date.UTC(2007, 0, 1),
      max: Date.UTC(2099, 11, 31, 23, 59, 59, 999),
    });
    expect(top({ version: 'x'.repeat(81) })).toContain('s:1.version');
    expect(top({ grade: 'E' })).toContain('s:1.grade');
    expect(top({ combo: 100_000 })).toContain('s:1.combo');
    expect(top({ combo: 1.5 })).toContain('s:1.combo');
    expect(top({ date: Date.UTC(2006, 11, 31, 23, 59, 59, 999) })).toContain('s:1.date');
    expect(top({ date: Date.UTC(2100, 0, 1) })).toContain('s:1.date');
    expect(top({ date: '2020-01-01' })).toContain('s:1.date');
    expect(top({ date: DATE + 0.5 })).toContain('s:1.date');
    expect(
      top({ cover: { asset: { sha256: PICTURE, type: 'mp4', name: 'x.mp4' }, frame: OWN.frame } }),
    ).toContain('Not a valid value');
    const moving = {
      asset: { sha256: PICTURE, type: 'gif' as const, name: 'x.gif' },
      frame: OWN.frame,
    };
    ok(scenario(), {
      op: 'setTopPlays',
      changes: [{ clip: 'c', row: 's:1', set: { cover: moving } }],
    });
    // The ends of each range are inside it.
    const kept = ok(scenario(), {
      op: 'setTopPlays',
      changes: [
        { clip: 'c', row: 's:1', set: { version: 'x'.repeat(80), combo: 99_999 } },
        { clip: 'c', row: 's:2', set: { date: Date.UTC(2007, 0, 1) } },
        { clip: 'c', row: 's:3', set: { date: Date.UTC(2099, 11, 31, 23, 59, 59, 999) } },
      ],
    }).timeline;
    expect(Object.keys(topOf(kept, 'c')!.edits)).toHaveLength(3);
    // What is stored is checked the same when a project is opened.
    (clipOf(kept, 'c') as SceneClip).topPlays = {
      edits: { 's:1': { date: Date.UTC(2100, 0, 1) } },
      added: [],
    };
    expect(editTimelineProblem(kept, { looks: 'stored', assets: [] })).toContain(
      'topPlays.edits.s:1.date',
    );
  });
});

describe('the cover typed for a best score', () => {
  const withCover = (): EditTimeline =>
    ok(scenario(), {
      op: 'setTopPlays',
      changes: [{ clip: 'c', row: 's:1', set: { cover: OWN, title: 'Keep me' } }],
    }).timeline;

  it('is a file the project uses: it is kept while the card has it', () => {
    const clips = withCover().video.flatMap((track) => track.clips) as SceneClip[];
    expect([...jobAssetHashes({ clips }, BUILTIN_STYLES)]).toEqual([PICTURE]);
    expect(assetUses(withCover(), PICTURE, BUILTIN_STYLES).pictures).toEqual([
      { id: 'c', scene: 'results', type: null, fields: [], rows: 1, badges: 0 },
    ]);
    // Without the cover no clip names the file.
    const plain = scenario().video.flatMap((track) => track.clips) as SceneClip[];
    expect([...jobAssetHashes({ clips: plain }, BUILTIN_STYLES)]).toEqual([]);
  });

  it('goes when its file is taken out of the project; the rest typed for the score stays', () => {
    const removal = removeAssetUses(withCover(), PICTURE, BUILTIN_STYLES);
    if (!removal.ok) throw new Error(removal.reason);
    expect(topOf(removal.timeline, 'c')).toEqual({
      edits: { 's:1': { title: 'Keep me' } },
      added: [],
    });
    expect(editTimelineProblem(removal.timeline, { looks: 'stored', assets: [] })).toBeNull();
  });
});

describe('the catalogue of properties', () => {
  const ofLists = () =>
    clipProperties(BUILTIN_STYLES).filter(
      (property) => property.id.startsWith('rows:') || property.id.startsWith('topPlays:'),
    );

  it('lists every value of a row and of a best score, and the values typed for an added one', () => {
    const ids = ofLists().map((property) => property.id);
    expect(ids).toEqual([
      'rows:shown',
      ...BOARD_ROW_FIELDS.map((field) => `rows:${field}`),
      'rows:add',
      'rows:addedValues',
      'topPlays:shown',
      ...TOP_PLAY_FIELDS.map((field) => `topPlays:${field}`),
      'topPlays:add',
      'topPlays:addedValues',
    ]);
  });

  it('applies every sample to the clip it is tried on and to no other', () => {
    const tl = scenario();
    const tracks = { a: tl.video[0]!, c: tl.video[1]! };
    const applied: string[] = [];
    // In the order of the catalogue, each on what the ones before it left: a row is added before
    // a value is typed for it.
    let now = tl;
    for (const property of ofLists()) {
      const id = property.id.startsWith('rows:') ? 'a' : 'c';
      const other = id === 'a' ? 'b' : 'd';
      if (!property.applies(clipOf(now, id)!, BUILTIN_STYLES, 'horizontal')) continue;
      for (const value of property.samples(clipOf(now, id)!, BUILTIN_STYLES)) {
        const before = JSON.stringify(clipOf(now, id));
        const edit = property.edit({ clip: clipOf(now, id)!, track: tracks[id] }, value);
        now = ok(now, edit).timeline;
        expect(JSON.stringify(clipOf(now, other)), property.id).toBe(
          JSON.stringify(clipOf(tl, other)),
        );
        expect(JSON.stringify(clipOf(now, id)), property.id).not.toBe(before);
        applied.push(property.id);
      }
    }
    expect(new Set(applied)).toEqual(new Set(ofLists().map((property) => property.id)));
    // The values typed for the added row are with the other typed values; the row is as it was added.
    const rows = rowsOf(now, 'a')!;
    expect(Object.keys(rows.edits).some((row) => row.startsWith('a:'))).toBe(true);
    expect(rows.added).toHaveLength(1);
    // A clip with no row of its own has no value to type for one.
    const typedOwn = ofLists().filter((property) => property.id.endsWith(':addedValues'));
    expect(
      typedOwn.map((property) => property.applies(clipOf(tl, 'a')!, BUILTIN_STYLES, 'horizontal')),
    ).toEqual([false, false]);
  });
});
