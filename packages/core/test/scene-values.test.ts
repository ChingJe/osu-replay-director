/**
 * The values a scene's pack reads of a play: every name the catalogue lists is there with the
 * type it says, the texts are the cards' own (`sceneText`), the lists are the figures of the
 * charts and the best scores with this play among them, and all of it is a function of the data.
 */
import { describe, expect, it } from 'vitest';
import { SCENE_FIELDS, sceneText } from '../src/scenes/scene-data.ts';
import { sceneDataForCard } from '../src/scenes/player-values.ts';
import type { OsuUser } from '../src/api-osu.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import type { PlayerMonthly } from '../src/styles/player-lists.ts';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import {
  SCENE_FIELD_TYPES,
  SCENE_GENERAL_VALUES,
  SCENE_TEXT_INFO,
  SCENE_VALUE_INFO,
} from '../src/style-packs/scene-names.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import { sampleScore, sampleSceneData } from '../../../test-support/scene-data.ts';

const VARIANTS = [
  { online: true, failed: false },
  { online: true, failed: true },
  { online: false, failed: false },
  { online: false, failed: true },
] as const;

/** The scene's values of a variant of the sample play. */
function valuesOf(variant: (typeof VARIANTS)[number] = VARIANTS[0]): Map<string, Value> {
  return sceneValues(sampleSceneData(variant));
}

/** An item of a list value. */
function items(values: Map<string, Value>, name: string): readonly Item[] {
  const list = values.get(name);
  if (!Array.isArray(list)) throw new Error(`${name} is not a list`);
  return list as readonly Item[];
}

/** Whether `value` is what a value of `type` is (no value fits every type). */
function fits(type: string, value: Value): boolean {
  if (value === null) return true;
  const kind =
    typeof value === 'object' && !Array.isArray(value) ? (value as { kind: string }).kind : null;
  switch (type) {
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'text':
      return typeof value === 'string';
    case 'boolean':
      return typeof value === 'boolean';
    case 'colour':
      return kind === 'colour';
    case 'image':
      return kind === 'image';
    case 'list':
      return Array.isArray(value);
    default:
      return false;
  }
}

describe('the names of a scene’s values', () => {
  it('are every name the catalogue lists, each with a value of its type, in every variant', () => {
    const expected = new Map<string, string>([
      ...Object.entries(SCENE_FIELD_TYPES),
      ...Object.entries(SCENE_TEXT_INFO).map(([name, info]) => [name, info.type] as const),
      ...Object.entries(SCENE_VALUE_INFO).map(([name, info]) => [name, info.type] as const),
    ]);
    // The clock is the view's, which knows the moment.
    expected.delete('scene.time');
    expected.delete('scene.length');
    for (const variant of VARIANTS) {
      const values = valuesOf(variant);
      for (const [name, type] of expected) {
        expect(values.has(name), `${name} has a value`).toBe(true);
        expect(fits(type, values.get(name)!), `${name} is a ${type}`).toBe(true);
      }
      for (const name of SCENE_GENERAL_VALUES) expect(values.has(name), name).toBe(true);
      // And nothing the catalogue does not list.
      const listed = new Set([...expected.keys(), ...SCENE_GENERAL_VALUES, 'client', 'rate']);
      expect([...values.keys()].filter((name) => !listed.has(name))).toEqual([]);
    }
  });

  it('give the text of a field as the cards write it, whatever the data', () => {
    for (const variant of VARIANTS) {
      const data = sampleSceneData(variant);
      const values = sceneValues(data);
      for (const field of SCENE_FIELDS) {
        expect(values.get(`${field}.text`), `${field}.text`).toBe(sceneText(data, field));
      }
    }
  });

  it('give a field that is written as a text that text, and the others their number', () => {
    const values = valuesOf();
    expect(values.get('player.name')).toBe('Sample Player');
    expect(values.get('play.grade')).toBe('S');
    expect(values.get('play.mods')).toBe('HD DT');
    expect(values.get('player.playedAt')).toBe('2026-10-12');
    expect(values.get('beatmap.rankedDate')).toBe('2025-03-14');
    expect(values.get('beatmap.status')).toBe('Ranked');
    expect(values.get('player.badges')).toBe('3');
    expect(values.get('player.globalRank')).toBe(1284);
    expect(values.get('player.playTime')).toBe(4_331_000);
    expect(values.get('player.accuracy')).toBe(0.98413);
    expect(values.get('beatmap.stars')).toBe(7.214);
    expect(values.get('beatmap.bpm')).toBe(270);
    expect(values.get('beatmap.length')).toBe(128_400);
    expect(values.get('beatmap.favourites')).toBe(2931);
    expect(values.get('beatmap.passRate')).toBe(144_520 / 1_204_331);
    expect(values.get('play.score')).toBe(52_418_270);
    expect(values.get('play.count300')).toBe(912);
    expect(values.get('play.pp')).toBe(584.3);
    expect(values.get('online.leaderboardRank')).toBe(1);
    // The raw total is the one with this play; the text says both.
    expect(values.get('online.totalPp')).toBe(9901.2);
    expect(values.get('online.totalPp.text')).toBe('9,872 → 9,901pp');
    expect(values.get('play.failedAt')).toBeNull();
    expect(values.get('play.failedAt.text')).toBeNull();
  });

  it('give a failed play where it stopped, and none of what a failed play does not have', () => {
    const values = valuesOf({ online: true, failed: true });
    expect(values.get('play.failedAt')).toBe(89_880);
    expect(values.get('play.failedAt.text')).toBe('1:29');
    expect(values.get('play.failedFraction')).toBe(0.7);
    expect(values.get('play.failedFraction.text')).toBe('70%');
    expect(values.get('play.pp')).toBeNull();
    expect(values.get('play.pp.text')).toBeNull();
    expect(values.get('play.grade')).toBe('F');
    expect(values.get('online.leaderboardRank')).toBeNull();
    expect(values.get('online.totalPp')).toBeNull();
    expect(values.get('online.topPlayIndex')).toBeNull();
    expect(values.get('online.previousFirst.name')).toBeNull();
  });

  it('have no value for what the website did not give, and empty lists', () => {
    const values = valuesOf({ online: false, failed: false });
    for (const name of [
      'player.country',
      'player.globalRank',
      'player.pp',
      'beatmap.favourites',
      'beatmap.passRate',
      'beatmap.status',
      'beatmap.rankedDate',
      'online.leaderboardRank',
      'online.topPlayIndex',
      'player.avatar',
      'player.monthlyPlays.span',
      'online.previousFirst.accuracy.text',
    ]) {
      expect(values.get(name), name).toBeNull();
    }
    expect(values.get('scene.online')).toBe(false);
    for (const list of [
      'player.monthlyPlays',
      'player.monthlyPlays.ticks',
      'player.monthlyPlays.years',
      'online.topPlays',
      'online.topPlays.mods',
    ]) {
      expect(items(values, list), list).toEqual([]);
    }
    // What the replay and the beatmap give is still there.
    expect(items(values, 'beatmap.strainCurve').length).toBeGreaterThan(100);
    expect(items(values, 'play.judgements')).toHaveLength(4);
  });
});

describe('the values of a play that a scene reads', () => {
  it('are the client, the rate, the avatar, the background and the mods', () => {
    const data = sampleSceneData({ online: true, failed: false });
    const values = sceneValues(data);
    expect(values.get('client')).toBe('stable');
    expect(values.get('rate')).toBe(1.5);
    expect(values.get('player.avatar')).toEqual({ kind: 'image', source: 'avatar', id: '4242' });
    // The sample beatmap has no background; one that has is the beatmap's.
    expect(values.get('beatmap.background')).toBeNull();
    data.beatmap.backgroundUrl = 'ord://background/abc';
    expect(sceneValues(data).get('beatmap.background')).toEqual({
      kind: 'image',
      source: 'beatmap',
      id: 'background',
    });
    expect(items(values, 'play.modList')).toEqual([{ acronym: 'HD' }, { acronym: 'DT' }]);
  });

  it('list the mods of the badges the way the cards write them: no Classic, NM for none, in capitals', () => {
    const data = sampleSceneData({ online: false, failed: false });
    data.play.client = 'lazer';
    data.play.mods = [{ acronym: 'CL' }, { acronym: 'hd' }, { acronym: 'DT' }];
    expect(items(sceneValues(data), 'play.modBadges')).toEqual([
      { acronym: 'HD' },
      { acronym: 'DT' },
    ]);
    // Lazer keeps Classic in `play.modList`; the badges are what the text `play.mods` says.
    expect(items(sceneValues(data), 'play.modList')).toEqual([
      { acronym: 'hd' },
      { acronym: 'DT' },
      { acronym: 'CL' },
    ]);
    data.play.mods = [{ acronym: 'CL' }];
    expect(items(sceneValues(data), 'play.modBadges')).toEqual([{ acronym: 'NM' }]);
    data.play.mods = [];
    expect(items(sceneValues(data), 'play.modBadges')).toEqual([{ acronym: 'NM' }]);
    expect(sceneValues(data).get('play.mods.text')).toBe('NM');
  });

  it('stop the badges at the most mods a list holds', () => {
    const data = sampleSceneData({ online: false, failed: false });
    data.play.mods = Array.from({ length: 50 }, () => ({ acronym: 'HD' }));
    expect(items(sceneValues(data), 'play.modBadges')).toHaveLength(32);
  });

  it('leave Classic out of the mods of a stable play, and no rate without a speed mod', () => {
    const data = sampleSceneData({ online: false, failed: false });
    data.play.mods = [{ acronym: 'CL' }, { acronym: 'HD' }];
    let values = sceneValues(data);
    expect(items(values, 'play.modList')).toEqual([{ acronym: 'HD' }]);
    expect(values.get('rate')).toBe(1);
    data.play.client = 'lazer';
    values = sceneValues(data);
    expect(items(values, 'play.modList')).toEqual([{ acronym: 'HD' }, { acronym: 'CL' }]);
    data.play.mods = [{ acronym: 'HT' }];
    expect(sceneValues(data).get('rate')).toBe(0.75);
  });
});

describe('the colours of a card', () => {
  it('are the grade’s (silver for the ones with HD or FL) and the star rating’s with its text', () => {
    const values = valuesOf();
    // SH is silver.
    expect(values.get('play.grade.colour')).toEqual({
      kind: 'colour',
      r: 0xd5,
      g: 0xdb,
      b: 0xe6,
      a: 1,
    });
    // 7.214 stars: the dark end of the spectrum, with the yellow text.
    expect(values.get('beatmap.stars.colour')).toMatchObject({ kind: 'colour', a: 1 });
    expect(values.get('beatmap.stars.textColour')).toEqual({
      kind: 'colour',
      r: 0xff,
      g: 0xd9,
      b: 0x66,
      a: 1,
    });
    const failed = valuesOf({ online: false, failed: true });
    // F is the failure colour.
    expect(failed.get('play.grade.colour')).toEqual({
      kind: 'colour',
      r: 0xff,
      g: 0x6b,
      b: 0x78,
      a: 1,
    });
    const data = sampleSceneData({ online: false, failed: false });
    data.beatmap.stars = null;
    expect(sceneValues(data).get('beatmap.stars.colour')).toBeNull();
    expect(sceneValues(data).get('beatmap.stars.textColour')).toBeNull();
  });
});

describe('the plays per month of a card', () => {
  /** The curve's months and counts of a card with the months `typed`, beside the website's. */
  function curve(typed: PlayerMonthly, website: OsuUser['monthlyPlayCounts']) {
    const data = sampleSceneData({ online: true, failed: false });
    data.player.online!.monthlyPlayCounts = website;
    const values = sceneValues(sceneDataForCard(data, { player: { monthly: typed } }));
    return items(values, 'player.monthlyPlays').map((item) => [item.month, item.count, item.peak]);
  }

  it('go from the first typed to the last of a player with none, 0 between', () => {
    expect(curve({ '2024-11': 4, '2025-02': 9 }, [])).toEqual([
      ['Nov 2024', 4, false],
      ['Dec 2024', 0, false],
      ['Jan 2025', 0, false],
      ['Feb 2025', 9, true],
    ]);
  });

  it('are 0 for the months the website leaves out, and grow with a month typed outside', () => {
    const website = [
      { month: '2025-01', count: 50 },
      { month: '2025-03', count: 20 },
    ];
    expect(curve({ '2025-04': 60, '2025-01': 10 }, website)).toEqual([
      ['Jan 2025', 10, false],
      ['Feb 2025', 0, false],
      ['Mar 2025', 20, false],
      ['Apr 2025', 60, true],
    ]);
  });
});

describe('the lists of a card', () => {
  it('give the plays per month with their axis, and the strain curve, as the charts draw them', () => {
    const values = valuesOf();
    const months = items(values, 'player.monthlyPlays');
    expect(months).toHaveLength(96);
    expect(months.filter((month) => month.peak)).toHaveLength(1);
    expect(months[0]).toMatchObject({ x: 0, month: 'Nov 2018', year: '2018', yearLabel: null });
    expect(months[95]).toMatchObject({ x: 1 });
    // Januaries, every year the 96 months have (2019–2026, 8 years, every one).
    expect(
      months.filter((month) => month.yearLabel !== null).map((month) => month.yearLabel),
    ).toEqual(['2019', '2020', '2021', '2022', '2023', '2024', '2025', '2026']);
    expect(values.get('player.monthlyPlays.span')).toBe('2018 – 2026');
    // The years the axis writes: each at the place of its January in the months.
    const years = items(values, 'player.monthlyPlays.years');
    expect(years.map((year) => year.label)).toEqual(
      months.filter((month) => month.yearLabel !== null).map((month) => month.yearLabel),
    );
    expect(years.map((year) => year.x)).toEqual(
      months.filter((month) => month.yearLabel !== null).map((month) => month.x),
    );
    expect(years.length).toBeLessThanOrEqual(STYLE_PACK_LIMITS.sceneYears);
    const ticks = items(values, 'player.monthlyPlays.ticks');
    expect(ticks[0]).toEqual({ y: 0, label: '0' });
    expect(ticks.length).toBeLessThanOrEqual(STYLE_PACK_LIMITS.sceneTicks);
    const curve = items(values, 'beatmap.strainCurve');
    expect(curve).toHaveLength(480);
    expect(curve[0]).toMatchObject({ x: 0 });
    expect(curve[479]).toMatchObject({ x: 1 });
    expect(Math.max(...curve.map((point) => point.value as number))).toBe(1);
  });

  it('thin the curve of a very long map to the points it lists, along the whole map', () => {
    const data = sampleSceneData(VARIANTS[0]);
    const sections = STYLE_PACK_LIMITS.strainCurvePoints * 3 + 7;
    const long: SceneData = {
      ...data,
      beatmap: {
        ...data.beatmap,
        strains: {
          sectionMs: 400,
          startTime: 0,
          skills: { aim: Array.from({ length: sections }, (_, i) => 1 + (i % 7)) },
        },
      },
    };
    const curve = items(sceneValues(long), 'beatmap.strainCurve');
    expect(curve.length).toBeGreaterThanOrEqual(STYLE_PACK_LIMITS.strainCurvePoints);
    expect(curve.length).toBeLessThanOrEqual(STYLE_PACK_LIMITS.strainCurvePoints + 2);
    expect(curve[0]).toMatchObject({ x: 0 });
    expect(curve[curve.length - 1]).toMatchObject({ x: 1 });
    expect(Math.max(...curve.map((point) => point.value as number))).toBe(1);
  });

  it('give the judgements with where a bar of their counts puts each', () => {
    const failed = items(valuesOf({ online: true, failed: true }), 'play.judgements');
    expect(failed.map((judgement) => judgement.name)).toEqual(['300', '100', '50', 'Miss']);
    expect(failed.map((judgement) => judgement.text)).toEqual(['498', '61', '9', '8']);
    expect(failed.map((judgement) => judgement.usedBefore)).toEqual([0, 1, 2, 3]);
    expect(failed.map((judgement) => judgement.countBefore)).toEqual([0, 498, 559, 568]);
    expect(valuesOf({ online: true, failed: true }).get('play.judgements.total')).toBe(576);
    expect(valuesOf({ online: true, failed: true }).get('play.judgements.used')).toBe(4);
    // The passing sample has no 50 and no miss.
    expect(valuesOf().get('play.judgements.used')).toBe(2);
  });

  it('give the best scores with this play among them, at the place it takes', () => {
    const data = sampleSceneData({ online: true, failed: false });
    const values = sceneValues(data);
    const rows = items(values, 'online.topPlays');
    // Eight scores of the website, then this play, which takes the fourth place (index 3).
    expect(rows).toHaveLength(9);
    expect(rows.map((row) => row.at)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 3]);
    expect(rows.map((row) => row.live)).toEqual([...Array(8).fill(false), true]);
    // Every score from its place down is one place lower once this play is among them.
    expect(rows.map((row) => row.rank)).toEqual([1, 2, 3, 5, 6, 7, 8, 9, 4]);
    expect(rows[0]).toMatchObject({
      grade: 'S',
      'combo.max': 1200,
      'accuracy.text': '98.21%',
      pp: 642,
      ago: '2mo ago',
    });
    expect(rows[8]).toMatchObject({
      grade: 'S',
      'combo.max': 1201,
      'accuracy.text': '98.71%',
      pp: 584.3,
      ago: 'this play',
    });
    expect(rows[8]!['grade.colour']).toEqual(values.get('play.grade.colour'));
  });

  it('give each row the range of its mods in the list of all of them', () => {
    const data = sampleSceneData({ online: true, failed: false });
    data.online!.topPlays[1] = { ...data.online!.topPlays[1]!, mods: [] };
    data.online!.topPlays[2] = {
      ...data.online!.topPlays[2]!,
      mods: [{ acronym: 'HR' }, { acronym: 'DT' }, { acronym: 'FL' }],
    };
    const values = sceneValues(data);
    const rows = items(values, 'online.topPlays');
    const mods = items(values, 'online.topPlays.mods').map((mod) => mod.acronym);
    const of = (row: Item): string[] =>
      mods.slice(row.modStart as number, row.modEnd as number) as string[];
    expect(of(rows[0]!)).toEqual(['HD', 'DT']);
    // No mods is written NM.
    expect(of(rows[1]!)).toEqual(['NM']);
    expect(of(rows[2]!)).toEqual(['DT', 'HR', 'FL']);
    expect(of(rows[8]!)).toEqual(['HD', 'DT']);
    // The rows' ranges are one after the other, none missing.
    let at = 0;
    for (const row of rows) {
      expect(row.modStart).toBe(at);
      at = row.modEnd as number;
    }
    expect(at).toBe(mods.length);
  });

  it('give no previous first place (no longer provided) and the place among the best scores', () => {
    const values = valuesOf();
    expect(values.get('online.previousFirst.name')).toBeNull();
    expect(values.get('online.previousFirst.pp')).toBeNull();
    expect(values.get('online.previousFirst.accuracy.text')).toBeNull();
    expect(values.get('online.topPlayIndex')).toBe(3);
  });

  it('have no row for this play when it takes no place among the best scores', () => {
    const data = sampleSceneData({ online: true, failed: false });
    data.online!.topPlayIndex = null;
    const rows = items(sceneValues(data), 'online.topPlays');
    expect(rows).toHaveLength(8);
    expect(rows.map((row) => row.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(rows.every((row) => row.live === false)).toBe(true);
  });

  it('are cut to the limits, and never longer', () => {
    const data = sampleSceneData({ online: true, failed: false });
    data.online!.topPlays = Array.from({ length: 150 }, (_, i) => sampleScore(500 - i));
    data.online!.topPlayIndex = 120;
    data.player.online!.monthlyPlayCounts = Array.from({ length: 700 }, (_, i) => ({
      month: `${1990 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`,
      count: 1 + (i % 9),
    }));
    const values = sceneValues(data);
    const rows = items(values, 'online.topPlays');
    expect(rows).toHaveLength(STYLE_PACK_LIMITS.sceneTopPlays);
    // The newest months, 600 of them: the first of the 700 left out are the oldest 100.
    const months = items(values, 'player.monthlyPlays');
    expect(months).toHaveLength(STYLE_PACK_LIMITS.sceneMonths);
    // 100 months from January 1990 is May 1998.
    expect(months[0]).toMatchObject({ month: 'May 1998', x: 0 });
    expect(months[599]).toMatchObject({ month: 'Apr 2048', x: 1 });
    expect(items(values, 'online.topPlays.mods').length).toBeLessThanOrEqual(
      STYLE_PACK_LIMITS.sceneTopPlayMods,
    );
  });
});

describe('a scene’s values are a function of the data', () => {
  it('are the same however often they are asked, and leave the data as it was', () => {
    for (const variant of VARIANTS) {
      const data = sampleSceneData(variant);
      const before = JSON.stringify(data);
      const first = sceneValues(data);
      const second = sceneValues(data);
      expect(JSON.stringify(data)).toBe(before);
      expect([...second]).toEqual([...first]);
    }
  });

  it('follow the data: another play gives other values', () => {
    const one = sampleSceneData({ online: true, failed: false });
    const other: SceneData = { ...one, play: { ...one.play, score: 1 } };
    expect(sceneValues(other).get('play.score')).toBe(1);
    expect(sceneValues(one).get('play.score')).toBe(52_418_270);
  });
});

describe('a place typed for a card', () => {
  it('is the place the card writes and reads, whatever the website says', () => {
    for (const online of [true, false]) {
      const base = sampleSceneData({ online, failed: false });
      const typed = sceneDataForCard(base, { player: { place: 41 } });
      expect(sceneText(typed, 'online.leaderboardRank'), String(online)).toBe('#41');
      expect(sceneValues(typed).get('online.leaderboardRank'), String(online)).toBe(41);
      // The card with no place typed keeps the data's.
      expect(sceneText(base, 'online.leaderboardRank')).not.toBe('#41');
    }
  });

  it('can be none: the card then writes no place', () => {
    const typed = sceneDataForCard(sampleSceneData(VARIANTS[0]), { player: { place: null } });
    expect(sceneValues(typed).get('online.leaderboardRank')).toBeNull();
  });
});
