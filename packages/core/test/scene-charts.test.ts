/**
 * The figures behind the charts and lists of the scenes. The expected values are written out the
 * way the renderer worked them out before they moved (every step of the arithmetic, in its
 * order), so a change to the order of an operation shows up here, not as a pixel that differs in
 * a card.
 */
import { describe, expect, it } from 'vitest';
import {
  agoText,
  everyMonth,
  judgementItems,
  judgementTotal,
  monthlyPlays,
  niceStep,
  shortNumber,
  strainCurve,
  strainPoints,
  thinnedPoints,
  thisPlayRow,
  topPlaysNow,
} from '../src/scenes/scene-charts.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { shownTopPlays } from '../src/scenes/top-plays-shown.ts';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';

describe('the strain curve', () => {
  it('adds the skills, smooths over three sections and keeps the ends to what they have', () => {
    const curve = strainCurve({
      sectionMs: 400,
      startTime: 0,
      skills: { aim: [1, 2, 3, 4], speed: [1, 1, 1], aimNoSliders: [9, 9, 9, 9] },
    });
    // 2, 3, 4, 4 → means of the sections around each.
    expect(curve).toEqual([5 / 2, 9 / 3, 11 / 3, 4]);
  });

  it('counts reading and flashlight in, and the skills of a newer calculator not at all', () => {
    const strains = (skills: Record<string, number[]>) => ({
      sectionMs: 400,
      startTime: 0,
      skills,
    });
    const base = strainCurve(strains({ aim: [1, 1, 1], speed: [1, 1, 1] }));
    expect(base).toEqual([2, 2, 2]);
    expect(strainCurve(strains({ aim: [1, 1, 1], speed: [1, 1, 1], reading: [1, 1, 1] }))).toEqual([
      3, 3, 3,
    ]);
    expect(strainCurve(strains({ aim: [1, 1, 1], flashlight: [2, 2, 2] }))).toEqual([3, 3, 3]);
    expect(strainCurve(strains({ aim: [1, 1, 1], cognition: [9, 9, 9] }))).toEqual([1, 1, 1]);
  });

  it('gives points along the beatmap as shares of the highest, as the graph draws them', () => {
    const data = sampleSceneData({ online: false, failed: false });
    const curve = strainCurve(data.beatmap.strains!);
    const peak = Math.max(...curve, 1e-9);
    const points = strainPoints(data.beatmap.strains);
    expect(points).toHaveLength(curve.length);
    points.forEach((point, index) => {
      expect(point.x).toBe(index / Math.max(1, curve.length - 1));
      expect(point.value).toBe(curve[index]! / peak);
    });
    expect(Math.max(...points.map((point) => point.value))).toBe(1);
  });

  it('is empty for no strains, and for fewer than two sections', () => {
    expect(strainPoints(null)).toEqual([]);
    expect(strainPoints({ sectionMs: 400, startTime: 0, skills: { aim: [3] } })).toEqual([]);
    expect(strainPoints({ sectionMs: 400, startTime: 0, skills: {} })).toEqual([]);
    expect(strainPoints({ sectionMs: 400, startTime: 0, skills: { aim: [0, 0] } })).toEqual([
      { x: 0, value: 0, aim: 0, speed: 0, reading: 0, flashlight: 0 },
      { x: 1, value: 0, aim: 0, speed: 0, reading: 0, flashlight: 0 },
    ]);
  });
});

describe('thinning the strain curve', () => {
  const point = (index: number, value: number) => ({
    x: index / 99,
    value,
    aim: value,
    speed: 0,
    reading: 0,
    flashlight: 0,
  });
  const curve = Array.from({ length: 100 }, (_, index) => point(index, (index * 37) % 11));

  it('keeps a curve of at most the points it is given as it is', () => {
    expect(thinnedPoints(curve, 100)).toBe(curve);
    expect(thinnedPoints(curve, 150)).toBe(curve);
  });

  it('keeps the ends and the highest point of each stretch, as the points themselves', () => {
    const thin = thinnedPoints(curve, 10);
    expect(thin[0]).toBe(curve[0]);
    expect(thin[thin.length - 1]).toBe(curve[99]);
    // Stretch 4 holds the points 40 to 49: its kept point is the highest of them, the first of equals.
    const stretch = curve.slice(40, 50);
    const best = stretch.reduce((top, next) => (next.value > top.value ? next : top));
    expect(thin).toContain(best);
    // Each point stays where it was along the curve, in order.
    expect(thin.map((kept) => kept.x)).toEqual(
      [...thin.map((kept) => kept.x)].sort((a, b) => a - b),
    );
  });
});

describe('thinning the strain curve at its ends', () => {
  const flat = (index: number, value: number) => ({
    x: index / 99,
    value,
    aim: value,
    speed: 0,
    reading: 0,
    flashlight: 0,
  });

  it.each([[3], [96]])('keeps the highest point when it is in an end stretch (%i)', (peak) => {
    const curve = Array.from({ length: 100 }, (_, index) => flat(index, index === peak ? 1 : 0.2));
    const thin = thinnedPoints(curve, 10);
    expect(thin).toContain(curve[peak]);
    expect(Math.max(...thin.map((kept) => kept.value))).toBe(1);
    expect(thin[0]).toBe(curve[0]);
    expect(thin[thin.length - 1]).toBe(curve[99]);
    expect(thin.length).toBeLessThanOrEqual(12);
    expect(thin.map((kept) => kept.x)).toEqual(
      [...thin.map((kept) => kept.x)].sort((a, b) => a - b),
    );
  });
});

describe('the axis of the plays per month', () => {
  it('rounds the step to 1, 2 or 5 times a power of ten', () => {
    expect(niceStep(0)).toBe(1);
    expect(niceStep(Number.NaN)).toBe(1);
    expect(niceStep(2.5)).toBe(1);
    expect(niceStep(5)).toBe(2);
    expect(niceStep(2400)).toBe(1000);
    expect(niceStep(6000)).toBe(5000);
    expect(niceStep(12_000)).toBe(5000);
    expect(niceStep(30_000)).toBe(20_000);
  });

  it('writes a tick short', () => {
    expect(shortNumber(0)).toBe('0');
    expect(shortNumber(800)).toBe('800');
    expect(shortNumber(1000)).toBe('1k');
    expect(shortNumber(2500)).toBe('2.5k');
  });
});

describe('every month of a chart', () => {
  const list = (...months: [string, number][]) =>
    months.map(([month, count]) => ({ month, count }));

  it('is there from the first with a count to the last, 0 for those without', () => {
    expect(everyMonth(list(['2023-11', 5], ['2024-02', 7]), 600)).toEqual(
      list(['2023-11', 5], ['2023-12', 0], ['2024-01', 0], ['2024-02', 7]),
    );
    expect(everyMonth([], 600)).toEqual([]);
    expect(everyMonth(list(['2024-02', 7]), 600)).toEqual(list(['2024-02', 7]));
  });

  it('is one of the newest, of more than the chart has room for', () => {
    const months = everyMonth(list(['1990-01', 5], ['2024-02', 7]), 3);
    expect(months).toEqual(list(['2023-12', 0], ['2024-01', 0], ['2024-02', 7]));
  });
});

describe('the plays per month', () => {
  const months = [
    { month: '2023-11', count: 100 },
    { month: '2023-12', count: 300 },
    { month: '2024-01', count: 900 },
    { month: '2024-02', count: 900 },
    { month: '2024-03', count: 50 },
  ];

  it('puts each month along the chart and at its share of the top the ticks reach', () => {
    const chart = monthlyPlays(months);
    const peak = 900;
    const step = niceStep(peak);
    const top = Math.ceil((peak * 1.08) / step) * step;
    expect(top).toBe(1000);
    chart.points.forEach((point, index) => {
      expect(point.x).toBe(index / Math.max(1, months.length - 1));
      expect(point.y).toBe(months[index]!.count / top);
      expect(point.count).toBe(months[index]!.count);
    });
    expect(chart.ticks.map((tick) => tick.label)).toEqual(['0', '500', '1k']);
    expect(chart.ticks.map((tick) => tick.y)).toEqual([0, 0.5, 1]);
    expect(chart.peakCount).toBe(900);
  });

  it('puts the top of the axis above the peak by a margin of 8 %', () => {
    // Without the margin the peak of 1000 would sit on the top; with it the next step up is the top.
    const chart = monthlyPlays([
      { month: '2024-01', count: 1000 },
      { month: '2024-02', count: 10 },
    ]);
    expect(chart.ticks.map((tick) => tick.label)).toEqual(['0', '500', '1k', '1.5k']);
    expect(chart.points[0]!.y).toBe(1000 / 1500);
  });

  it('has no more ticks than the limit lets a chart have, whatever the peak', () => {
    for (let exponent = 0; exponent <= 9; exponent++) {
      for (const lead of [1, 1.2, 2, 2.4, 2.6, 5, 7.5, 9.99]) {
        const peak = Math.max(1, Math.round(lead * 10 ** exponent));
        const chart = monthlyPlays([
          { month: '2024-01', count: peak },
          { month: '2024-02', count: 1 },
        ]);
        expect(chart.ticks.length, `peak ${peak}`).toBeLessThanOrEqual(
          STYLE_PACK_LIMITS.sceneTicks,
        );
      }
    }
  });

  it('marks the first of the highest months, and writes months and years as the card does', () => {
    const chart = monthlyPlays(months);
    expect(chart.points.map((point) => point.peak)).toEqual([false, false, true, false, false]);
    expect(chart.points.map((point) => point.month)).toEqual([
      'Nov 2023',
      'Dec 2023',
      'Jan 2024',
      'Feb 2024',
      'Mar 2024',
    ]);
    expect(chart.span).toBe('2023 – 2024');
  });

  it('writes a year under a January, and not every year when there are many', () => {
    expect(monthlyPlays(months).points.map((point) => point.yearLabel)).toEqual([
      null,
      null,
      '2024',
      null,
      null,
    ]);
    // 30 years of Januaries: every fourth year (ceil(30 / 9) = 4) from the first.
    const long = Array.from({ length: 360 }, (_, i) => ({
      month: `${1996 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`,
      count: 10 + (i % 7),
    }));
    const labels = monthlyPlays(long)
      .points.map((point) => point.yearLabel)
      .filter((label) => label !== null);
    expect(labels).toEqual(['1996', '2000', '2004', '2008', '2012', '2016', '2020', '2024']);
  });

  it('is empty for fewer than two months, and counts a quiet player’s peak as 1', () => {
    expect(monthlyPlays([]).points).toEqual([]);
    expect(monthlyPlays([{ month: '2024-01', count: 5 }]).points).toEqual([]);
    const quiet = monthlyPlays([
      { month: '2024-01', count: 0 },
      { month: '2024-02', count: 0 },
    ]);
    expect(quiet.peakCount).toBe(1);
    expect(quiet.points.map((point) => point.peak)).toEqual([false, false]);
  });
});

describe('the judgements', () => {
  it('are four, each with its share, and where a bar of the counts puts it', () => {
    const data = sampleSceneData({ online: false, failed: true });
    const items = judgementItems(data);
    expect(items.map((item) => item.name)).toEqual(['300', '100', '50', 'Miss']);
    expect(items.map((item) => item.kind)).toEqual(['great', 'ok', 'meh', 'miss']);
    expect(items.map((item) => item.count)).toEqual([498, 61, 9, 8]);
    expect(items.map((item) => item.text)).toEqual(['498', '61', '9', '8']);
    const total = 498 + 61 + 9 + 8;
    expect(items[0]!.share).toBe(498 / total);
    expect(items[3]!.share).toBe(8 / total);
    expect(items.map((item) => item.usedBefore)).toEqual([0, 1, 2, 3]);
    expect(items.map((item) => item.countBefore)).toEqual([0, 498, 498 + 61, 498 + 61 + 9]);
    expect(judgementTotal(data)).toBe(total);
  });

  it('skips the judgements with no count in the gaps, and has no shares for no judgements', () => {
    const data = sampleSceneData({ online: false, failed: false });
    const items = judgementItems(data);
    // The sample passes with no 50s and no misses.
    expect(items.map((item) => item.usedBefore)).toEqual([0, 1, 2, 2]);
    const [great = 0, ok = 0] = items.map((item) => item.count);
    expect(items.map((item) => item.countBefore)).toEqual([0, great, great + ok, great + ok]);
    expect(items[3]!.text).toBe('0');
    const empty = {
      ...data,
      play: { ...data.play, counts: { count300: 0, count100: 0, count50: 0, countMiss: 0 } },
    };
    const none = judgementItems(empty);
    expect(judgementTotal(empty)).toBe(0);
    expect(none.every((item) => item.share === 0 && item.countBefore === 0)).toBe(true);
  });
});

describe('the best scores', () => {
  it('writes how long ago a score was set, in the unit that fits', () => {
    const day = 86_400_000;
    expect(agoText(0, 0.5 * day)).toBe('today');
    expect(agoText(0, 5 * day)).toBe('5d ago');
    expect(agoText(0, 30 * day)).toBe('30d ago');
    expect(agoText(0, 31 * day)).toBe('1mo ago');
    expect(agoText(0, 364 * day)).toBe('11mo ago');
    expect(agoText(0, 400 * day)).toBe('1y ago');
  });

  it('never writes a zero unit, and the age only grows, day by day', () => {
    const day = 86_400_000;
    // The 365th day was `0y ago`.
    expect(agoText(0, 365 * day)).toBe('1y ago');
    const rank = (text: string): number => {
      const [, count, unit] = /^(\d+)(d|mo|y) ago$/.exec(text) ?? [];
      return Number(count) * { d: 1, mo: 30.44, y: 365.25 }[unit as 'd' | 'mo' | 'y'];
    };
    let before = 0;
    for (let days = 1; days <= 4000; days++) {
      const text = agoText(0, days * day);
      expect(text, String(days)).not.toMatch(/^0/);
      const age = rank(text);
      expect(age, String(days)).toBeGreaterThanOrEqual(before);
      before = age;
    }
  });

  it('does not write a time after now as today', () => {
    const day = 86_400_000;
    expect(agoText(0, 0)).toBe('today');
    expect(agoText(0, day - 1)).toBe('today');
    expect(agoText(0, day)).toBe('1d ago');
    expect(agoText(1, 0)).toBe('later');
    expect(agoText(5 * day, 0)).toBe('later');
  });

  it('makes a row of a score and of the play, and counts ages from when the website was asked', () => {
    const data = sampleSceneData({ online: true, failed: false });
    const [score] = data.online!.topPlays;
    const [first] = shownTopPlays(data).rows;
    expect({
      grade: first!.grade,
      mods: first!.mods,
      maxCombo: first!.maxCombo,
      accuracy: first!.accuracy,
      pp: first!.pp,
      endedAt: first!.endedAt,
    }).toEqual({
      grade: 'SH',
      mods: ['HD', 'DT'],
      maxCombo: 1200,
      accuracy: 0.9821,
      pp: 642,
      endedAt: score!.endedAt,
    });
    expect(thisPlayRow(data)).toEqual({
      grade: 'SH',
      mods: ['HD', 'DT'],
      maxCombo: 1201,
      accuracy: 0.98714,
      pp: 584.3,
      endedAt: null,
    });
    const newest = Math.max(...data.online!.topPlays.map((s) => s.endedAt));
    expect(topPlaysNow(data)).toBe(data.player.online!.fetchedAt);
    // Without a profile the newest score stands in.
    const bare = { ...data, player: { ...data.player, online: null } };
    expect(topPlaysNow(bare)).toBe(newest);
    // A profile from an older answer does not put a newer score in the future.
    const stale = {
      ...data,
      player: { ...data.player, online: { ...data.player.online!, fetchedAt: newest - 1000 } },
    };
    expect(topPlaysNow(stale)).toBe(newest);
  });

  it('counts the ages of an old play from when the best scores were had, not from the play', () => {
    const day = 86_400_000;
    const data = sampleSceneData({ online: true, failed: false });
    const fetchedAt = data.player.playedAt! + 400 * day;
    const old = {
      ...data,
      player: { ...data.player, online: { ...data.player.online!, fetchedAt } },
      online: {
        ...data.online!,
        topPlays: data.online!.topPlays.map((score, at) => ({
          ...score,
          // Newer than the play, as most of a player's current best scores are.
          endedAt: data.player.playedAt! + (at + 1) * 30 * day,
        })),
      },
    };
    const ages = old.online.topPlays.map((score) => agoText(score.endedAt, topPlaysNow(old)));
    expect(ages).not.toContain('today');
    expect(ages).not.toContain('later');
    expect(ages[0]).toBe('1y ago');
    expect(ages[7]).toBe('5mo ago');
  });

  it('writes no mods as NM', () => {
    const data = sampleSceneData({ online: true, failed: false });
    const bare = { ...data, play: { ...data.play, mods: [] } };
    expect(thisPlayRow(bare).mods).toEqual(['NM']);
    const noMods: SceneData = {
      ...data,
      online: {
        ...data.online!,
        topPlays: [{ ...data.online!.topPlays[0]!, mods: [] }, ...data.online!.topPlays.slice(1)],
      },
    };
    expect(shownTopPlays(noMods).rows[0]!.mods).toEqual(['NM']);
  });
});
