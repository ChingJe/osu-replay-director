import { describe, expect, it } from 'vitest';
import { comboBreaksOf } from '../src/game/combo-breaks.ts';
import type { GameEvent } from '../src/game/types.ts';
import { PackBeatmap } from '../src/style-packs/run/beatmap-facts.ts';
import { buildPackPlayData } from '../src/style-packs/run/play-data.ts';
import type { KeyRecord } from '../src/hud/key-record.ts';
import type { PlayRecord } from '../src/hud/play-record.ts';
import type { AppliedMod } from '../src/mods.ts';
import { makeMap } from './game-helpers.ts';

/** 120 BPM in 4/4 from 1000, then 150 BPM in 3/4 with kiai from 11000. */
const TIMING = ['1000,500,4,1,0,100,1,0', '11000,400,3,1,0,100,1,1'];
const OBJECTS = ['256,192,1500,1,0', '256,192,20000,1,0'];

function facts(
  extra: Parameters<typeof makeMap>[0] = { hitObjects: OBJECTS },
  mods: readonly AppliedMod[] = [],
): PackBeatmap {
  return new PackBeatmap(makeMap({ timingPoints: TIMING, ...extra }, mods));
}

describe('the beat of a beatmap', () => {
  it('counts beats from the red line in effect, with the phase and the measure', () => {
    const beat = facts();
    expect(beat.beatAt(1000, 1)).toMatchObject({ index: 0, phase: 0, inMeasure: 0 });
    expect(beat.beatAt(1750, 1)).toMatchObject({ index: 1, phase: 0.5, inMeasure: 1 });
    expect(beat.beatAt(3000, 1)).toMatchObject({ index: 4, phase: 0, inMeasure: 0 });
    expect(beat.beatAt(3200, 1)!.inMeasure).toBe(0);
    expect(beat.beatAt(3500, 1)).toMatchObject({ index: 5, inMeasure: 1 });
  });

  it('starts again at a tempo change, with the new tempo and meter', () => {
    const beat = facts();
    expect(beat.beatAt(10999, 1).index).toBe(19);
    expect(beat.beatAt(11000, 1)).toMatchObject({ index: 0, phase: 0, inMeasure: 0 });
    expect(beat.beatAt(11000 + 400 * 4 + 100, 1)).toMatchObject({ index: 4, inMeasure: 1 });
    expect(beat.beatAt(11200, 1).phase).toBeCloseTo(0.5, 9);
    expect(beat.beatAt(11000, 1).length).toBeCloseTo(400, 9);
    expect(beat.beatAt(1000, 1).length).toBeCloseTo(500, 9);
  });

  it('has no beat before the first red line, but still a beat length', () => {
    const beat = facts();
    expect(beat.beatAt(999, 1)).toEqual({
      index: null,
      phase: null,
      inMeasure: null,
      length: 500,
      bpm: 120,
    });
  });

  it('is exactly on the beat at a time that is a whole number of beats on', () => {
    const beat = new PackBeatmap(
      makeMap({ timingPoints: ['0,333.333333333333,4,1,0,100,1,0'], hitObjects: OBJECTS }),
    );
    for (let n = 0; n < 40; n++) {
      const at = beat.beatAt(n * 333.333333333333, 1);
      expect(at.index).toBe(n);
      expect(at.phase).toBeLessThan(0.001);
    }
  });

  it('runs on the beatmap clock, and gives the beat length as heard', () => {
    const beat = facts();
    const fast = beat.beatAt(1250, 1.5);
    // The phase follows the beatmap time, whatever the speed.
    expect(fast).toMatchObject({ index: 0, phase: 0.5 });
    expect(fast.length).toBeCloseTo(500 / 1.5, 9);
    expect(beat.beatAt(1250, 0.75).length).toBeCloseTo(500 / 0.75, 9);
  });

  it('gives the tempo as heard exactly as the beatmap times the rate', () => {
    // What the tempo was before it became `beat.bpm`: (60000 / beat length) * rate, the beat
    // length being that of the red line in effect.
    const old = (beatLength: number, rate: number) => (60_000 / beatLength) * rate;
    const beat = facts();
    for (const rate of [1, 1.5, 0.75]) {
      expect(beat.beatAt(1000, rate).bpm).toBe(old(500, rate));
      expect(beat.beatAt(10999, rate).bpm).toBe(old(500, rate));
      expect(beat.beatAt(11000, rate).bpm).toBe(old(400, rate));
      expect(beat.beatAt(30000, rate).bpm).toBe(old(400, rate));
      // Before the first red line the first one's tempo is given.
      expect(beat.beatAt(0, rate).bpm).toBe(old(500, rate));
    }
    expect(beat.beatAt(11000, 1).bpm).toBe(150);
    expect(beat.beatAt(1000, 1.5).bpm).toBe(180);
    expect(beat.beatAt(1000, 0.75).bpm).toBe(90);
  });

  it('gives the default tempo for a beatmap without timing points', () => {
    const none = new PackBeatmap(makeMap({ timingPoints: [], hitObjects: OBJECTS }));
    // The default beat is 1000 ms long.
    expect(none.beatAt(5000, 1)).toMatchObject({ index: null, length: 1000, bpm: 60 });
    expect(none.beatAt(5000, 1.5).bpm).toBe((60_000 / 1000) * 1.5);
  });

  it('is the same when asked in any order', () => {
    const beat = facts();
    const times = [5000, 100, 12000, 1000, 12000, 700, 5000];
    const first = times.map((time) => beat.beatAt(time, 1));
    expect(times.map((time) => beat.beatAt(time, 1))).toEqual(first);
    expect(beat.beatAt(5000, 1)).toEqual(first[0]);
  });
});

describe('kiai and breaks', () => {
  const map = {
    hitObjects: OBJECTS,
    events: ['2,5000,5400', '2,6000,8000', '2,9000,12000'],
  };

  it('is kiai where the line in effect says so', () => {
    const beat = facts(map);
    expect(beat.kiaiAt(500)).toBe(false);
    expect(beat.kiaiAt(10999)).toBe(false);
    expect(beat.kiaiAt(11000)).toBe(true);
    expect(beat.kiaiAt(30000)).toBe(true);
  });

  it('is in a break from its start up to its end, and short gaps are not breaks', () => {
    const beat = facts(map);
    expect(beat.breaks).toEqual([
      { startTime: 6000, endTime: 8000 },
      { startTime: 9000, endTime: 12000 },
    ]);
    expect(beat.inBreakAt(5999)).toBe(false);
    expect(beat.inBreakAt(6000)).toBe(true);
    expect(beat.inBreakAt(7999)).toBe(true);
    expect(beat.inBreakAt(8000)).toBe(false);
    expect(beat.inBreakAt(5200)).toBe(false);
    expect(beat.inBreakAt(11999)).toBe(true);
  });
});

describe('the settings of a beatmap under mods', () => {
  const plain = { hp: 5, cs: 4, od: 8, ar: 9, hitObjects: OBJECTS };

  it('gives the file settings without mods', () => {
    expect(facts(plain).settings(1)).toEqual({ cs: 4, ar: 9, od: 8, hp: 5 });
  });

  it('applies Hard Rock and Easy', () => {
    const hard = facts(plain, [{ acronym: 'HR' }]).settings(1);
    expect(hard.cs).toBeCloseTo(5.2, 5);
    expect(hard.ar).toBe(10);
    expect(hard.od).toBeCloseTo(10, 5);
    expect(hard.hp).toBeCloseTo(7, 5);
    const easy = facts(plain, [{ acronym: 'EZ' }]).settings(1);
    expect(easy.cs).toBeCloseTo(2, 5);
    expect(easy.ar).toBeCloseTo(4.5, 5);
    expect(easy.od).toBeCloseTo(4, 5);
    expect(easy.hp).toBeCloseTo(2.5, 5);
  });

  it('gives the approach rate and overall difficulty the speed makes of them', () => {
    // AR 9 has a preempt of 600 ms and OD 8 a 300 window of 32 ms; the speed divides both.
    const fast = facts(plain).settings(1.5);
    expect(fast.ar).toBeCloseTo(5 + (1200 - 400) / 150, 9);
    expect(fast.od).toBeCloseTo((80 - 32 / 1.5) / 6, 9);
    expect(fast.cs).toBe(4);
    expect(fast.hp).toBe(5);
    const slow = facts(plain).settings(0.75);
    expect(slow.ar).toBeCloseTo(5 + (1200 - 800) / 150, 9);
    expect(slow.od).toBeCloseTo((80 - 32 / 0.75) / 6, 9);
    // With mods that change the settings too: HR first, then the speed.
    const hard = facts(plain, [{ acronym: 'HR' }]).settings(1.5);
    expect(hard.cs).toBeCloseTo(5.2, 5);
    expect(hard.ar).toBeGreaterThan(10.2);
    const easy = facts(plain, [{ acronym: 'EZ' }]).settings(0.75);
    expect(easy.ar).toBeLessThan(slow.ar);
    expect(easy.od).toBeLessThan(slow.od);
  });

  it('measures the length in real time', () => {
    const beat = facts(plain, [{ acronym: 'DT' }]);
    expect(beat.lengthMs(1)).toBe(18500);
    expect(beat.lengthMs(1.5)).toBeCloseTo(18500 / 1.5, 9);
  });

  it('knows the combo of a full combo', () => {
    expect(facts(plain).maxCombo).toBe(2);
  });
});

const judged = (time: number, objectIndex: number, result: 0 | 300): GameEvent =>
  ({ type: 'judgement', time, objectIndex, objectKind: 'circle', result }) as unknown as GameEvent;
const point = (time: number, objectIndex: number, result: 0 | 300): GameEvent =>
  ({ type: 'sliderPoint', time, objectIndex, result }) as unknown as GameEvent;
const comboBreak = (time: number, combo: number): GameEvent => ({
  type: 'comboBreak',
  time,
  combo,
});

describe('slider breaks', () => {
  it('are told from the combo breaks a missed object caused', () => {
    const events = [
      judged(1000, 0, 300),
      point(2000, 1, 0),
      comboBreak(2000, 12),
      judged(3000, 2, 0),
      comboBreak(3000, 3),
      point(4000, 3, 0),
      comboBreak(4000, 7),
    ];
    const breaks = comboBreaksOf(events);
    expect(breaks.map((info) => [info.time, info.combo, info.byMiss])).toEqual([
      [2000, 12, true],
      [3000, 3, true],
      [4000, 7, true],
    ]);
  });

  it('are found by their time and the object before them', () => {
    const events = [
      judged(1000, 0, 300),
      { type: 'sliderPoint', time: 2000, objectIndex: 1, result: 300 } as unknown as GameEvent,
      comboBreak(2500, 12),
    ];
    expect(comboBreaksOf(events)).toEqual([
      { order: 2, time: 2500, combo: 12, objectIndex: 1, byMiss: false },
    ]);
  });
});

describe('slider breaks under the rules of lazer', () => {
  const tick = (time: number, result: string): GameEvent =>
    ({ type: 'sliderPoint', time, objectIndex: 1, result }) as unknown as GameEvent;

  it('counts a missed large tick, and a missed tail under strict tracking, as slider breaks', () => {
    const events = [
      tick(2000, 'largeTickMiss'),
      comboBreak(2000, 9),
      tick(3000, 'largeTickMiss'),
      comboBreak(3000, 4),
    ];
    expect(comboBreaksOf(events).map((info) => info.byMiss)).toEqual([false, false]);
  });

  it('counts nothing for a missed tail that ignores the miss, which keeps the combo', () => {
    expect(comboBreaksOf([tick(2000, 'ignoreMiss')])).toEqual([]);
  });

  it('is a miss, not a slider break, when the head is judged a miss at the break', () => {
    const events = [judged(2000, 1, 0), comboBreak(2000, 9)];
    expect(comboBreaksOf(events).map((info) => info.byMiss)).toEqual([true]);
  });
});

describe('the play history of a pack', () => {
  const record = {
    clockRate: 1,
    hits: [],
    counts: [],
    combos: [],
    health: [],
    scores: [],
    accuracy: [],
    initialHealth: 1,
    initialAccuracy: 1,
  } as unknown as PlayRecord;
  const keys = { presses: [[], []], other: [[], []], labels: ['K1', 'K2'] } as unknown as KeyRecord;
  const beatmap = facts({
    hitObjects: OBJECTS,
    events: ['2,6000,8000', '2,9000,9300'],
  });

  it('has the slider breaks as events and as a running count that stops at the fail', () => {
    const events = [
      judged(1000, 0, 300),
      { type: 'sliderPoint', time: 2000, objectIndex: 1, result: 300 } as unknown as GameEvent,
      comboBreak(2500, 12),
      comboBreak(4000, 2),
      comboBreak(5000, 5),
      { type: 'failed', time: 4500 } as unknown as GameEvent,
    ];
    const data = buildPackPlayData({ record, keys, beatmap, events });
    expect(data.valueAt('count.sliderBreak', 2499)).toBe(0);
    expect(data.valueAt('count.sliderBreak', 2500)).toBe(1);
    expect(data.valueAt('count.sliderBreak', 4000)).toBe(2);
    expect(data.valueAt('count.sliderBreak', 9000)).toBe(2);
    expect(data.lastEvent('sliderBreak', 3000)).toEqual({ time: 2500, data: {} });
    expect(data.lastEvent('sliderBreak', 4400)).toEqual({ time: 4000, data: {} });
    expect(data.lastEvent('sliderBreak', 9000)).toEqual({ time: 4000, data: {} });
  });

  it('has the break events at the ends of the breaks that count', () => {
    const data = buildPackPlayData({ record, keys, beatmap, events: [] });
    expect(data.lastEvent('break.start', 5999)).toBeNull();
    expect(data.lastEvent('break.start', 6500)).toEqual({ time: 6000, data: {} });
    expect(data.lastEvent('break.end', 7999)).toBeNull();
    expect(data.lastEvent('break.end', 8000)).toEqual({ time: 8000, data: {} });
    expect(data.lastEvent('break.start', 20000)).toEqual({ time: 6000, data: {} });
    expect(data.since('break.start', 6500 + 0)).toBe(500);
  });
});
