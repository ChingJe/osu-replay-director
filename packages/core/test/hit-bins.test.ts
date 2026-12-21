/**
 * The distribution of the hit errors (`hitBinsAt`, `recordHitBins`): where its 21 bins are and
 * which window each one is in, how many hits each has at a time, how high it stands against the
 * highest, how freshly the newest hit landed, and the unit of its offsets in each client.
 */
import { describe, expect, it } from 'vitest';
import { createGame } from '../src/game/game.ts';
import type { GameFrame } from '../src/game/types.ts';
import { HIT_ERROR_BINS, hitBinsAt, recordHitBins } from '../src/hud/hit-bins.ts';
import type { HitBinWindows } from '../src/hud/hit-bins.ts';
import { recentHits } from '../src/hud/hud-values.ts';
import { recordPlay } from '../src/hud/play-record.ts';
import { createRules } from '../src/rules/create.ts';
import type { AppliedMod } from '../src/mods.ts';
import type { RulesClient } from '../src/types.ts';
import { makeMap } from './game-helpers.ts';
import type { MapOptions } from './game-helpers.ts';
import { applied, dt } from './mods.ts';

function frame(time: number, held = false): GameFrame {
  return { time, position: { x: 100, y: 100 }, keys: held ? ['left'] : [] };
}

/** Taps at each time: down there, up 10 ms later. */
function taps(...times: number[]): GameFrame[] {
  return times.flatMap((time) => [frame(time, true), frame(time + 10)]);
}

/** Circles at (100, 100), one a second from 1000. */
function circles(count: number): MapOptions {
  return { hitObjects: Array.from({ length: count }, (_, i) => `100,100,${1000 + i * 1000},1,0`) };
}

function play(
  map: MapOptions,
  frames: GameFrame[],
  client: RulesClient = 'stable',
  mods: AppliedMod[] = applied(),
) {
  const rules = createRules({ client, mods });
  const game = createGame(makeMap(map, rules.mods), { rules, cursor: { x: 100, y: 100 } });
  const { events, record } = recordPlay(game, frames);
  return { game, record, events };
}

/** The windows a play of `map` under `mods` has, as the engine gives them. */
function windowsOf(map: MapOptions, client: RulesClient, mods: AppliedMod[]): HitBinWindows {
  return play(map, [], client, mods).game.hitWindows;
}

const BINS = Array.from({ length: HIT_ERROR_BINS }, (_, bin) => bin);

describe('the bins of the hit error', () => {
  it('has 21 bins across minus to plus the 50 window, each as wide as the window’s 21st of twice', () => {
    expect(HIT_ERROR_BINS).toBe(21);
    const windows = { hit300: 32, hit100: 76, hit50: 120 };
    const { places } = recordHitBins([], windows);
    expect(places).toHaveLength(21);
    const width = 240 / 21;
    for (const bin of BINS) {
      expect(places[bin]!.offset, `bin ${bin}`).toBeCloseTo(-120 + (bin + 0.5) * width, 10);
    }
    expect(places[10]!.offset).toBeCloseTo(0, 10);
  });

  it('puts a hit of minus the 50 window, 0 and plus the 50 window in the first, middle and last bin', () => {
    const windows = { hit300: 32, hit100: 76, hit50: 120 };
    const hits = [-120, 0, 120, -119.99, 119.99, -121, 121].map((offset, index) => ({
      time: index * 100,
      offset,
      result: 50 as const,
    }));
    const { binOf } = recordHitBins(hits, windows);
    // A hit past the window is as the edge (it would be a miss, not a hit); this is for safety.
    expect([...binOf]).toEqual([0, 10, 20, 0, 20, 0, 20]);
  });

  it('puts each bin in the window its middle is in, in the windows of the play under EZ, HR and DT', () => {
    const map: MapOptions = { od: 8, ...circles(1) };
    const cases: [string, RulesClient, AppliedMod[]][] = [
      ['no mod', 'stable', applied()],
      ['EZ', 'stable', applied('EZ')],
      ['HR', 'stable', applied('HR')],
      ['DT', 'stable', [dt(1.5)]],
      ['DT in lazer', 'lazer', [dt(1.5)]],
      ['HR in lazer', 'lazer', applied('HR')],
    ];
    for (const [name, client, mods] of cases) {
      const windows = windowsOf(map, client, mods);
      const width = (2 * windows.hit50) / 21;
      const { places } = recordHitBins([], windows);
      for (const bin of BINS) {
        const distance = Math.abs(-windows.hit50 + (bin + 0.5) * width);
        const expected = distance < windows.hit300 ? 300 : distance < windows.hit100 ? 100 : 50;
        expect(places[bin]!.result, `${name}, bin ${bin}`).toBe(expected);
      }
      // The window of a 300 is never empty of bins, nor all of them.
      const results = places.map((place) => place.result);
      expect(results[10], name).toBe(300);
      expect(results[0], name).toBe(50);
      expect(results[20], name).toBe(50);
    }
  });

  it('is 300 for five, 100 for eight and 50 for eight bins at the windows of OD 8, as counted by hand', () => {
    const windows = windowsOf({ od: 8, ...circles(1) }, 'stable', applied());
    expect(windows).toMatchObject({ hit300: 31.5, hit100: 75.5, hit50: 119.5 });
    const results = recordHitBins([], windows).places.map((place) => place.result);
    const row = (from: number, to: number) => results.slice(from, to + 1);
    expect(row(8, 12)).toEqual([300, 300, 300, 300, 300]);
    expect([...row(4, 7), ...row(13, 16)]).toEqual([100, 100, 100, 100, 100, 100, 100, 100]);
    expect([...row(0, 3), ...row(17, 20)]).toEqual([50, 50, 50, 50, 50, 50, 50, 50]);
  });

  it('counts the hits up to a time in their bins, none before the first, 21 bins always', () => {
    const { record } = play(circles(3), taps(990, 2010, 3000));
    for (const time of [0, 989]) {
      const bins = hitBinsAt(record, time);
      expect(bins).toHaveLength(21);
      expect(bins.every((bin) => bin.count === 0 && bin.height === 0 && bin.lit === 0)).toBe(true);
    }
    const total = (time: number) =>
      hitBinsAt(record, time).reduce((sum, bin) => sum + bin.count, 0);
    expect([989, 990, 2009, 2010, 2999, 3000, 1e9].map(total)).toEqual([0, 1, 1, 2, 2, 3, 3]);
    // −10 ms, +10 ms and 0 ms: the bins either side of the middle, and the middle.
    const end = hitBinsAt(record, 1e9);
    expect(end.map((bin) => bin.count).join('')).toBe('000000000' + '111' + '000000000');
  });

  it('is as high as its count over the highest count, which is at least 4', () => {
    // Three hits in one bin: 3 of 4 high. Six: the highest, 1.
    const three = play(circles(3), taps(1000, 2001, 3001)).record;
    expect(hitBinsAt(three, 1e9).find((bin) => bin.count === 3)!.height).toBe(0.75);
    const six = play(circles(6), taps(1000, 2000, 3000, 4000, 5000, 6000)).record;
    const heights = hitBinsAt(six, 1e9).map((bin) => bin.height);
    expect(Math.max(...heights)).toBe(1);
    expect(heights.filter((height) => height > 0)).toHaveLength(1);
    // Six in one (at 0 ms) and two in a later one (at +50 ms): 1 and 2 over 6.
    const mixed = play(circles(8), taps(1000, 2000, 3000, 4000, 5000, 6000, 7050, 8050)).record;
    expect(
      hitBinsAt(mixed, 1e9)
        .map((bin) => bin.height)
        .filter((height) => height > 0),
    ).toEqual([1, 2 / 6]);
  });

  it('lights the bin of the newest hit as it lands and no other, 0 after 350 ms of real time', () => {
    const { record } = play(circles(2), taps(1000, 2040));
    const litAt = (time: number) =>
      hitBinsAt(record, time)
        .map((bin, index) => [index, bin.lit] as const)
        .filter(([, lit]) => lit > 0);
    expect(litAt(999)).toEqual([]);
    const first = litAt(1000);
    expect(first).toHaveLength(1);
    expect(first[0]![1]).toBe(1);
    expect(litAt(1175)).toEqual([[first[0]![0], 0.5]]);
    expect(litAt(1350)).toEqual([]);
    // The second hit's bin takes over, in another bin; the first's goes out.
    const second = litAt(2040);
    expect(second).toHaveLength(1);
    expect(second[0]![0]).not.toBe(first[0]![0]);
    expect(second[0]![1]).toBe(1);
  });

  it('fades in 350 ms of real time at the clock rate of the play: 525 ms of beatmap time at DT', () => {
    const { record } = play(circles(1), taps(1000), 'stable', [dt(1.5)]);
    const lit = (time: number) => Math.max(...hitBinsAt(record, time).map((bin) => bin.lit));
    expect(lit(1000)).toBe(1);
    expect(lit(1000 + 262.5)).toBeCloseTo(0.5, 10);
    expect(lit(1000 + 525)).toBe(0);
    expect(lit(1000 + 5000)).toBe(0);
  });

  it('measures offsets and edges in beatmap ms of the play’s own windows, whatever the client and the speed', () => {
    const map = circles(2);
    const cases: [string, RulesClient, AppliedMod[]][] = [
      ['stable DT', 'stable', [dt(1.5)]],
      ['stable HT', 'stable', [{ acronym: 'HT', settings: { speed_change: 0.75 } }]],
      ['lazer DT 1.5', 'lazer', [dt(1.5)]],
      ['lazer rate 1.3', 'lazer', [dt(1.3)]],
      ['lazer HT', 'lazer', [{ acronym: 'HT', settings: { speed_change: 0.75 } }]],
      ['lazer, no rate mod', 'lazer', applied()],
    ];
    for (const [name, client, mods] of cases) {
      const { game, record, events } = play(map, taps(985, 2015), client, mods);
      // The play's own 50 window, the same quantity `hitWindow.meh` is.
      const meh = game.hitWindows.hit50;
      const width = (2 * meh) / 21;
      record.hitBins.places.forEach((place, bin) => {
        expect(place.offset, `${name} bin ${bin}`).toBeCloseTo(-meh + (bin + 0.5) * width, 8);
      });
      // The offsets the marks show are the engine's own click offsets, beatmap ms at any speed,
      // the ones the bins were counted from.
      const engine = events.flatMap((event) =>
        event.type === 'judgement' && event.hitOffset !== undefined ? [event.hitOffset] : [],
      );
      expect(engine.length, name).toBeGreaterThan(0);
      const marks = recentHits(record, 1e12, 1e13, 1e9).map((hit) => hit.offset);
      expect(marks.reverse(), name).toEqual(engine);
      expect(
        record.hits.map((hit) => hit.offset),
        name,
      ).toEqual(engine);
      // The edges: a hit just inside the window either side is in the outermost bins.
      const edge = recordHitBins(
        [-meh + 0.001, meh - 0.001, 0].map((offset, index) => ({
          time: index,
          offset,
          result: 50 as const,
        })),
        game.hitWindows,
      );
      expect([...edge.binOf], name).toEqual([0, 20, 10]);
      const filled = hitBinsAt(record, 1e9).flatMap((bin, index) => (bin.count > 0 ? [index] : []));
      for (const hit of record.hits) {
        const bin = Math.floor((hit.offset + meh) / width);
        expect(filled, `${name}: the hit at ${hit.offset} ms`).toContain(bin);
      }
    }
    // The hits are the same in both clients at the same speed, so the bins are the same.
    const stable = play(map, taps(985, 2015), 'stable', [dt(1.5)]);
    const lazer = play(map, taps(985, 2015), 'lazer', [dt(1.5)]);
    const filledOf = (record: typeof stable.record) =>
      hitBinsAt(record, 1e9).flatMap((bin, index) => (bin.count > 0 ? [index] : []));
    expect(filledOf(stable.record)).toEqual(filledOf(lazer.record));
  });
});
