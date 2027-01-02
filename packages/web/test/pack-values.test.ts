import { describe, expect, it } from 'vitest';
import {
  CLASSIC_THEME,
  classicThemeWithAccent,
  colourOfHex,
  paramValues,
  STYLE_PACK_LIMITS,
  themeValues,
} from '@ord/core';
import { PackBeatmap, PackPlayData, parseBeatmap, processBeatmap } from '@ord/core';
import type { HitWindows, StylePackManifest, Value, WidgetFrame, WidgetSources } from '@ord/core';
import { osuFile } from '../../../test-support/osu-file.ts';
import { readPackValues } from '../src/render/pack/pack-values.ts';
import type { HudState } from '../src/render/types.ts';

const WINDOWS: HitWindows = { hit300: 40, hit100: 80, hit50: 120, missAfter: 130 };

const STATE = {
  score: 123_456,
  combo: 12,
  maxCombo: 30,
  accuracy: 0.9876,
  client: 'lazer',
  health: 0.6,
  showSkip: true,
  countdown: { remainingSeconds: 3, progress: 0.5, alpha: 1 },
  songProgress: { progress: 0.25, intro: false },
  keys: {
    labels: ['K1', 'K2'],
    down: [true, false],
    counts: [4, 2],
    pressed: [true, true],
    other: { down: [false, false], counts: [0, 0], pressed: [false, false] },
  },
  keyHistory: {
    clockRate: 1,
    presses: [
      [
        { down: 100, up: 200, count: 1 },
        { down: 20_000, up: 20_100, count: 2 },
      ],
      [{ down: 25_000, up: Number.POSITIVE_INFINITY, count: 1 }],
    ],
    used: [
      { key: 1, label: 'K1', presses: [{ down: 20_000, up: 20_100, count: 1 }] },
      { key: 3, label: 'M1', presses: [{ down: 25_000, up: Number.POSITIVE_INFINITY, count: 1 }] },
    ],
  },
  hitError: {
    unstableRate: 88.5,
    average: -3,
    marks: [
      { offset: 5, result: 300, fade: 0.1 },
      { offset: -20, result: 100, fade: 0.6 },
    ],
  },
  judgements: { count300: 10, count100: 2, count50: 1, countMiss: 3 },
} as unknown as HudState;

function read(names: string[], state: Partial<HudState> = {}, time = 30_000): Map<string, Value> {
  const into = new Map<string, Value>();
  readPackValues(into, names, { ...STATE, ...state } as HudState, WINDOWS, time, null);
  return into;
}

describe('the values a style pack reads of a frame', () => {
  it('reads the HUD state, and only the names asked for', () => {
    const values = read(['hp', 'combo', 'combo.max', 'score', 'accuracy.text', 'client']);
    expect([...values]).toEqual([
      ['hp', 0.6],
      ['combo', 12],
      ['combo.max', 30],
      ['score', 123_456],
      ['accuracy.text', '98.76'],
      ['client', 'lazer'],
    ]);
  });

  it('gives the hit error marks oldest first, the windows, the judgements and the keys', () => {
    const values = read([
      'hitError.marks',
      'hitError.unstableRate',
      'hitError.average',
      'hitWindow.meh',
      'count.great',
      'count.miss',
      'k1.pressed',
      'k2.count',
      'k1.label',
    ]);
    expect(values.get('hitError.marks')).toEqual([
      { offset: -20, result: 100, fade: 0.6 },
      { offset: 5, result: 300, fade: 0.1 },
    ]);
    expect(values.get('hitError.unstableRate')).toBe(88.5);
    expect(values.get('hitError.average')).toBe(-3);
    expect(values.get('hitWindow.meh')).toBe(120);
    expect(values.get('count.great')).toBe(10);
    expect(values.get('count.miss')).toBe(3);
    expect(values.get('k1.pressed')).toBe(true);
    expect(values.get('k2.count')).toBe(2);
    expect(values.get('k1.label')).toBe('K1');
  });

  it('gives the bins of the hit error as items with their five fields, early to late, and none without a record', () => {
    const bin = (offset: number, count: number, result: 300 | 100 | 50, lit = 0) => ({
      offset,
      count,
      height: count / 4,
      result,
      lit,
    });
    const bins = [bin(-100, 1, 50), bin(0, 4, 300, 0.5), bin(100, 0, 50)];
    const withBins = { hitError: { ...STATE.hitError, bins } } as Partial<HudState>;
    expect(read(['hitError.bins'], withBins).get('hitError.bins')).toEqual(bins);
    // A state of no record of the play (a result screen) has no bins to give.
    expect(read(['hitError.bins']).get('hitError.bins')).toBeNull();
    // More than the limit is cut to it, early first.
    const many = Array.from({ length: 30 }, (_, index) => bin(index, index, 300));
    const cut = read(['hitError.bins'], {
      hitError: { ...STATE.hitError, bins: many },
    } as Partial<HudState>).get('hitError.bins') as unknown as { offset: number }[];
    expect(cut).toHaveLength(STYLE_PACK_LIMITS.hitErrorBins);
    expect(cut[0]!.offset).toBe(0);
  });

  it('lists the presses of the last ten seconds in real ms, the open one ending now', () => {
    const presses = read(['keys.presses'], {}, 30_000).get('keys.presses') as unknown as {
      key: number;
      start: number;
      end: number;
      beatmapStart: number;
      beatmapEnd: number;
    }[];
    expect(presses).toEqual([
      { key: 1, start: 20_000, end: 20_100, beatmapStart: 20_000, beatmapEnd: 20_100 },
      { key: 2, start: 25_000, end: 30_000, beatmapStart: 25_000, beatmapEnd: 30_000 },
    ]);
    // At twice the speed the real times are halved; the beatmap times are the press's own.
    const fast = read(
      ['keys.presses'],
      { keyHistory: { ...STATE.keyHistory!, clockRate: 2 } },
      30_000,
    ).get('keys.presses') as unknown as {
      start: number;
      beatmapStart: number;
      beatmapEnd: number;
    }[];
    expect(fast.map((item) => [item.start, item.beatmapStart, item.beatmapEnd])).toEqual([
      [10_000, 20_000, 20_100],
      [12_500, 25_000, 30_000],
    ]);
    // At half the speed ten real seconds are 5000 beatmap ms: the press at 20 s is out of reach.
    const slow = read(
      ['keys.presses'],
      { keyHistory: { ...STATE.keyHistory!, clockRate: 0.5 } },
      30_000,
    );
    expect((slow.get('keys.presses') as unknown as unknown[]).length).toBe(1);
  });

  it('lists the keys the play uses and their presses, by their place among them', () => {
    const at = (time: number) => read(['keys.used', 'keys.usedPresses'], {}, time);
    expect(at(24_999).get('keys.used')).toEqual([
      { key: 1, label: 'K1', pressed: false },
      { key: 3, label: 'M1', pressed: false },
    ]);
    expect(at(20_050).get('keys.used')).toMatchObject([{ pressed: true }, { pressed: false }]);
    expect(at(30_000).get('keys.used')).toMatchObject([{ pressed: false }, { pressed: true }]);
    expect(at(30_000).get('keys.usedPresses')).toEqual([
      { lane: 1, start: 20_000, end: 20_100, beatmapStart: 20_000, beatmapEnd: 20_100 },
      { lane: 2, start: 25_000, end: 30_000, beatmapStart: 25_000, beatmapEnd: 30_000 },
    ]);
  });

  it('lists the two keys without a record of the presses', () => {
    const none = read(['keys.used', 'keys.usedPresses'], { keyHistory: null });
    const { labels, down } = STATE.keys;
    expect(none.get('keys.used')).toEqual([
      { key: 1, label: labels[0], pressed: down[0] },
      { key: 2, label: labels[1], pressed: down[1] },
    ]);
    expect(none.get('keys.usedPresses')).toBeNull();
  });

  it('reads how fast each key is pressed, in real time, and no value without the presses', () => {
    // The first key every 300 beatmap ms (a note every 150 ms real at 2x), the second every 600.
    const first = Array.from({ length: 6 }, (_, at) => ({
      down: 1000 + at * 300,
      up: 1050 + at * 300,
      count: at + 1,
    }));
    const second = Array.from({ length: 6 }, (_, at) => ({
      down: 1100 + at * 600,
      up: 1150 + at * 600,
      count: at + 1,
    }));
    const state = (clockRate: number) => ({
      keyHistory: { clockRate, presses: [first, second] as unknown as never, used: [] },
    });
    const at = (clockRate: number, time: number) =>
      read(['k1.bpm', 'k2.bpm'], state(clockRate), time);
    // At 1x: 300 ms and 600 ms apart are 100 and 50 half-beat BPM.
    expect(at(1, 2500).get('k1.bpm')).toBeCloseTo(100, 9);
    expect(at(1, 4100).get('k2.bpm')).toBeCloseTo(50, 9);
    // At 2x the same presses are 150 ms and 300 ms apart in real time.
    expect(at(2, 2500).get('k1.bpm')).toBeCloseTo(200, 9);
    expect(at(2, 4100).get('k2.bpm')).toBeCloseTo(100, 9);
    // A key that has not been pressed for a second reads 0, and one not yet pressed reads 0.
    expect(at(1, 9000).get('k1.bpm')).toBe(0);
    expect(at(1, 500).get('k1.bpm')).toBe(0);
    // Without a record of the presses there is no value.
    const none = read(['k1.bpm', 'k2.bpm'], { keyHistory: null });
    expect(none.get('k1.bpm')).toBeNull();
    expect(none.get('k2.bpm')).toBeNull();
  });

  it('reads how long ago each key moved from the history of the play, and no value without one', () => {
    const names = ['k1.sinceDown', 'k2.sinceDown', 'k1.sinceUp', 'k2.sinceUp'];
    const ago: Record<string, number> = { 'k1.down': 30, 'k2.down': 700, 'k1.up': 250 };
    const play = {
      since: (event: string, time: number) => (event in ago ? time - 1000 + ago[event]! : null),
    } as unknown as PackPlayData;
    const into = new Map<string, Value>();
    readPackValues(into, names, STATE, WINDOWS, 1000, play);
    expect(Object.fromEntries(into)).toEqual({
      'k1.sinceDown': 30,
      'k2.sinceDown': 700,
      'k1.sinceUp': 250,
      'k2.sinceUp': null,
    });
    readPackValues(into, names, STATE, WINDOWS, 1000, null);
    expect([...into.values()]).toEqual([null, null, null, null]);
  });

  it('counts how long ago a key moved on past the end of the play, as the numbers glide', () => {
    const names = ['k1.sinceDown', 'k1.sinceUp'];
    const moved = [{ time: 900, data: {} }];
    const play = new PackPlayData(
      1,
      new Map([
        ['k1.down', moved],
        ['k1.up', [{ time: 950, data: {} }]],
      ]),
      new Map(),
      1000,
    );
    const into = new Map<string, Value>();
    readPackValues(into, names, { ...STATE, glideTime: 1400 }, WINDOWS, 1000, play);
    expect(Object.fromEntries(into)).toEqual({ 'k1.sinceDown': 500, 'k1.sinceUp': 450 });
  });

  it('lists at most the newest 400 presses, oldest first', () => {
    // 460 presses of one key, 20 ms apart, all inside the window.
    const presses = Array.from({ length: 460 }, (_, at) => ({
      down: 20_000 + at * 20,
      up: 20_000 + at * 20 + 10,
      count: at + 1,
    }));
    const listed = read(
      ['keys.presses'],
      { keyHistory: { ...STATE.keyHistory!, presses: [presses, []] } },
      30_000,
    ).get('keys.presses') as unknown as { beatmapStart: number }[];
    expect(listed).toHaveLength(400);
    expect(listed.at(-1)!.beatmapStart).toBe(20_000 + 459 * 20);
    expect(listed[0]!.beatmapStart).toBe(20_000 + 60 * 20);
  });

  it('reads the widgets when they are loaded, and no value when they are not', () => {
    const names = [
      'pp',
      'pp.fcNow',
      'stars',
      'beatmap.bpm',
      'grade',
      'progress',
      'leaderboard.liveRank',
    ];
    const without = read(names);
    expect(without.get('pp')).toBeNull();
    expect(without.get('pp.fcNow')).toBeNull();
    expect(without.get('stars')).toBeNull();
    expect(without.get('grade')).toBeNull();
    expect(without.get('progress')).toBe(0.25);
    const widgets = {
      pp: { current: 120.5, fc: 130, ss: 140, fcNow: 135 },
      stars: 6.5,
      bpm: 180,
      grade: 'XH',
      progress: { fraction: 0.5, elapsedMs: 10, totalMs: 20, intro: false },
      board: () => ({ rows: [], liveRank: 7 }),
    } as unknown as WidgetFrame;
    const sources = { clockRate: 1 } as unknown as WidgetSources;
    const withWidgets = read(names, { widgets, widgetSources: sources });
    expect(withWidgets.get('pp')).toBe(120.5);
    expect(withWidgets.get('pp.fcNow')).toBe(135);
    expect(withWidgets.get('stars')).toBe(6.5);
    expect(withWidgets.get('beatmap.bpm')).toBe(180);
    expect(withWidgets.get('grade')).toBe('SS');
    expect(withWidgets.get('progress')).toBe(0.5);
    expect(withWidgets.get('leaderboard.liveRank')).toBe(7);
  });

  it('gives the stars of the whole beatmap apart from those of the play so far', () => {
    const names = ['stars.text', 'beatmap.stars', 'beatmap.stars.text'];
    const widgets = { stars: 0 } as unknown as WidgetFrame;
    const known = { difficulty: { starRating: 6.789 } } as unknown as WidgetSources;
    const values = read(names, { widgets, widgetSources: known });
    expect(names.map((name) => values.get(name))).toEqual(['0.00', 6.789, '6.78']);
    const unknown = { difficulty: null } as unknown as WidgetSources;
    const without = read(names, { widgets, widgetSources: unknown });
    expect(names.map((name) => without.get(name))).toEqual(['0.00', null, null]);
  });

  it('gives the star colour of the rating as it is written, rounded down to two decimals', () => {
    const colour = (stars: number) =>
      read(['stars.colour'], { widgets: { stars } as unknown as WidgetFrame }).get('stars.colour');
    // 4.996 is written 4.99: the colour of 4.99, not of 5.00.
    expect(colour(4.996)).toEqual(colour(4.99));
    expect(colour(4.996)).not.toEqual(colour(5));
    expect(read(['stars.colour']).get('stars.colour')).toBeNull();
  });

  it('gives the colour osu!lazer gives each star rating, from its stops and between them', () => {
    const colour = (stars: number) =>
      read(['stars.colour'], { widgets: { stars } as unknown as WidgetFrame }).get('stars.colour');
    // The stops of lazer's `OsuColour.ForStarDifficulty`; 2.9 is halfway from 2.5 to 3.3, each
    // channel rounded. Grey below 0.1, black from 9 on.
    const expected: readonly (readonly [number, string])[] = [
      [0.05, '#aaaaaa'],
      [0.1, '#4290fb'],
      [1.25, '#4fc0ff'],
      [2.0, '#4fffd5'],
      [2.5, '#7cff4f'],
      [2.9, '#b9f856'],
      [3.3, '#f6f05c'],
      [4.2, '#ff8068'],
      [4.9, '#ff4e6f'],
      [5.8, '#c645b8'],
      [6.7, '#6563de'],
      [7.7, '#18158e'],
      [9.0, '#000000'],
      [10, '#000000'],
    ];
    for (const [stars, hex] of expected) {
      expect(colour(stars), String(stars)).toEqual(colourOfHex(hex));
    }
  });

  it('writes the stars as osu! shows them, from the same rounded rating as the colour', () => {
    const text = (stars: number) =>
      read(['stars.text'], { widgets: { stars } as unknown as WidgetFrame }).get('stars.text');
    expect(text(5.999)).toBe('5.99');
    expect(text(4.35)).toBe('4.35');
    expect(text(-1)).toBe('0.00');
    expect(read(['stars.text']).get('stars.text')).toBeNull();
  });

  it('lists the strains of the beatmap smoothed, nothing without the calculation', () => {
    const strains = {
      sectionMs: 400,
      startTime: 0,
      skills: { aim: [0, 4, 0], speed: [0, 0, 0], reading: [0, 0, 0] },
    };
    const widgetSources = (difficulty: unknown) =>
      ({ clockRate: 1, difficulty }) as unknown as WidgetSources;
    const list = read(['strains'], { widgetSources: widgetSources({ strains }) }).get('strains');
    // Smoothed 1, 2, 1: the middle is the highest.
    expect(list).toEqual([
      { x: 1 / 6, aim: 0.5, speed: 0, reading: 0, total: 0.5, readingPart: 0 },
      { x: 0.5, aim: 1, speed: 0, reading: 0, total: 1, readingPart: 0 },
      { x: 5 / 6, aim: 0.5, speed: 0, reading: 0, total: 0.5, readingPart: 0 },
    ]);
    expect(read(['strains'], { widgetSources: widgetSources(null) }).get('strains')).toBeNull();
    expect(read(['strains']).get('strains')).toBeNull();
  });

  it('lists the mods of the play, without Classic on a stable play', () => {
    const mods = [{ acronym: 'HD' }, { acronym: 'CL' }, { acronym: 'DT' }];
    const list = (client: string) =>
      read(['play.modList'], {
        widgetSources: { clockRate: 1, client, mods } as unknown as WidgetSources,
      }).get('play.modList');
    expect(list('stable')).toEqual([{ acronym: 'HD' }, { acronym: 'DT' }]);
    expect(list('lazer')).toEqual([{ acronym: 'HD' }, { acronym: 'DT' }, { acronym: 'CL' }]);
    expect(read(['play.modList']).get('play.modList')).toBeNull();
    const many = Array.from({ length: 40 }, (_, at) => ({ acronym: `M${at}` }));
    const capped = read(['play.modList'], {
      widgetSources: { clockRate: 1, client: 'lazer', mods: many } as unknown as WidgetSources,
    }).get('play.modList') as unknown[];
    expect(capped).toHaveLength(32);
  });

  it('gives the rate the play’s speed mod normally runs at: 1.5, 0.75, or 1 without one', () => {
    const normal = (mods: { acronym: string; settings?: Record<string, number> }[]) =>
      read(['rate.normal'], {
        widgetSources: { clockRate: 1, client: 'lazer', mods } as unknown as WidgetSources,
      }).get('rate.normal');
    expect(normal([{ acronym: 'HD' }, { acronym: 'DT' }])).toBe(1.5);
    expect(normal([{ acronym: 'DT', settings: { speed_change: 1.3 } }])).toBe(1.5);
    expect(normal([{ acronym: 'HT' }])).toBe(0.75);
    expect(normal([{ acronym: 'HD' }])).toBe(1);
    expect(read(['rate.normal']).get('rate.normal')).toBeNull();
  });

  it('gives the grade colour, the order and filter of the leaderboards and the countdown opacity', () => {
    const colour = (grade: string) =>
      read(['grade.colour'], { widgets: { grade } as unknown as WidgetFrame }).get('grade.colour');
    // The silver and the gold SS differ though both show as `SS`.
    expect(colour('XH')).not.toEqual(colour('X'));
    expect(colour('SH')).not.toEqual(colour('S'));
    expect(colour('XH')).toMatchObject({ kind: 'colour', r: 0xd5, g: 0xdb, b: 0xe6 });
    expect(read(['grade.colour']).get('grade.colour')).toBeNull();
    const board = { rows: [], liveRank: 1 };
    const order = (source: unknown) =>
      read(['leaderboard.order'], {
        widgets: { board: () => board } as unknown as WidgetFrame,
        widgetSources: { clockRate: 1, boards: () => source } as unknown as WidgetSources,
      }).get('leaderboard.order');
    expect(order({ order: 'score' })).toBe('score');
    expect(order(null)).toBe('pp');
    expect(read(['leaderboard.order']).get('leaderboard.order')).toBeNull();
    const filter = (source: unknown) =>
      read(['leaderboard.filter'], {
        widgets: { board: () => board } as unknown as WidgetFrame,
        widgetSources: { clockRate: 1, boards: () => source } as unknown as WidgetSources,
      }).get('leaderboard.filter');
    expect(filter({ order: 'score', filter: 'HRDT, NM' })).toBe('HRDT, NM');
    // A leaderboard without a filter (the global one) names none; without a leaderboard, no value.
    expect(filter({ order: 'score' })).toBe('');
    expect(read(['leaderboard.filter']).get('leaderboard.filter')).toBeNull();
    expect(read(['countdown.opacity']).get('countdown.opacity')).toBe(1);
    expect(read(['countdown.opacity'], { countdown: null }).get('countdown.opacity')).toBeNull();
  });

  it('gives the rows of the leaderboard their grade colour, accuracy text and mods without Classic', () => {
    const row = {
      rank: 1,
      username: 'a',
      userId: null,
      pp: 1,
      score: 2,
      accuracy: 0.98765,
      maxCombo: 3,
      misses: 0,
      mods: ['HD', 'CL'],
      grade: 'SH',
      live: false,
    };
    const rows = read(['leaderboard.rows'], {
      widgets: { board: () => ({ rows: [row], liveRank: 1 }) } as unknown as WidgetFrame,
      widgetSources: { clockRate: 1 } as unknown as WidgetSources,
    }).get('leaderboard.rows') as Record<string, Value>[];
    expect(rows[0]).toMatchObject({
      mods: 'HD',
      grade: 'S',
      'accuracy.text': '98.76',
      'grade.colour': { kind: 'colour', r: 0xd5, g: 0xdb, b: 0xe6 },
      rank: 1,
      'rank.text': '1',
    });
    // The live row whose place is not known has no rank and a dash for its text.
    const unknown = read(['leaderboard.rows', 'leaderboard.liveRank'], {
      widgets: {
        board: () => ({ rows: [{ ...row, rank: null, live: true }], liveRank: null }),
      } as unknown as WidgetFrame,
      widgetSources: { clockRate: 1 } as unknown as WidgetSources,
    });
    expect((unknown.get('leaderboard.rows') as Record<string, Value>[])[0]).toMatchObject({
      rank: null,
      'rank.text': '—',
    });
    expect(unknown.get('leaderboard.liveRank')).toBeNull();
    const long = Array.from({ length: 150 }, () => row);
    const capped = read(['leaderboard.rows'], {
      widgets: { board: () => ({ rows: long, liveRank: 1 }) } as unknown as WidgetFrame,
      widgetSources: { clockRate: 1 } as unknown as WidgetSources,
    }).get('leaderboard.rows') as unknown[];
    expect(capped).toHaveLength(101);
  });

  it('gives no value, false or 0 for what is not there to read', () => {
    const values = read([
      'inBreak',
      'kiai',
      'beat.phase',
      'beat.index',
      'beat.length',
      'beat.inMeasure',
      'beat.bpm',
      'count.sliderBreak',
      'beatmap.cs',
      'beatmap.ar',
      'beatmap.od',
      'beatmap.hp',
      'beatmap.length',
      'beatmap.maxCombo',
      'beatmap.background',
      'player.avatar',
    ]);
    expect(values.get('inBreak')).toBe(false);
    expect(values.get('kiai')).toBe(false);
    expect(values.get('count.sliderBreak')).toBe(0);
    for (const name of [...values.keys()]) {
      if (!['inBreak', 'kiai', 'count.sliderBreak'].includes(name)) {
        expect(values.get(name), name).toBeNull();
      }
    }
  });

  describe('of the beatmap', () => {
    const beatmap = new PackBeatmap(
      processBeatmap(
        parseBeatmap(
          osuFile({
            difficulty: { HPDrainRate: 5, CircleSize: 4, OverallDifficulty: 8, ApproachRate: 9 },
            timingPoints: ['1000,500,4,1,0,100,1,0', '11000,400,3,1,0,100,1,1'],
            events: ['2,6000,8000'],
            hitObjects: ['256,192,1500,1,0', '256,192,20000,1,0'],
          }),
          'stable',
        ),
      ),
    );
    const readAt = (names: string[], time: number, rate = 1, background = false) => {
      const into = new Map<string, Value>();
      const state = { ...STATE, keyHistory: { ...STATE.keyHistory!, clockRate: rate } };
      readPackValues(into, names, state as HudState, WINDOWS, time, null, beatmap, background);
      return into;
    };

    it('reads the beat, kiai and the break at a time', () => {
      const names = [
        'beat.index',
        'beat.phase',
        'beat.length',
        'beat.inMeasure',
        'kiai',
        'inBreak',
      ];
      expect([...readAt(names, 1750)]).toEqual([
        ['beat.index', 1],
        ['beat.phase', 0.5],
        ['beat.length', 500],
        ['beat.inMeasure', 1],
        ['kiai', false],
        ['inBreak', false],
      ]);
      const later = readAt(names, 11200);
      expect(later.get('beat.index')).toBe(0);
      expect(later.get('kiai')).toBe(true);
      expect(later.get('beat.length')).toBeCloseTo(400, 9);
      expect(readAt(['inBreak'], 7000).get('inBreak')).toBe(true);
      expect(
        readAt(['beat.index', 'beat.phase', 'beat.inMeasure'], 500).get('beat.phase'),
      ).toBeNull();
    });

    it('applies the clock rate to the beat length and the tempo only', () => {
      const fast = readAt(['beat.length', 'beat.bpm', 'beat.phase', 'beat.index'], 1750, 1.5);
      expect(fast.get('beat.length')).toBeCloseTo(500 / 1.5, 9);
      expect(fast.get('beat.bpm')).toBe(180);
      expect(fast.get('beat.phase')).toBe(0.5);
      expect(fast.get('beat.index')).toBe(1);
    });

    it('reads the settings, the length and the combo of the beatmap', () => {
      const values = readAt(
        [
          'beatmap.cs',
          'beatmap.ar',
          'beatmap.od',
          'beatmap.hp',
          'beatmap.length',
          'beatmap.maxCombo',
        ],
        0,
        2,
      );
      expect([...values]).toEqual([
        ['beatmap.cs', 4],
        ['beatmap.ar', 11],
        ['beatmap.od', expect.closeTo(64 / 6, 9)],
        ['beatmap.hp', 5],
        ['beatmap.length', 9250],
        ['beatmap.maxCombo', 2],
      ]);
    });

    it('gives the background as a picture only when the beatmap has one', () => {
      expect(readAt(['beatmap.background'], 0).get('beatmap.background')).toBeNull();
      expect(readAt(['beatmap.background'], 0, 1, true).get('beatmap.background')).toEqual({
        kind: 'image',
        source: 'beatmap',
        id: 'background',
      });
    });

    it('reads the slider breaks so far from the history of the play', () => {
      const into = new Map<string, Value>();
      const play = {
        clockRate: 1,
        failTime: null,
        valueAt: (name: string, time: number) =>
          name === 'count.sliderBreak' && time >= 500 ? 2 : 0,
      } as unknown as PackPlayData;
      readPackValues(into, ['count.sliderBreak'], STATE, WINDOWS, 400, play);
      expect(into.get('count.sliderBreak')).toBe(0);
      readPackValues(into, ['count.sliderBreak'], STATE, WINDOWS, 600, play);
      expect(into.get('count.sliderBreak')).toBe(2);
    });
  });

  it('is empty after each read, and leaves out a name that is not in the catalogue', () => {
    const into = new Map<string, Value>([['old', 1]]);
    readPackValues(into, ['hp', 'constructor', '__proto__'], STATE, WINDOWS, 0, null);
    expect([...into.keys()]).toEqual(['hp']);
  });
});

describe('the parameters and the theme of a pack', () => {
  const manifest = {
    params: [
      { key: 'size', kind: 'number', label: 'S', default: 40, min: 1, max: 99, step: 1 },
      { key: 'tone', kind: 'colour', label: 'T', default: 'accent' },
      { key: 'fixed', kind: 'colour', label: 'F', default: '#102030' },
      { key: 'on', kind: 'boolean', label: 'O', default: true },
      { key: 'shape', kind: 'enum', label: 'E', default: 'circle', choices: [] },
      {
        key: 'face',
        kind: 'image',
        label: 'I',
        default: 'frame',
        choices: ['frame'],
      },
      { key: 'photo', kind: 'asset', label: 'P', default: '', types: ['png', 'gif'] },
      { key: 'type', kind: 'font', label: 'Y', default: 'body' },
    ],
    assets: { frame: { file: 'images/frame.png' } },
  } as unknown as StylePackManifest;

  it('turns options into values, with theme roles resolved and a picture by where it is from', () => {
    const values = paramValues(
      manifest,
      { size: 55, tone: 'muted', photo: 'a'.repeat(64), on: false },
      CLASSIC_THEME,
    );
    expect(values.get('size')).toBe(55);
    expect(values.get('on')).toBe(false);
    expect(values.get('shape')).toBe('circle');
    expect(values.get('type')).toBe('body');
    expect(values.get('tone')).toMatchObject({ kind: 'colour', r: 0xa9, g: 0xb1, b: 0xc2 });
    expect(values.get('fixed')).toMatchObject({ r: 0x10, g: 0x20, b: 0x30 });
    expect(values.get('photo')).toEqual({ kind: 'image', source: 'library', id: 'a'.repeat(64) });
    expect(values.get('face')).toEqual({ kind: 'image', source: 'pack', id: 'frame' });
    // An asset parameter that has no file chosen is no picture, so nothing is drawn.
    expect(paramValues(manifest, {}, CLASSIC_THEME).get('photo')).toBeNull();
    expect(paramValues(manifest, { photo: '' }, CLASSIC_THEME).get('photo')).toBeNull();
  });

  it('resolves the surface role to the colour of the theme’s plates, with its opacity', () => {
    const surface = paramValues(manifest, { tone: 'surface' }, CLASSIC_THEME).get('tone');
    expect(surface).toEqual(themeValues(CLASSIC_THEME).get('theme.surface'));
  });

  it('follows the theme: another theme gives other colours, the font roles stand for themselves', () => {
    const classic = themeValues(CLASSIC_THEME);
    const director = themeValues(classicThemeWithAccent('#ff0000'));
    expect(classic.get('theme.accent')).not.toEqual(director.get('theme.accent'));
    expect(classic.get('theme.body')).toBe('body');
    expect(classic.get('theme.surface')).toMatchObject({ a: CLASSIC_THEME.colours.surfaceAlpha });
    // The solid surface has no opacity; the opacity is a number of its own.
    expect(classic.get('theme.surfaceSolid')).toMatchObject({ a: 1 });
    expect(classic.get('theme.surfaceAlpha')).toBe(CLASSIC_THEME.colours.surfaceAlpha);
    expect([...classic.keys()]).toHaveLength(28);
  });

  it("gives how the theme draws plates and labels: the plate, the text's shadow and label style", () => {
    const classic = themeValues(CLASSIC_THEME);
    expect(classic.get('theme.plate')).toBe('solid');
    expect(classic.get('theme.shadow')).toBe(CLASSIC_THEME.text.shadow);
    expect(classic.get('theme.letterSpacing')).toBe(0);
    expect(classic.get('theme.uppercase')).toBe(false);
    const flat = themeValues({
      ...CLASSIC_THEME,
      plate: 'outline',
      text: { shadow: 0, letterSpacing: 0.08, uppercaseLabels: true },
    });
    expect(flat.get('theme.plate')).toBe('outline');
    expect(flat.get('theme.shadow')).toBe(0);
    expect(flat.get('theme.letterSpacing')).toBe(0.08);
    expect(flat.get('theme.uppercase')).toBe(true);
  });
});
