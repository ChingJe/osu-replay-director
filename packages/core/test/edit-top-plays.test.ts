/**
 * The best scores of a results card (`setTopPlays`, `addTopPlays`, `removeTopPlays`,
 * `resetTopPlays`): each card's own, kept through a split, not kept by a layout preset, stored in a
 * shape the check accepts, and leaving a card that has none drawn as it always was.
 */
import { describe, expect, it } from 'vitest';
import { cardLookKey } from '../src/edit/card-look.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import { lookKey, styleKey } from '../src/edit/clip-look.ts';
import type { EditTimeline, SceneClip } from '../src/edit/edit-timeline.ts';
import { clipProperties } from '../src/edit/clip-properties.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { TOP_PLAYS_LIMITS } from '../src/scenes/top-plays.ts';
import type { AddedTopPlay, TopPlays } from '../src/scenes/top-plays.ts';
import { clipOf, ok, refused } from './edit-ops-fixtures.ts';
import { element, scene, timeline, videoTrack } from './edit-fixtures.ts';

const ADDED: AddedTopPlay = {
  id: 'mine',
  title: 'Made up [Insane]',
  mods: 'HDDT',
  accuracy: 0.97,
  pp: 321.5,
};

/** Two results cards (A and B), a player card and a text. */
function scenario(): EditTimeline {
  return timeline({
    video: [
      videoTrack('cards', [
        scene('a', 0, 4000, { scene: 'results' }),
        scene('b', 4000, 4000, { scene: 'results' }),
        scene('p', 9000, 3000, { scene: 'playerCard' }),
      ]),
      videoTrack('text', [element('t', 'text', 0, 8000)]),
    ],
  });
}

const topOf = (tl: EditTimeline, id: string): TopPlays | undefined =>
  (clipOf(tl, id) as SceneClip).topPlays;

describe('setTopPlays', () => {
  it('types a value for a score of the card named and for no other', () => {
    const result = ok(scenario(), {
      op: 'setTopPlays',
      changes: [{ clip: 'a', row: 's:11', set: { title: 'Typed', pp: 10 } }],
    });
    expect(topOf(result.timeline, 'a')).toEqual({
      edits: { 's:11': { title: 'Typed', pp: 10 } },
      added: [],
    });
    expect(topOf(result.timeline, 'b')).toBeUndefined();
  });

  it('puts a field back and leaves nothing of its own once nothing is typed', () => {
    let tl = ok(scenario(), {
      op: 'setTopPlays',
      changes: [{ clip: 'a', row: 's:11', set: { title: 'X', shown: false } }],
    }).timeline;
    tl = ok(tl, {
      op: 'setTopPlays',
      changes: [{ clip: 'a', row: 's:11', reset: ['title'] }],
    }).timeline;
    expect(topOf(tl, 'a')!.edits).toEqual({ 's:11': { shown: false } });
    tl = ok(tl, {
      op: 'setTopPlays',
      changes: [{ clip: 'a', row: 's:11', reset: ['shown'] }],
    }).timeline;
    expect(topOf(tl, 'a')).toBeUndefined();
  });

  it('refuses a clip that is not a results card, a score with no valid id and a bad value', () => {
    const set = (clip: string, row: string, value: object): string =>
      refused(scenario(), {
        op: 'setTopPlays',
        changes: [{ clip, row: row as 's:1', set: value }],
      });
    expect(set('p', 's:1', { shown: false })).toContain('is not a results card');
    expect(set('t', 's:1', { shown: false })).toContain('is not a results card');
    // A row of a local replay is not a best score of the website.
    expect(set('a', `r:${'a'.repeat(8)}`, { shown: false })).toContain('There is no score');
    expect(set('a', 'x:1', { shown: false })).toContain('There is no score');
    expect(set('a', 's:1', { pp: -1 })).toContain('Not a valid value');
    expect(set('a', 's:1', { accuracy: 1.5 })).toContain('Not a valid value');
    expect(set('a', 's:1', { mods: 'hd' })).toContain('Not a valid value');
    expect(set('a', 's:1', { mods: 'HDD' })).toContain('Not a valid value');
    expect(set('a', 's:1', { title: '' })).toContain('Not a valid value');
    expect(set('a', 's:1', { title: 'x'.repeat(TOP_PLAYS_LIMITS.title + 1) })).toContain(
      'Not a valid value',
    );
    expect(set('a', 's:1', { bogus: 1 })).toContain('Not a valid value');
  });

  it('accepts the edges of every value, 15 wide letters and Chinese up to the limit', () => {
    const edge = { title: 'W'.repeat(15), mods: '', accuracy: 1, pp: 100_000 };
    const result = ok(scenario(), {
      op: 'setTopPlays',
      changes: [{ clip: 'a', row: 's:1', set: edge }],
    });
    expect(topOf(result.timeline, 'a')!.edits['s:1']).toEqual(edge);
    const cjk = '曲'.repeat(TOP_PLAYS_LIMITS.title);
    expect(
      ok(scenario(), {
        op: 'setTopPlays',
        changes: [{ clip: 'a', row: 's:1', set: { title: cjk, accuracy: 0, pp: 0 } }],
      }),
    ).toBeDefined();
  });

  it('keeps at most 200 changed scores on a card', () => {
    let tl = scenario();
    for (let batch = 0; batch < 4; batch++) {
      tl = ok(tl, {
        op: 'setTopPlays',
        changes: Array.from({ length: 50 }, (_, i) => ({
          clip: 'a',
          row: `s:${batch * 50 + i + 1}` as `s:${number}`,
          set: { shown: false },
        })),
      }).timeline;
    }
    expect(Object.keys(topOf(tl, 'a')!.edits)).toHaveLength(200);
    expect(
      refused(tl, {
        op: 'setTopPlays',
        changes: [{ clip: 'a', row: 's:999', set: { shown: false } }],
      }),
    ).toContain('At most 200');
  });
});

describe('addTopPlays and removeTopPlays', () => {
  it('give each card its own copy of the score and take it off again', () => {
    const added = ok(scenario(), { op: 'addTopPlays', clips: ['a', 'b'], play: ADDED }).timeline;
    expect(topOf(added, 'a')!.added).toEqual([ADDED]);
    expect(topOf(added, 'a')!.added[0]).not.toBe(topOf(added, 'b')!.added[0]);
    // What is typed for an added score is kept with the typed values of the other scores; the
    // score is as it was added.
    const typed = ok(added, {
      op: 'setTopPlays',
      changes: [{ clip: 'a', row: 'a:mine', set: { pp: 400, shown: false } }],
    }).timeline;
    expect(topOf(typed, 'a')).toEqual({
      edits: { 'a:mine': { pp: 400, shown: false } },
      added: [ADDED],
    });
    const gone = ok(typed, { op: 'removeTopPlays', clips: ['a'], rows: ['a:mine'] }).timeline;
    expect(topOf(gone, 'a')).toBeUndefined();
    expect(topOf(gone, 'b')!.added).toEqual([ADDED]);
  });

  it('refuse a second score with the same id, too many scores and a bad score', () => {
    const added = ok(scenario(), { op: 'addTopPlays', clips: ['a'], play: ADDED }).timeline;
    expect(refused(added, { op: 'addTopPlays', clips: ['a'], play: ADDED })).toContain(
      'has this score',
    );
    expect(
      refused(scenario(), { op: 'addTopPlays', clips: ['a'], play: { ...ADDED, pp: -5 } }),
    ).toContain('Not a valid score');
    expect(refused(scenario(), { op: 'addTopPlays', clips: ['p'], play: ADDED })).toContain(
      'is not a results card',
    );
    let tl = scenario();
    for (let i = 0; i < TOP_PLAYS_LIMITS.added; i++) {
      tl = ok(tl, { op: 'addTopPlays', clips: ['a'], play: { ...ADDED, id: `n${i}` } }).timeline;
    }
    expect(refused(tl, { op: 'addTopPlays', clips: ['a'], play: ADDED })).toContain('At most 100');
  });

  it('say so when a score to take off is not an added one', () => {
    expect(refused(scenario(), { op: 'removeTopPlays', clips: ['a'], rows: ['s:1'] })).toContain(
      'has none of these scores of its own',
    );
  });
});

describe('resetTopPlays', () => {
  it('puts the cards named back to the website’s best scores', () => {
    let tl = ok(scenario(), { op: 'addTopPlays', clips: ['a', 'b'], play: ADDED }).timeline;
    tl = ok(tl, { op: 'resetTopPlays', clips: ['a'] }).timeline;
    expect(topOf(tl, 'a')).toBeUndefined();
    expect(topOf(tl, 'b')).toBeDefined();
    expect(refused(tl, { op: 'resetTopPlays', clips: ['a'] })).toContain('has no score of its own');
  });
});

describe('the stored best scores', () => {
  it('are checked: only a results card has them, and each value must be of its kind', () => {
    const tl = ok(scenario(), { op: 'addTopPlays', clips: ['a'], play: ADDED }).timeline;
    expect(editTimelineProblem(tl, { looks: 'stored', assets: [] })).toBeNull();
    (clipOf(tl, 'p') as SceneClip).topPlays = { edits: { 's:1': { shown: false } }, added: [] };
    expect(editTimelineProblem(tl, { looks: 'stored', assets: [] })).toContain(
      'only a results card',
    );
    delete (clipOf(tl, 'p') as SceneClip).topPlays;
    const store = (value: unknown): string | null => {
      (clipOf(tl, 'a') as SceneClip).topPlays = value as TopPlays;
      return editTimelineProblem(tl, { looks: 'stored', assets: [] });
    };
    expect(store({ edits: {}, added: [] })).toContain('no score');
    expect(store({ edits: { 'bad id': { shown: false } }, added: [] })).toContain('score ids');
    expect(store({ edits: {}, added: [ADDED, ADDED] })).toContain('different');
    expect(store({ edits: { 's:1': { pp: 'x' } }, added: [] })).toContain('topPlays.edits.s:1.pp');
    expect(store({ edits: { 's:1': { country: 'NZ' } }, added: [] })).toContain('topPlays.edits');
    expect(store({ edits: {}, added: [{ ...ADDED, pp: null }] })).toContain('topPlays.added[0].pp');
    expect(store({ edits: { 's:1': { mods: 'HDDT' } }, added: [] })).toBeNull();
  });
});

describe('a split', () => {
  it('copies the best scores to both halves, which then change on their own', () => {
    const typed = ok(scenario(), {
      op: 'setTopPlays',
      changes: [{ clip: 'a', row: 's:1', set: { title: 'Typed' } }],
    }).timeline;
    const split = ok(typed, { op: 'split', clips: ['a'], at: 2000, alone: false });
    const halves = split.timeline.video[0]!.clips.filter(
      (clip) => clip.kind === 'scene' && clip.scene === 'results' && clip.start < 4000,
    ) as SceneClip[];
    expect(halves).toHaveLength(2);
    expect(halves[0]!.topPlays).toEqual(halves[1]!.topPlays);
    expect(halves[0]!.topPlays).not.toBe(halves[1]!.topPlays);
    const changed = ok(split.timeline, {
      op: 'setTopPlays',
      changes: [{ clip: halves[0]!.id, row: 's:1', set: { pp: 1 } }],
    });
    expect(topOf(changed.timeline, halves[1]!.id)!.edits).toEqual({ 's:1': { title: 'Typed' } });
  });
});

describe('the look of a card', () => {
  it('differs with the best scores and is the one it always was without them', () => {
    const plain = scene('a', 0, 1000, { scene: 'results' });
    const typed = { ...plain, topPlays: { edits: { 's:1': { title: 'X' } }, added: [] } };
    expect(cardLookKey(typed)).not.toBe(cardLookKey(plain));
    expect(cardLookKey({ ...plain, topPlays: { edits: {}, added: [ADDED] } })).not.toBe(
      cardLookKey(typed),
    );
    // The order the edits were written in does not matter.
    const one = {
      ...plain,
      topPlays: { edits: { 's:1': { title: 'X', pp: 1 }, 's:2': { mods: 'HD' } }, added: [] },
    };
    const two = {
      ...plain,
      topPlays: { edits: { 's:2': { mods: 'HD' }, 's:1': { pp: 1, title: 'X' } }, added: [] },
    };
    expect(cardLookKey(one)).toBe(cardLookKey(two));
    // With none the key is the style's own, as it was before best scores could be changed.
    expect(cardLookKey(plain)).toBe(
      styleKey({
        type: 'results',
        styleId: plain.styleId,
        options: plain.options,
        theme: plain.theme,
      }),
    );
    expect(
      lookKey({
        type: 'results',
        styleId: plain.styleId,
        options: plain.options,
        theme: plain.theme,
        topPlays: typed.topPlays,
      }),
    ).toBe(cardLookKey(typed));
  });
});

describe('the catalogue of properties', () => {
  it('lists the ticks, the nine values and the added scores for a results card only', () => {
    const props = clipProperties(BUILTIN_STYLES).filter((p) => p.id.startsWith('topPlays:'));
    expect(props.map((p) => p.id).sort()).toEqual([
      'topPlays:accuracy',
      'topPlays:add',
      'topPlays:addedValues',
      'topPlays:combo',
      'topPlays:cover',
      'topPlays:date',
      'topPlays:grade',
      'topPlays:mods',
      'topPlays:pp',
      'topPlays:shown',
      'topPlays:title',
      'topPlays:version',
    ]);
    const tl = scenario();
    const results = clipOf(tl, 'a')!;
    const player = clipOf(tl, 'p')!;
    for (const prop of props) {
      expect(prop.owners).toEqual(['scene:results']);
      // A card that added no score has none to type a value for.
      expect(prop.applies(results, BUILTIN_STYLES, 'horizontal'), prop.id).toBe(
        prop.id !== 'topPlays:addedValues',
      );
      expect(prop.applies(player, BUILTIN_STYLES, 'horizontal'), prop.id).toBe(false);
      for (const value of prop.samples(results, BUILTIN_STYLES)) {
        // Every sample is accepted by the edit, as the inspector makes it.
        const edit = prop.edit({ clip: results, track: tl.video[0]! }, value);
        expect(ok(tl, edit).timeline, `${prop.id}`).toBeDefined();
      }
    }
  });
});
