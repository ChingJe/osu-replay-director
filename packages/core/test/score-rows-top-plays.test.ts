/**
 * The best scores of a results card as one kind of row: a score of the website and a score the
 * user added have the same nine values, each starts with its own and a typed value lies over them
 * until it is put back. A typed value is what the card's style reads; this play goes among the
 * scores by its pp, after the website's scores of the same pp and before the scores the user
 * added.
 */
import { describe, expect, it } from 'vitest';
import type { EditTimeline, SceneClip } from '../src/edit/edit-timeline.ts';
import { sceneDataForCard } from '../src/scenes/player-values.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { agoText, topPlaysNow } from '../src/scenes/scene-charts.ts';
import { topPlayCoverUrls } from '../src/scenes/scene-pictures.ts';
import {
  addedTopPlayOfPlay,
  shownTopPlays,
  topPlayEntries,
} from '../src/scenes/top-plays-shown.ts';
import type { TopPlayEntry } from '../src/scenes/top-plays-shown.ts';
import { TOP_PLAY_VALUE_FIELDS } from '../src/scenes/top-plays.ts';
import type { AddedTopPlay, TopPlayEdit, TopPlays } from '../src/scenes/top-plays.ts';
import { TOP_PLAY_FIELDS } from '../src/style-packs/row-reads.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import { sampleScore, sampleSceneData } from '../../../test-support/scene-data.ts';
import { scene, timeline, videoTrack } from './edit-fixtures.ts';
import { clipOf, ok } from './edit-ops-fixtures.ts';

const PICTURE = { sha256: 'b'.repeat(64), type: 'png' as const, name: 'cover.png' };
const OWN = { asset: PICTURE, frame: { x: 0.5, y: 0, scale: 2 } };
const DAY = 86_400_000;

/** A play of `pp` among the player's best scores of `others` pp, inserted by its pp. */
function dataWith(others: number[], pp: number): SceneData {
  const data = sampleSceneData({ online: true, failed: false });
  const found = others.findIndex((other) => other < pp);
  const index = found < 0 ? others.length : found;
  const sum = (list: number[]): number => list.reduce((total, v, at) => total + v * 0.95 ** at, 0);
  const after = [...others.slice(0, index), pp, ...others.slice(index)];
  data.play.pp = pp;
  data.player.online = { ...data.player.online!, pp: 5000 };
  data.online = {
    ...data.online!,
    topPlays: others.map((other) => ({
      ...sampleScore(other),
      beatmap: {
        title: `Beatmap ${other}`,
        version: 'Insane',
        coverUrl: `https://assets.ppy.sh/beatmaps/${other}/covers/card.jpg`,
      },
    })),
    topPlayIndex: index,
    totalPpBefore: 5000,
    totalPpAfter: 5000 + sum(after) - sum(others),
    countsAs: { pp, supersededPp: null },
  };
  return data;
}

const DATA = dataWith([400, 300, 200], 350);
const FIRST = `s:${DATA.online!.topPlays[0]!.scoreId}` as const;
const own = (topPlays: TopPlays, data = DATA): SceneData => sceneDataForCard(data, { topPlays });
const entryOf = (data: SceneData, id: string): TopPlayEntry =>
  topPlayEntries(data).find((entry) => entry.id === id)!;

/** The items of `online.topPlays` a style reads of `data`. */
const items = (data: SceneData): Item[] => sceneValues(data).get('online.topPlays') as Item[];
/** The item of the score whose title is `title`. */
const itemOf = (data: SceneData, title: string): Item =>
  items(data).find((item) => item.title === title)!;

/** One results card, to make the edits the inspector makes. */
function scenario(topPlays?: TopPlays): EditTimeline {
  return timeline({
    video: [
      videoTrack('cards', [
        scene('a', 0, 4000, { scene: 'results', ...(topPlays === undefined ? {} : { topPlays }) }),
      ]),
    ],
  });
}

const topOf = (tl: EditTimeline): TopPlays | undefined => (clipOf(tl, 'a') as SceneClip).topPlays;

/** A day inside the range a date may be typed in. */
const TYPED_DATE = Date.UTC(2020, 4, 17, 12);

/** What each value of a score is typed as, and what the style then reads of it. */
const TYPED: {
  [F in (typeof TOP_PLAY_FIELDS)[number]]: [TopPlayEdit[F], (item: Item) => unknown, unknown];
} = {
  title: ['Typed', (item) => item.title, 'Typed'],
  version: ['Typed diff', (item) => item.version, 'Typed diff'],
  cover: [
    OWN,
    (item) => item.cover,
    { kind: 'image', source: 'library', id: PICTURE.sha256, frame: OWN.frame },
  ],
  grade: ['D', (item) => item.grade, 'D'],
  mods: ['HR', (item) => `${String(item.modStart)}-${String(item.modEnd)}`, '0-1'],
  accuracy: [0.5, (item) => item['accuracy.text'], '50.00%'],
  combo: [77, (item) => item['combo.max'], 77],
  pp: [450, (item) => item.pp, 450],
  date: [TYPED_DATE, (item) => item.ago, agoText(TYPED_DATE, topPlaysNow(DATA))],
};

describe('the values of a best score', () => {
  it('are the nine a card gives a style, for every kind of score', () => {
    expect([...TOP_PLAY_VALUE_FIELDS]).toEqual([...TOP_PLAY_FIELDS]);
  });

  it.each(['version', 'cover', 'grade', 'combo', 'date'] as const)(
    'give the style the %s typed for a score of the website',
    (field) => {
      const [value, read, expected] = TYPED[field];
      const data = own({ edits: { [FIRST]: { [field]: value } }, added: [] });
      // The score keeps its place (its pp is the website's): the first item is the one.
      expect(read(items(data)[0]!)).toEqual(expected);
      expect(read(items(DATA)[0]!)).not.toEqual(expected);
    },
  );

  it('count how long ago a typed date was from when the website’s data was had', () => {
    const now = topPlaysNow(DATA);
    const ago = (date: number): unknown =>
      items(own({ edits: { [FIRST]: { date } }, added: [] }))[0]!.ago;
    expect(ago(now - 3 * DAY)).toBe('3d ago');
    expect(ago(now - 400 * DAY)).toBe('1y ago');
    // The time the ages are counted from is the website's, whatever is typed.
    expect(topPlaysNow(own({ edits: { [FIRST]: { date: now + 900 * DAY } }, added: [] }))).toBe(
      now,
    );
  });

  it('leave whether this play is a new best score as the website’s dates say', () => {
    const typed = own({ edits: { [FIRST]: { date: Date.UTC(2099, 0, 1) } }, added: [] });
    // Whether this play is a new best score is told from the website's scores where the data is
    // had, before a card lays its own values over them, and nothing here works it out again:
    // the flag is the data's by construction, which this line only pins down.
    expect(typed.online!.topPlayIsNew).toBe(DATA.online!.topPlayIsNew);
    // What a typed date could move is the list: the date is the row's alone, so the scores are
    // in the same order and this play is in its place.
    const ids = (data: SceneData): string[] => shownTopPlays(data).rows.map((row) => row.id);
    expect(ids(typed)).toEqual(ids(DATA));
    expect(shownTopPlays(typed).index).toBe(shownTopPlays(DATA).index);
  });

  it.each(TOP_PLAY_FIELDS)('go back to the website’s when the typed %s is reset', (field) => {
    const [value, read, expected] = TYPED[field];
    // The score is the best one whatever is typed here (a typed pp is higher still).
    const shown = (tl: EditTimeline): unknown =>
      read(items(sceneDataForCard(DATA, { topPlays: topOf(tl) }))[0]!);
    const before = shown(scenario());
    let tl = ok(scenario(), {
      op: 'setTopPlays',
      changes: [{ clip: 'a', row: FIRST, set: { [field]: value } }],
    }).timeline;
    expect(shown(tl)).toEqual(expected);
    expect(shown(tl)).not.toEqual(before);
    tl = ok(tl, {
      op: 'setTopPlays',
      changes: [{ clip: 'a', row: FIRST, reset: [field] }],
    }).timeline;
    expect(topOf(tl)).toBeUndefined();
    expect(shown(tl)).toEqual(before);
  });

  it('follow the website’s scores when they are had again, except what was typed', () => {
    const topPlays: TopPlays = {
      edits: { [FIRST]: { accuracy: 0.5, version: 'Typed' } },
      added: [],
    };
    const again = structuredClone(DATA);
    again.online!.topPlays[0] = {
      ...again.online!.topPlays[0]!,
      maxCombo: 77,
      accuracy: 0.42,
      beatmap: { title: 'Renamed', version: 'New diff', coverUrl: null },
    };
    const entry = entryOf(own(topPlays, again), FIRST);
    expect(entry.row).toMatchObject({ title: 'Renamed', maxCombo: 77 });
    expect(entry.row).toMatchObject({ accuracy: 0.5, version: 'Typed' });
    expect(entry.source).toMatchObject({ accuracy: 0.42, version: 'New diff' });
  });

  it('ask for no cover of the website where a picture was typed', () => {
    const data = own({ edits: { [FIRST]: { cover: OWN } }, added: [] });
    const urls = topPlayCoverUrls(shownTopPlays(data));
    expect(urls).not.toContain(DATA.online!.topPlays[0]!.beatmap!.coverUrl);
    expect(topPlayCoverUrls(shownTopPlays(DATA))).toContain(
      DATA.online!.topPlays[0]!.beatmap!.coverUrl,
    );
    // A cover switched off draws none.
    const off = own({
      edits: { [FIRST]: { cover: { asset: null, frame: { x: 0, y: 0, scale: 1 } } } },
      added: [],
    });
    expect(items(off)[0]!.cover).toBeNull();
  });
});

describe('a score the user added', () => {
  const added: AddedTopPlay = {
    id: 'mine',
    title: 'Made up',
    mods: 'HD',
    accuracy: 0.97,
    pp: 320,
    grade: 'B',
    combo: 512,
  };

  it('starts with the values it was added with and goes back to them', () => {
    let tl = ok(scenario(), { op: 'addTopPlays', clips: ['a'], play: added }).timeline;
    const at = (): TopPlayEntry =>
      entryOf(sceneDataForCard(DATA, { topPlays: topOf(tl) }), 'a:mine');
    const start = at();
    expect(start.source).toEqual(start.row);
    expect(start.row).toMatchObject({ title: 'Made up', grade: 'B', maxCombo: 512, pp: 320 });
    expect(start.edited).toBe(false);
    tl = ok(tl, {
      op: 'setTopPlays',
      changes: [{ clip: 'a', row: 'a:mine', set: { pp: 999, title: 'Renamed', date: TYPED_DATE } }],
    }).timeline;
    expect(at().row).toMatchObject({ title: 'Renamed', pp: 999, endedAt: TYPED_DATE });
    expect(at().source).toMatchObject({ title: 'Made up', pp: 320, endedAt: null });
    expect(at().edited).toBe(true);
    // The values it was added with are as they were; what was typed is with the other rows'.
    expect(topOf(tl)).toEqual({
      edits: { 'a:mine': { pp: 999, title: 'Renamed', date: TYPED_DATE } },
      added: [added],
    });
    tl = ok(tl, {
      op: 'setTopPlays',
      changes: [{ clip: 'a', row: 'a:mine', reset: ['pp', 'title', 'date'] }],
    }).timeline;
    expect(at().row).toEqual(start.row);
  });

  it('says when it was set only once a date is typed for it', () => {
    const plain = own({ edits: {}, added: [added] });
    expect(itemOf(plain, 'Made up').ago).toBe('');
    const dated = own({
      edits: { 'a:mine': { date: topPlaysNow(DATA) - 40 * DAY } },
      added: [added],
    });
    expect(itemOf(dated, 'Made up').ago).toBe('1mo ago');
  });

  it('stored without a grade has that of the accuracy it shows, and no combo', () => {
    const old: AddedTopPlay = { id: 'old', title: 'Old', mods: '', accuracy: 0.96, pp: 10 };
    const plain = entryOf(own({ edits: {}, added: [old] }), 'a:old');
    expect(plain.row).toMatchObject({ grade: 'S', maxCombo: 0 });
    expect(plain.gradeFollowsAccuracy).toBe(true);
    const lower = own({ edits: { 'a:old': { accuracy: 0.85 } }, added: [old] });
    expect(entryOf(lower, 'a:old').row.grade).toBe('B');
    expect(entryOf(own({ edits: {}, added: [added] }), 'a:mine').gradeFollowsAccuracy).toBe(false);
  });
});

describe('scores of the same pp', () => {
  it('are in the order: the website’s, this play, the scores added', () => {
    const data = dataWith([400, 350, 200], 350);
    const tied = own(
      {
        edits: {},
        added: [
          { id: 'x', title: 'Added 1', mods: '', accuracy: 0.9, pp: 350 },
          { id: 'y', title: 'Added 2', mods: '', accuracy: 0.9, pp: 350 },
        ],
      },
      data,
    );
    const shown = shownTopPlays(tied);
    expect(shown.rows.map((row) => row.title)).toEqual([
      'Beatmap 400',
      'Beatmap 350',
      'Added 1',
      'Added 2',
      'Beatmap 200',
    ]);
    // This play is after the website's score of its pp and before the two that were added.
    expect(shown.index).toBe(2);
    expect(items(tied).map((item) => [item.rank, item.live])).toContainEqual([3, true]);
  });
});

describe('adding a score with the plus button', () => {
  it('starts the score at the values of this play, without a cover, difficulty or date', () => {
    const made = addedTopPlayOfPlay('new', DATA);
    expect(made).toEqual({
      id: 'new',
      title: 'New score',
      // The sample play: HD and DT, 98.714 %, a silver S, 1201x.
      mods: 'HDDT',
      accuracy: 0.98714,
      pp: 350,
      grade: 'SH',
      combo: 1201,
    });
    const entry = entryOf(own({ edits: {}, added: [made] }), 'a:new');
    expect(entry.row).toMatchObject({ version: null, coverUrl: null, endedAt: null });
  });

  it('leaves this play where it stands among the best scores', () => {
    const made = addedTopPlayOfPlay('new', DATA);
    const tl = ok(scenario(), { op: 'addTopPlays', clips: ['a'], play: made }).timeline;
    const after = shownTopPlays(sceneDataForCard(DATA, { topPlays: topOf(tl) }));
    expect(shownTopPlays(DATA).index).toBe(1);
    expect(after.index).toBe(1);
    // The score added is the one right below it.
    expect(after.rows[1]!.id).toBe('a:new');
  });

  it('gives a play with no pp a score of none', () => {
    const failed = sampleSceneData({ online: true, failed: true });
    expect(addedTopPlayOfPlay('new', failed)).toMatchObject({ pp: 0, grade: 'F' });
  });
});
