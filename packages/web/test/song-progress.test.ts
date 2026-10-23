import { describe, expect, it } from 'vitest';
import { PIE_INTRO_COLOUR, PIE_PLAY_COLOUR, pieSector } from '../src/render/hud/progress.ts';
import { songProgressAt, songProgressBounds } from '../src/playback/song-progress.ts';
import { makeMap } from './play-helpers.ts';

describe('songProgressBounds', () => {
  it('covers the first object to the end of the last one', () => {
    // A circle at 2000 and a spinner from 5000 to 9000.
    const map = makeMap(['100,100,2000,1,0,0:0:0:0:', '256,192,5000,12,0,9000,0:0:0:0:']);
    expect(songProgressBounds(map, -1000)).toEqual({
      introStart: -1000,
      firstHit: 2000,
      lastHit: 9000,
    });
  });

  it('has nothing to cover without objects', () => {
    const bounds = songProgressBounds(makeMap([]), 0);
    expect(bounds.firstHit).toBeNull();
    expect(songProgressAt(bounds, 500)).toEqual({ progress: 0, intro: false });
  });
});

describe('songProgressAt', () => {
  const bounds = { introStart: -1000, firstHit: 3000, lastHit: 13000 };

  it('goes through the intro from the play start to the first object', () => {
    expect(songProgressAt(bounds, -1000)).toEqual({ progress: 0, intro: true });
    expect(songProgressAt(bounds, 1000)).toEqual({ progress: 0.5, intro: true });
    expect(songProgressAt(bounds, 2999).intro).toBe(true);
  });

  it('goes through the play from the first object to the end of the last', () => {
    expect(songProgressAt(bounds, 3000)).toEqual({ progress: 0, intro: false });
    expect(songProgressAt(bounds, 8000)).toEqual({ progress: 0.5, intro: false });
    expect(songProgressAt(bounds, 13000)).toEqual({ progress: 1, intro: false });
  });

  it('is held at both ends and depends on the time alone (seeks, steps)', () => {
    expect(songProgressAt(bounds, -5000)).toEqual({ progress: 0, intro: true });
    expect(songProgressAt(bounds, 20000)).toEqual({ progress: 1, intro: false });
    expect(songProgressAt(bounds, 8000)).toEqual(songProgressAt(bounds, 8000));
  });

  it('shows the play as 0 when the first and last object end together', () => {
    const single = { introStart: 0, firstHit: 1000, lastHit: 1000 };
    expect(songProgressAt(single, 1000)).toEqual({ progress: 0, intro: false });
    expect(songProgressAt(single, 5000)).toEqual({ progress: 0, intro: false });
  });
});

describe('pieSector', () => {
  const turn = 2 * Math.PI;

  it('fills clockwise from the top in the play', () => {
    expect(pieSector(0, false)).toBeNull();
    expect(pieSector(0.25, false)).toEqual({ start: 0, end: turn / 4 });
    expect(pieSector(1, false)).toEqual({ start: 0, end: turn });
  });

  it('shows what is left of the intro, emptying clockwise from the top', () => {
    expect(pieSector(0, true)).toEqual({ start: 0, end: turn });
    // A quarter through: the remaining three quarters run from 3 o'clock round to 12.
    expect(pieSector(0.25, true)).toEqual({ start: turn / 4, end: turn });
    expect(pieSector(1, true)).toBeNull();
  });

  it("uses lazer's colours", () => {
    expect(PIE_INTRO_COLOUR).toEqual({ color: 0xc7ff2f, alpha: 153 / 255 });
    expect(PIE_PLAY_COLOUR).toEqual({ color: 0xffffff, alpha: 153 / 255 });
  });
});
