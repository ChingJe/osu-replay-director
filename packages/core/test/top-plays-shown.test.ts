/**
 * The best scores a results card lists and the pp this play adds, as the card shows them
 * (`shownTopPlays`): what the data worked out is kept as it is for a card that changed nothing,
 * and otherwise the list is the card's, this play goes among its scores by its pp and the pp gain
 * is the difference of the two weighted sums. The expected figures are worked out by hand from the
 * website's weighting (the n-th best score counts 0.95^n), not from the code under test.
 */
import { describe, expect, it } from 'vitest';
import type { OsuScore } from '../src/api-osu.ts';
import { sceneDataForCard } from '../src/scenes/player-values.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { sceneText } from '../src/scenes/scene-data.ts';
import { topPlayCoverUrls } from '../src/scenes/scene-pictures.ts';
import { shownTopPlays, weightedTopPp } from '../src/scenes/top-plays-shown.ts';
import type { TopPlays } from '../src/scenes/top-plays.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import { sampleScore, sampleSceneData } from '../../../test-support/scene-data.ts';

/** The player's best scores with these pp (each its own beatmap), best first. */
function scoresOf(...pps: number[]): OsuScore[] {
  return pps.map((pp) => sampleScore(pp, { title: `Beatmap ${pp}` }));
}

/**
 * A play of `pp` among best scores of `others`, as the application's data works it out: the play
 * is a new score of a beatmap the player had none of, so it is inserted by pp and adds the
 * difference of the weighted sums. `before` is the profile's total pp.
 */
function dataWith(others: number[], pp: number, before = 5000): SceneData {
  const data = sampleSceneData({ online: true, failed: false });
  const found = others.findIndex((other) => other < pp);
  const index = found < 0 ? others.length : found;
  const sum = (list: number[]): number => list.reduce((total, v, at) => total + v * 0.95 ** at, 0);
  const after = [...others.slice(0, index), pp, ...others.slice(index)];
  data.play.pp = pp;
  // The profile's pp is the total before this play, as the application reads it.
  data.player.online = { ...data.player.online!, pp: before };
  data.online = {
    ...data.online!,
    topPlays: scoresOf(...others),
    topPlayIndex: index,
    totalPpBefore: before,
    totalPpAfter: before + sum(after) - sum(others),
    countsAs: { pp, supersededPp: null },
  };
  return data;
}

const ids = (data: SceneData): number[] => data.online!.topPlays.map((s) => s.scoreId);

describe('weightedTopPp', () => {
  it('counts the n-th best score 0.95^n, the best in full', () => {
    // 400 + 300 * 0.95 + 200 * 0.9025 = 400 + 285 + 180.5
    expect(weightedTopPp([400, 300, 200])).toBeCloseTo(865.5, 9);
  });

  it('counts a score with no pp as nothing and stops at the hundredth', () => {
    expect(weightedTopPp([100, null, 100])).toBeCloseTo(100 + 0 + 100 * 0.9025, 9);
    const hundred = Array.from({ length: 100 }, () => 10);
    // Score 101 and on count nothing.
    expect(weightedTopPp([...hundred, 5000])).toBe(weightedTopPp(hundred));
  });
});

describe('a card that changed nothing', () => {
  it('shows exactly what the data worked out', () => {
    const data = dataWith([400, 300, 200], 350);
    const shown = shownTopPlays(data);
    expect(shown.rows.map((row) => row.pp)).toEqual([400, 300, 200]);
    expect(shown.index).toBe(1);
    expect(shown.totalBefore).toBe(5000);
    expect(shown.totalAfter).toBe(data.online!.totalPpAfter);
    // 400 + 350 * 0.95 + 300 * 0.9025 + 200 * 0.857375 less 400 + 300 * 0.95 + 200 * 0.9025
    expect(shown.gain).toBeCloseTo(309.225, 9);
  });

  it('shows the data as it is whether or not it has an empty list of its own', () => {
    const data = dataWith([400, 300, 200], 350);
    const plain = shownTopPlays(data);
    expect(shownTopPlays(sceneDataForCard(data, { topPlays: { edits: {}, added: [] } }))).toEqual(
      plain,
    );
  });

  it('has nothing without the website', () => {
    const data = sampleSceneData({ online: false, failed: false });
    expect(shownTopPlays(data)).toEqual({
      rows: [],
      index: null,
      gain: null,
      totalBefore: null,
      totalAfter: null,
    });
  });
});

describe('a card with best scores of its own', () => {
  const data = dataWith([400, 300, 200], 350);
  const [a, b, c] = ids(data);
  const own = (topPlays: TopPlays): SceneData => sceneDataForCard(data, { topPlays });

  it('leaves a score off the list, the play and the pp gain with it', () => {
    const shown = shownTopPlays(own({ edits: { [`s:${a}`]: { shown: false } }, added: [] }));
    // 300, 200 and this play (350): it now goes first.
    expect(shown.rows.map((row) => row.pp)).toEqual([300, 200]);
    expect(shown.index).toBe(0);
    // (350 + 300 * 0.95 + 200 * 0.9025) - (300 + 200 * 0.95) = 815.5 - 490
    expect(shown.gain).toBeCloseTo(815.5 - 490, 9);
    expect(shown.totalAfter).toBeCloseTo(5000 + 815.5 - 490, 9);
  });

  it('moves a score whose pp was typed and places the play by the typed value', () => {
    const shown = shownTopPlays(own({ edits: { [`s:${c}`]: { pp: 380 } }, added: [] }));
    expect(shown.rows.map((row) => row.pp)).toEqual([400, 380, 300]);
    expect(shown.index).toBe(2);
    // after 400, 380, 350, 300 ; before 400, 380, 300
    const after = 400 + 380 * 0.95 + 350 * 0.9025 + 300 * 0.857375;
    const before = 400 + 380 * 0.95 + 300 * 0.9025;
    expect(shown.gain).toBeCloseTo(after - before, 9);
  });

  it('lists a score the user added by its pp and counts it in the gain', () => {
    const shown = shownTopPlays(
      own({
        edits: {},
        added: [{ id: 'x', title: 'My map', mods: 'HRHDDT', accuracy: 0.97, pp: 500 }],
      }),
    );
    expect(shown.rows.map((row) => [row.origin, row.pp, row.grade])).toEqual([
      ['added', 500, 'S'],
      ['website', 400, 'SH'],
      ['website', 300, 'SH'],
      ['website', 200, 'SH'],
    ]);
    expect(shown.rows[0]!.mods).toEqual(['HD', 'DT', 'HR']);
    expect(shown.index).toBe(2);
    const after = 500 + 400 * 0.95 + 350 * 0.9025 + 300 * 0.857375 + 200 * 0.81450625;
    const before = 500 + 400 * 0.95 + 300 * 0.9025 + 200 * 0.857375;
    expect(shown.gain).toBeCloseTo(after - before, 9);
  });

  it('takes the typed beatmap, mods and accuracy for the rows and keeps the rest', () => {
    const shown = shownTopPlays(
      own({
        edits: { [`s:${b}`]: { title: 'Typed', mods: '', accuracy: 0.5 } },
        added: [],
      }),
    );
    const row = shown.rows.find((r) => r.id === `s:${b}`)!;
    expect([row.title, row.mods, row.accuracy, row.pp, row.grade]).toEqual([
      'Typed',
      ['NM'],
      0.5,
      300,
      'SH',
    ]);
  });

  it('is the same list whichever order the edits were written in', () => {
    const one = own({
      edits: { [`s:${a}`]: { pp: 10 }, [`s:${c}`]: { shown: false } },
      added: [],
    });
    const two = own({
      edits: { [`s:${c}`]: { shown: false }, [`s:${a}`]: { pp: 10 } },
      added: [],
    });
    expect(shownTopPlays(one)).toEqual(shownTopPlays(two));
  });

  it('keeps the order the website gave for scores of the same pp', () => {
    const tied = own({ edits: { [`s:${c}`]: { pp: 300 } }, added: [] });
    expect(shownTopPlays(tied).rows.map((row) => row.id)).toEqual([`s:${a}`, `s:${b}`, `s:${c}`]);
  });

  it('cuts the list at the hundredth, which is as far as the weighting goes', () => {
    const many = Array.from({ length: 100 }, (_, i) => 400 - i);
    const full = dataWith(many, 1, 5000);
    const added: TopPlays['added'] = Array.from({ length: 5 }, (_, i) => ({
      id: `n${i}`,
      title: 'x',
      mods: '',
      accuracy: 0.9,
      pp: 450 + i,
    }));
    const shown = shownTopPlays(sceneDataForCard(full, { topPlays: { edits: {}, added } }));
    expect(shown.rows).toHaveLength(100);
    // This play (1 pp) is below the hundredth now: it takes no place and adds nothing known.
    expect(shown.index).toBeNull();
    expect(shown.gain).toBeNull();
  });

  it('does not place a play that does not count (a failure, a beatmap with no pp)', () => {
    const failed = dataWith([400, 300, 200], 350);
    failed.online = { ...failed.online!, topPlayIndex: null, totalPpAfter: null };
    delete failed.online.countsAs;
    const shown = shownTopPlays(
      sceneDataForCard(failed, {
        topPlays: { edits: { [`s:${a}`]: { shown: false } }, added: [] },
      }),
    );
    expect(shown.rows.map((row) => row.pp)).toEqual([300, 200]);
    expect(shown.index).toBeNull();
    expect(shown.gain).toBeNull();
    expect(shown.totalAfter).toBeNull();
  });
});

describe('the score of the same beatmap that this play replaces', () => {
  it('is taken out of the total before the play is put in', () => {
    // The player has 300 on this beatmap (not among the others: this play replaces it) and the
    // play is 350: the best scores go from 400, 300, 200 to 400, 350, 200.
    const data = dataWith([400, 200], 350);
    data.online = { ...data.online!, countsAs: { pp: 350, supersededPp: 300 } };
    const shown = shownTopPlays(
      sceneDataForCard(data, {
        topPlays: { edits: {}, added: [{ id: 'n', title: 't', mods: '', accuracy: 0.9, pp: 100 }] },
      }),
    );
    // others 400, 200, 100 + this play 350 at index 1.
    expect(shown.index).toBe(1);
    const after = 400 + 350 * 0.95 + 200 * 0.9025 + 100 * 0.857375;
    const before = 400 + 300 * 0.95 + 200 * 0.9025 + 100 * 0.857375;
    expect(shown.gain).toBeCloseTo(after - before, 9);
  });

  it('adds nothing for a play the website already lists', () => {
    const data = dataWith([400, 200], 350);
    data.online = { ...data.online!, countsAs: { pp: 350, supersededPp: 350 } };
    const shown = shownTopPlays(
      sceneDataForCard(data, {
        topPlays: { edits: { [`s:${ids(data)[0]}`]: { pp: 10 } }, added: [] },
      }),
    );
    expect(shown.gain).toBe(0);
  });
});

describe('a profile pp or a pp gain typed for the card', () => {
  const data = dataWith([400, 300, 200], 350);

  it('moves the total with the profile pp and keeps the gain', () => {
    const typed = sceneDataForCard(data, { player: { pp: 1000 } });
    const shown = shownTopPlays(typed);
    expect(shown.totalBefore).toBe(1000);
    expect(shown.gain).toBeCloseTo(309.225, 9);
    expect(shown.totalAfter).toBeCloseTo(1309.225, 9);
    expect(sceneText(typed, 'online.totalPp')).toBe('1,000 → 1,309pp');
  });

  it('is the gain shown when it is typed, whatever the list says', () => {
    const typed = sceneDataForCard(data, {
      player: { ppGain: 12.5 },
      topPlays: { edits: { [`s:${ids(data)[0]}`]: { shown: false } }, added: [] },
    });
    const shown = shownTopPlays(typed);
    expect(shown.gain).toBe(12.5);
    expect(shown.totalAfter).toBe(5012.5);
  });

  it('is what the style reads of the total (`online.totalPp`)', () => {
    const typed = sceneDataForCard(data, { player: { pp: 1000, ppGain: 2 } });
    expect(sceneValues(typed).get('online.totalPp')).toBe(1002);
  });
});

describe('the lists a style reads', () => {
  const data = dataWith([400, 300, 200], 350);
  const itemsOf = (d: SceneData): readonly Item[] =>
    sceneValues(d).get('online.topPlays') as readonly Item[];

  it("are the data's for a card that changed nothing", () => {
    expect(itemsOf(data).map((item) => [item.rank, item.live, item.pp])).toEqual([
      [1, false, 400],
      [3, false, 300],
      [4, false, 200],
      [2, true, 350],
    ]);
  });

  it("list the card's scores with this play among them and the place it takes", () => {
    const typed = sceneDataForCard(data, {
      topPlays: {
        edits: { [`s:${ids(data)[0]}`]: { shown: false } },
        added: [{ id: 'n', title: 'My map', mods: 'HR', accuracy: 0.95, pp: 250 }],
      },
    });
    const items = itemsOf(typed);
    // 300, 250 (added), 200: this play (350) goes first.
    expect(sceneValues(typed).get('online.topPlayIndex')).toBe(0);
    const added = items.find((item) => item.title === 'My map')!;
    // Its grade is the band of its accuracy, as a leaderboard row of the user's own has.
    expect(added.grade).toBe('S');
    expect(added.ago).toBe('');
    expect(added['accuracy.text']).toBe('95.00%');
    const live = items.find((item) => item.live)!;
    expect(live.rank).toBe(1);
    expect(items.map((item) => item.title).filter((title) => title === 'Beatmap 400')).toEqual([]);
  });
});

describe('a play that ties a listed score', () => {
  it('goes below the score it ties, and the gain is worked out with it there', () => {
    const data = dataWith([400, 300, 200], 300);
    const shown = shownTopPlays(
      sceneDataForCard(data, {
        topPlays: {
          edits: {},
          added: [{ id: 'n1', title: 'x', mods: '', accuracy: 0.9, pp: 100 }],
        },
      }),
    );
    expect(shown.rows.map((row) => row.pp)).toEqual([400, 300, 200, 100]);
    expect(shown.index).toBe(2);
    // after 400, 300, 300, 200, 100 ; before 400, 300, 200, 100
    const after = 400 + 300 * 0.95 + 300 * 0.9025 + 200 * 0.857375 + 100 * 0.81450625;
    const before = 400 + 300 * 0.95 + 200 * 0.9025 + 100 * 0.857375;
    expect(shown.gain).toBeCloseTo(after - before, 9);
    expect(shown.gain).toBeCloseTo(257.438125, 6);
  });
});

describe('a full list of a hundred scores', () => {
  it('takes the play in the middle and pushes the hundredth out of the weighting', () => {
    const many = Array.from({ length: 100 }, (_, i) => 400 - i);
    const data = dataWith(many, 350.5);
    // A score added below all of them is the 101st row and is not listed: the list is cut.
    const shown = shownTopPlays(
      sceneDataForCard(data, {
        topPlays: {
          edits: {},
          added: [{ id: 'n1', title: 'x', mods: '', accuracy: 0.9, pp: 100 }],
        },
      }),
    );
    expect(shown.rows).toHaveLength(100);
    expect(shown.index).toBe(50);
    // Worked out apart (400 down by one, the 51st place for 350.5, the last score dropped):
    // 7588.1086... with the play, 7586.7266... without it.
    expect(shown.gain).toBeCloseTo(1.3820164, 6);
  });
});

describe('a pp gain typed for a card with no website data', () => {
  it('shows nothing: there is no total to add it to', () => {
    const data = sampleSceneData({ online: false, failed: false });
    const shown = shownTopPlays(sceneDataForCard(data, { player: { ppGain: 7 } }));
    expect(shown).toEqual({
      rows: [],
      index: null,
      gain: null,
      totalBefore: null,
      totalAfter: null,
    });
  });
});

describe('the covers a card draws', () => {
  /** Sixty best scores, 400 down to 341 pp, each with a cover; this play (360.5 pp) is the 41st. */
  const covered = (): SceneData => {
    const data = dataWith(
      Array.from({ length: 60 }, (_, i) => 400 - i),
      360.5,
    );
    data.online = {
      ...data.online!,
      topPlays: data.online!.topPlays.map((score) => ({
        ...score,
        beatmap: { title: 'x', version: 'y', coverUrl: `https://assets.example/c${score.pp}.jpg` },
      })),
    };
    return data;
  };
  const cover = (...pps: number[]): string[] =>
    pps.map((pp) => `https://assets.example/c${pp}.jpg`);

  it('are the rows in view around this play, for a card that changed nothing', () => {
    // The play is at place 40 (from 0); eight rows from three above it, and the one it pushes out.
    expect(topPlayCoverUrls(shownTopPlays(covered()))).toEqual(
      cover(363, 362, 361, 360, 359, 358, 357, 356),
    );
  });

  it('are the rows in view of the list the card has once scores are left off', () => {
    const data = covered();
    const edits = Object.fromEntries(
      data.online!.topPlays.slice(0, 40).map((score) => [`s:${score.scoreId}`, { shown: false }]),
    );
    const shown = shownTopPlays(sceneDataForCard(data, { topPlays: { edits, added: [] } }));
    // The play is first now: the first rows of what is left (360 to 353), not those around the old place.
    expect(shown.index).toBe(0);
    expect(topPlayCoverUrls(shown)).toEqual(cover(360, 359, 358, 357, 356, 355, 354, 353));
  });

  it('have none for a score the user added', () => {
    const shown = shownTopPlays(
      sceneDataForCard(covered(), {
        topPlays: {
          edits: {},
          added: [{ id: 'n1', title: 'x', mods: '', accuracy: 0.9, pp: 500 }],
        },
      }),
    );
    expect(shown.rows[0]!.coverUrl).toBeNull();
    // The added score is above the play, so is every row's place one lower and the window with it:
    // the same covers are in view, none of them the added score's.
    expect(topPlayCoverUrls(shown)).toEqual(cover(363, 362, 361, 360, 359, 358, 357, 356));
  });
});

describe('a card at a moment of a play that is not over', () => {
  /** Sixty best scores, 400 down to 341 pp; this play (360.5 pp) is the 41st and replaces one of 350.5. */
  const replacing = (): { data: SceneData; old: OsuScore } => {
    const data = dataWith(
      Array.from({ length: 60 }, (_, i) => 400 - i),
      360.5,
    );
    data.beatmap.backgroundUrl = 'ord://background';
    const old = sampleScore(350.5, { title: 'The same beatmap' });
    data.online = { ...data.online!, replaced: { score: old, at: 50 } };
    return { data, old };
  };
  const rowsOf = (data: SceneData): Item[] => sceneValues(data).get('online.topPlays') as Item[];
  const inView = (data: SceneData): unknown[] => {
    const first = sceneValues(data).get('online.topPlays.first') as number;
    const sorted = rowsOf(data).toSorted((a, b) => (a.rank as number) - (b.rank as number));
    return sorted.slice(first, first + 8).map((row) => row.pp);
  };

  it('lists the earlier score of the beatmap in its place, and not this play', () => {
    const { data, old } = replacing();
    const moment: SceneData = { ...data, unfinished: true };
    const shown = shownTopPlays(moment);
    expect(shown.rows).toHaveLength(61);
    expect(shown.rows[50]).toMatchObject({ score: old, pp: 350.5 });
    expect(shown).toMatchObject({ index: null, gain: null, totalAfter: null });
    // The card's own list, with a score added, has it as well.
    const added = [{ id: 'n', title: 'x', mods: '', accuracy: 0.9, pp: 500 }];
    const own = shownTopPlays(sceneDataForCard(moment, { topPlays: { edits: {}, added } }));
    expect(own.rows.map((row) => row.pp).slice(50, 53)).toEqual([351, 350.5, 350]);
    // Its cover is not among those downloaded: it has the picture of the beatmap.
    expect(rowsOf(moment)[50]!.cover).toEqual({
      kind: 'image',
      source: 'beatmap',
      id: 'background',
    });
    expect(shownTopPlays(data).rows.map((row) => row.score)).not.toContain(old);
  });

  it('has the rows in view that are there when the play is over', () => {
    const { data } = replacing();
    expect(inView(data)).toEqual([363, 362, 361, 360.5, 360, 359, 358, 357]);
    expect(inView({ ...data, unfinished: true })).toEqual([363, 362, 361, 360, 359, 358, 357, 356]);
  });

  it('fills the view at the end of the list', () => {
    const data = dataWith(
      Array.from({ length: 12 }, (_, i) => 400 - i),
      300,
    );
    const old = sampleScore(290);
    data.online = { ...data.online!, replaced: { score: old, at: 12 } };
    expect(inView(data)).toEqual([395, 394, 393, 392, 391, 390, 389, 300]);
    expect(inView({ ...data, unfinished: true })).toEqual([395, 394, 393, 392, 391, 390, 389, 290]);
  });
});
