import { describe, expect, it } from 'vitest';
import { playStartTime } from '../src/playback/start-time.ts';
import { makeMap } from './play-helpers.ts';

// AR 9 in the helper map: a preempt of 600 ms, so the skip target is two
// seconds before the first object.
const late = makeMap(['100,100,10000,1,0,0:0:0:0:']);
const early = makeMap(['100,100,1000,1,0,0:0:0:0:']);

describe('the start time of a play', () => {
  it('is 0 when the first object comes late and there is no lead-in', () => {
    expect(Object.is(playStartTime(late, 0), 0)).toBe(true);
  });

  it('starts AudioLeadIn before the audio', () => {
    expect(playStartTime(late, 1500)).toBe(-1500);
  });

  it('starts two seconds before an early first object', () => {
    expect(playStartTime(early, 0)).toBe(-1000);
    // The earlier of the two wins.
    expect(playStartTime(early, 2500)).toBe(-2500);
    expect(playStartTime(early, 500)).toBe(-1000);
  });

  it('ignores a negative or invalid lead-in', () => {
    expect(playStartTime(late, -300)).toBe(0);
    expect(playStartTime(late, Number.NaN)).toBe(0);
  });
});
