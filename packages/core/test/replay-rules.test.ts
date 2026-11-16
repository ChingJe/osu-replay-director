/**
 * Stable's rules on whole synthetic replays: `.osr` files written at test
 * time, read back and played on synthetic beatmaps, the way real replays
 * are. Each case is one of the situations the rules have to get right; the
 * expected results follow from the rules as documented, not from running
 * the engine.
 */
import { describe, expect, it } from 'vitest';
import { sliderBallPositionAt } from '../src/objects/slider.ts';
import { RADIUS, ofType } from './game-helpers.ts';
import { AWAY, Frames, K1, K2, NONE, play, sliderOf } from './replay-helpers.ts';

// A slider from (100, 100) at 1000 to (450, 100) at 2250: ticks at 1500 and
// 2000, the tail judged from 2213. OD 8: hit within 119 ms.
const SLIDER = '100,100,1000,2,0,L|450:100,1,350';

describe('stable rules on synthetic replays', () => {
  it('lets a circle during a slider be hit while the slider is followed (2B)', () => {
    // A circle at 1500, 40 px below the ball there (240, 100): within the
    // follow circle (2.4 radii, 87.6 px).
    const map = { hitObjects: [SLIDER, '240,140,1500,1,0'] };
    const slider = sliderOf(map);
    const ball = (time: number) => sliderBallPositionAt(slider, time);
    const frames = new Frames()
      .at(900, AWAY, NONE)
      .at(1000, ball(1000), K1)
      .span(1016, 1500, ball, K1)
      .at(1500, { x: 240, y: 140 }, K1 | K2)
      .span(1516, 2300, ball, K1);
    const result = play(map, frames);
    expect(result.counts).toEqual({ count300: 2, count100: 0, count50: 0, countMiss: 0 });
    // Head, two ticks and the tail, and the circle.
    expect(result.maxCombo).toBe(5);
  });

  it('lets a click on a circle stacked under an unfinished one do nothing at all', () => {
    // Two circles on the same spot 100 ms apart with stacking on: the first
    // is raised 3.65 px up and left. A click just inside the second circle's
    // far edge misses the first: no shake, no judgement.
    const map = {
      general: { StackLeniency: 0.7 },
      hitObjects: ['200,200,1000,1,0', '200,200,1100,1,0'],
    };
    const edge = { x: 200 + RADIUS - 1, y: 200 + 0 };
    const frames = new Frames()
      .at(900, AWAY, NONE)
      .at(1000, edge, K1)
      .at(1016, edge, NONE)
      .at(1032, AWAY, NONE);
    const result = play(map, frames, { mods: ['NF'] });
    const early = result.events.filter((event) => event.time <= 1016);
    expect(ofType(early, 'shake')).toEqual([]);
    expect(ofType(early, 'judgement')).toEqual([]);
  });

  it('judges the tail of a very short slider at its middle', () => {
    // 14 px = 50 ms: the tail at the middle (1025), not 36 ms before the end.
    const map = { hitObjects: ['100,100,1000,2,0,L|114:100,1,14'] };
    const slider = sliderOf(map);
    const ball = (time: number) => sliderBallPositionAt(slider, time);
    const held = (release: number) =>
      new Frames()
        .at(900, AWAY, NONE)
        .at(1000, ball(1000), K1)
        .span(1008, release, ball, K1, 8)
        .at(release, ball(release), NONE)
        .at(1100, AWAY, NONE);
    expect(play(map, held(1040)).counts.count300).toBe(1);
    expect(play(map, held(1024)).counts.count100).toBe(1);
  });

  it('keeps a replay of a beatmap before format 5 in step with its objects', () => {
    // Such beatmaps' objects move 24 ms later, and so do the replay's frames.
    const map = { formatVersion: 4, hitObjects: ['100,100,1000,1,0'] };
    const clickAt = (time: number) =>
      new Frames()
        .at(900, AWAY, NONE)
        .at(time, { x: 100, y: 100 }, K1)
        .at(time + 16, AWAY, NONE);
    expect(play(map, clickAt(1020)).counts.count300).toBe(1);
    expect(play(map, clickAt(1050)).counts.count100).toBe(1);
  });

  it('turns the spinners by itself with Spun Out', () => {
    // 2 s at OD 0: 6 half rotations; Spun Out turns 0.03 rad/ms, 19 of them.
    const map = { difficulty: { OverallDifficulty: 0 }, hitObjects: ['256,192,1000,12,0,3000'] };
    const frames = new Frames().span(900, 3100, () => AWAY, NONE);
    expect(play(map, frames, { mods: ['SO'] }).counts.count300).toBe(1);
    expect(play(map, frames, { mods: ['NF'] }).counts.countMiss).toBe(1);
  });

  it('counts a press and a release in the same millisecond as a click', () => {
    const map = { hitObjects: ['100,100,1000,1,0'] };
    const frames = new Frames()
      .at(900, AWAY, NONE)
      .at(1000, { x: 100, y: 100 }, K1)
      .at(1000, { x: 100, y: 100 }, NONE)
      .at(1016, AWAY, NONE);
    expect(play(map, frames).counts.count300).toBe(1);
  });

  it('loses a slider when the key that clicked its head lets go and only an older one is left', () => {
    const map = { hitObjects: [SLIDER] };
    const slider = sliderOf(map);
    const ball = (time: number) => sliderBallPositionAt(slider, time);
    const frames = new Frames()
      .at(500, ball(1000), K1) // far too early: a shake, but K1 stays down
      .span(516, 1000, () => ball(1000), K1)
      .at(1000, ball(1000), K1 | K2)
      .span(1016, 1400, ball, K1 | K2)
      .span(1400, 2300, ball, K1);
    const result = play(map, frames, { mods: ['NF'] });
    // The head is hit; both ticks and the tail are missed: 1 of 4, a 50.
    expect(result.counts.count50).toBe(1);
    expect(ofType(result.events, 'sliderPoint').map((event) => event.hit)).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it('gives a slider to the key that clicked its head, even before the slider starts', () => {
    const map = { hitObjects: [SLIDER] };
    const slider = sliderOf(map);
    const ball = (time: number) => sliderBallPositionAt(slider, time);
    const frames = new Frames()
      .at(500, AWAY, K1) // K1 goes down away from everything and stays down
      .span(516, 950, () => AWAY, K1)
      .at(950, ball(1000), K1 | K2) // K2 clicks the head 50 ms early
      .span(966, 1000, () => ball(1000), K1 | K2)
      .span(1000, 1400, ball, K1 | K2)
      .span(1400, 2300, ball, K1); // K2 lets go: only K1, which does not own it
    const result = play(map, frames, { mods: ['NF'] });
    // K2 owns the slider from the head on, so once K1 is left alone (a roll
    // back) nothing tracks it: the head is hit, the rest missed, 1 of 4.
    expect(ofType(result.events, 'sliderPoint').map((event) => event.hit)).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(result.counts.count50).toBe(1);
  });

  it('gives a slider whose head is missed to the keys held at that moment', () => {
    const map = { hitObjects: [SLIDER] };
    const slider = sliderOf(map);
    const ball = (time: number) => sliderBallPositionAt(slider, time);
    const frames = new Frames()
      .at(500, AWAY, K1)
      .span(516, 1000, () => AWAY, K1)
      // K2 goes down away from the head at the slider's first frame: it owns the slider.
      .at(1016, AWAY, K1 | K2)
      .span(1032, 1400, ball, K1 | K2) // the head's deadline passes: both keys own it now
      .span(1400, 2300, ball, K1);
    const result = play(map, frames, { mods: ['NF'] });
    // K1 still owns it after K2 lets go: the head is missed, the rest hit, 3 of 4.
    expect(ofType(result.events, 'sliderPoint').map((event) => event.hit)).toEqual([
      false,
      true,
      true,
      true,
    ]);
    expect(result.counts.count100).toBe(1);
  });

  it('keeps a slider or spinner locking the next object until a frame has judged its end', () => {
    // The slider ends at 2250, which stable takes as 2249 (the last whole
    // millisecond before it); the spinner ends at 2000. A circle 11 ms after
    // each is clicked: at the frame that judges the end, the click still comes
    // first and is shaken; at a later frame it is free.
    const cases = [
      { first: SLIDER, end: 2249, circle: '300,300,2260,1,0' },
      { first: '256,192,1000,12,0,2000', end: 2000, circle: '300,300,2011,1,0' },
    ];
    for (const { first, end, circle } of cases) {
      const map = { difficulty: { OverallDifficulty: 0 }, hitObjects: [first, circle] };
      const clickAt = (earlierFrame: boolean) => {
        const frames = new Frames().span(900, end - 1, () => AWAY, NONE);
        // The frame that judges the end, when it is not the click's own.
        if (earlierFrame) frames.at(end + 4, AWAY, NONE);
        return frames
          .at(end + 5, { x: 300, y: 300 }, K2)
          .at(end + 21, AWAY, NONE)
          .at(end + 400, AWAY, NONE);
      };
      // The click is at the frame that judges the end: a shake.
      const locked = play(map, clickAt(false), { mods: ['NF'] });
      expect(ofType(locked.events, 'shake')).toHaveLength(1);
      expect(locked.counts.count300).toBe(0);
      // A frame has judged the end before the click: no shake.
      const free = play(map, clickAt(true), { mods: ['NF'] });
      expect(ofType(free.events, 'shake')).toHaveLength(0);
      expect(free.counts.count300).toBe(1);
    }
  });

  it('fails on the miss that empties the bar, and goes on with NF', () => {
    // Twelve circles 10 ms apart nobody clicks (each miss costs 28 of 200 at
    // HP 6), and six more 5 s later.
    const times = [
      ...Array.from({ length: 12 }, (_, i) => 1000 + i * 10),
      ...Array.from({ length: 6 }, (_, i) => 6000 + i * 10),
    ];
    const map = { hitObjects: times.map((time) => `100,100,${time},1,0`) };
    const frames = new Frames().span(900, 7000, () => AWAY, NONE);
    // The fail comes within the twelve; its animation misses the rest of them.
    const failed = play(map, frames);
    expect(failed.failed).toBe(true);
    expect(failed.counts.countMiss).toBe(12);
    const noFail = play(map, frames, { mods: ['NF'] });
    expect(noFail.failed).toBe(false);
    expect(noFail.counts.countMiss).toBe(18);
  });
});
