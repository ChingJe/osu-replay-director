/** Lazer's Alternate and Single Tap: which clicks reach the objects. */
import { describe, expect, it } from 'vitest';
import { applied } from './mods.ts';
import { frame, lazerGame, play, results, tap } from './lazer-helpers.ts';

describe('Alternate', () => {
  const circles = { hitObjects: ['100,100,1000,1,0', '200,100,1500,1,0', '300,100,2000,1,0'] };

  it('blocks a key clicking twice in a row', () => {
    const frames = [
      ...tap(1000, 100, 100),
      ...tap(1500, 200, 100),
      ...tap(2000, 300, 100, 'right'),
    ];
    const events = play(lazerGame(circles, applied('AL')), frames);
    // The second left click never reaches the circle, which is missed.
    expect(results(events)).toEqual([
      [0, 300],
      [1, 0],
      [2, 300],
    ]);
    const alternating = [
      ...tap(1000, 100, 100),
      ...tap(1500, 200, 100, 'right'),
      ...tap(2000, 300, 100),
    ];
    expect(results(play(lazerGame(circles, applied('AL')), alternating))).toEqual([
      [0, 300],
      [1, 300],
      [2, 300],
    ]);
  });

  it('lets any key through before a first slider can be judged, at its time', () => {
    // OD 0: a circle's 50 window is 199.5 ms, a slider's is empty. The
    // slider's head is clicked 100 ms early, before 999 ms: still free, so
    // the left key is not remembered and may click the circle next.
    const map = {
      od: 0,
      hitObjects: ['100,100,1000,2,0,L|200:100,1,100', '300,100,2500,1,0'],
    };
    const events = play(lazerGame(map, applied('AL')), [
      ...tap(900, 100, 100),
      frame(1500, 0, 0),
      ...tap(2500, 300, 100),
    ]);
    expect(results(events)).toEqual([
      [0, 'ignoreHit'],
      [1, 300],
    ]);
  });
});

describe('Single Tap', () => {
  it('only lets the first key used click', () => {
    const circles = { hitObjects: ['100,100,1000,1,0', '200,100,1500,1,0'] };
    const events = play(lazerGame(circles, applied('SG')), [
      ...tap(1000, 100, 100),
      ...tap(1500, 200, 100, 'right'),
    ]);
    expect(results(events)).toEqual([
      [0, 300],
      [1, 0],
    ]);
  });
});
