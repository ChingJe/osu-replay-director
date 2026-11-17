/** Lazer's hit policies and Classic's clicks: what a click does to which object. */
import { describe, expect, it } from 'vitest';
import type { AppliedMod } from '../src/mods.ts';
import { judgements, ofType } from './game-helpers.ts';
import { frame, lazerGame, play, results, tap } from './lazer-helpers.ts';
import { applied } from './mods.ts';

/** Classic with only its slider setting (the default note lock off). */
const CLASSIC_SLIDERS: AppliedMod[] = [{ acronym: 'CL', settings: { classic_note_lock: false } }];

describe('the default hit policy', () => {
  it('lets a click through once the earlier object’s time has come, at that very time', () => {
    // OD 8: the 100 window is 75.5 ms. The click at 1000 is on the second
    // circle, at the first one's time: not blocked any more.
    const two = { hitObjects: ['100,100,1000,1,0', '300,100,1050,1,0'] };
    expect(results(play(lazerGame(two), tap(1000, 300, 100)))).toEqual([
      [0, 0],
      [1, 100],
    ]);
    const before = play(lazerGame(two), tap(999, 300, 100));
    expect(ofType(before, 'shake')).toMatchObject([{ objectIndex: 1, reason: 'notelock' }]);
  });
});

describe('shaking a slider head', () => {
  it('shakes a blocked slider head under lazer’s rules (stable never does)', () => {
    // The slider's head is blocked by the circle before it; lazer shakes the head and the slider.
    const map = { hitObjects: ['100,100,1000,1,0', '300,100,1050,2,0,L|400:100,1,100'] };
    const events = play(lazerGame(map), tap(999, 300, 100));
    expect(ofType(events, 'shake')).toMatchObject([{ objectIndex: 1, reason: 'notelock' }]);
  });
});

describe("Classic's note lock", () => {
  it('lets a click on a circle right after an unfinished stacked one do nothing', () => {
    // Stacked 100 ms apart: the first is drawn 3.65 px up and left. The
    // click at (135, 100) is on the second circle only.
    const stacked = { stackLeniency: 0.7, hitObjects: ['100,100,1000,1,0', '100,100,1100,1,0'] };
    const events = play(lazerGame(stacked, applied('CL')), tap(1090, 135, 100));
    expect(ofType(events, 'shake')).toEqual([]);
    expect(judgements(events).filter((event) => event.time === 1090)).toEqual([]);
  });

  it('gives the clicks on a judged slider head to nothing until the slider is over', () => {
    // A circle under the slider's head during the slider (10 px aside, not
    // stacked): the slider takes the click, which does nothing.
    const map = {
      hitObjects: ['100,100,1000,2,0,L|380:100,1,280', '110,100,1500,1,0'],
    };
    const frames = [
      ...tap(1000, 100, 100),
      frame(1490, 105, 100),
      frame(1500, 105, 100, ['right']),
      frame(1510, 105, 100),
      frame(2100, 0, 0),
    ];
    const classic = play(lazerGame(map, applied('CL')), frames);
    expect(results(classic).filter(([index]) => index === 1)).toEqual([[1, 0]]);
    const unlocked = play(lazerGame(map, CLASSIC_SLIDERS), frames);
    expect(results(unlocked).filter(([index]) => index === 1)).toEqual([[1, 300]]);
  });

  it('shakes a click 200 ms or more early with Autopilot, 400 ms without', () => {
    // 250 ms early: outside the 50 window, a miss, unless Autopilot narrows
    // the range in which a click counts.
    const one = { hitObjects: ['100,100,1000,1,0'] };
    const classic = play(lazerGame(one, applied('CL')), [...tap(750, 100, 100), frame(1300, 0, 0)]);
    expect(results(classic)).toEqual([[0, 0]]);
    expect(ofType(classic, 'shake')).toEqual([]);
    const autopilot = play(lazerGame(one, applied('CL', 'AP')), [
      ...tap(750, 100, 100),
      frame(1300, 0, 0),
    ]);
    expect(ofType(autopilot, 'shake')).toMatchObject([{ objectIndex: 0, reason: 'early' }]);
  });
});

describe("Classic's sliders", () => {
  // From 1000 to 2000 along y = 100 at 0.28 px/ms, a tick at 1500.
  const slider = { hitObjects: ['100,100,1000,2,0,L|380:100,1,280'] };
  const ballX = (time: number): number => 100 + 0.28 * (time - 1000);

  it('judge a click too early to count on a head as a miss of the head', () => {
    // 450 ms early: beyond the miss window, still a head miss.
    const events = play(lazerGame(slider, CLASSIC_SLIDERS), [...tap(550, 100, 100)]);
    expect(ofType(events, 'sliderPoint')[0]).toMatchObject({
      kind: 'head',
      result: 'largeTickMiss',
      time: 550,
    });
    const nomod = play(lazerGame(slider), [...tap(550, 100, 100), frame(1300, 0, 0)]);
    expect(ofType(nomod, 'shake')).toMatchObject([{ objectIndex: 0, reason: 'early' }]);
  });

  it('judge the slider by the share of its points hit', () => {
    // Head and tail hit, the tick at 1500 missed (cursor away then): 2 of 3.
    const frames = [];
    for (let time = 1000; time <= 2000; time += 16) {
      const away = time > 1400 && time < 1600;
      frames.push(frame(time, away ? 0 : ballX(time), 100, ['left']));
    }
    frames.push(frame(2010, 0, 0));
    expect(results(play(lazerGame(slider, applied('CL')), frames))).toEqual([[0, 100]]);
  });
});
