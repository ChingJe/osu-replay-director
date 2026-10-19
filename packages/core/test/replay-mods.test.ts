/**
 * Stable's mods on whole synthetic replays (see `replay-helpers.ts`): HR and
 * EZ through the beatmap they change, RX and AP through the input they
 * rebuild, and ScoreV2. Expected values follow from the rules as
 * documented, not from running the engine.
 */
import { describe, expect, it } from 'vitest';
import { sliderBallPositionAt } from '../src/objects/slider.ts';
import { ofType } from './game-helpers.ts';
import { AWAY, Frames, K1, NONE, play, sliderOf } from './replay-helpers.ts';

/** A click on `position` at `time`, the key let go 16 ms later. */
function clickAt(frames: Frames, time: number, position: { x: number; y: number }): Frames {
  return frames.at(time, position, K1).at(time + 16, position, NONE);
}

describe('HR and EZ on synthetic replays', () => {
  const circle = { hitObjects: ['100,100,1000,1,0'] };

  it('takes the cursor of an HR replay as it is, on the mirrored objects', () => {
    const on = (position: { x: number; y: number }) =>
      play(circle, clickAt(new Frames().at(900, AWAY, NONE), 1000, position), {
        mods: ['HR', 'NF'],
      }).counts;
    expect(on({ x: 100, y: 284 }).count300).toBe(1);
    // Where the circle is in the file nothing is hit; it is missed at its deadline.
    expect(on({ x: 100, y: 100 }).countMiss).toBe(1);
  });

  it('judges by the changed OD', () => {
    // 25 ms late: inside OD 8's 300 window (31.5), outside OD 10's (HR: 19.5).
    const late = (mods: string[], y: number) =>
      play(circle, clickAt(new Frames().at(900, AWAY, NONE), 1025, { x: 100, y }), { mods }).counts;
    expect(late([], 100).count300).toBe(1);
    expect(late(['HR'], 284).count100).toBe(1);
  });

  it('hits with the larger circles of EZ', () => {
    // CS 2 with EZ: a radius of 45.46; CS 4 without: 36.49.
    const off = { x: 140, y: 100 };
    const frames = clickAt(new Frames().at(900, AWAY, NONE), 1000, off).at(1300, AWAY, NONE);
    expect(play(circle, frames, { mods: ['EZ'] }).counts.count300).toBe(1);
    expect(play(circle, frames, { mods: ['NF'] }).counts.countMiss).toBe(1);
  });
});

describe('RX on synthetic replays', () => {
  it('clicks the circles under the cursor by itself', () => {
    const map = { hitObjects: ['100,100,1000,1,0', '300,100,1300,1,0'] };
    // The cursor is on each circle from 8 ms before its time; no key is held.
    const frames = new Frames()
      .span(900, 992, () => AWAY, NONE)
      .span(992, 1100, () => ({ x: 100, y: 100 }), NONE, 8)
      .span(1292, 1400, () => ({ x: 300, y: 100 }), NONE, 8);
    const result = play(map, frames, { mods: ['RX'] });
    expect(result.counts).toEqual({ count300: 2, count100: 0, count50: 0, countMiss: 0 });
    // Without RX nothing is clicked.
    expect(play(map, frames, { mods: ['NF'] }).counts.countMiss).toBe(2);
  });

  it('does not click earlier than 12 ms before an object, nor where the cursor is not', () => {
    const map = { hitObjects: ['100,100,1000,1,0'] };
    // On the circle only from 980 to 985, then away: too early to click.
    const early = new Frames()
      .at(900, AWAY, NONE)
      .at(980, { x: 100, y: 100 }, NONE)
      .at(985, { x: 100, y: 100 }, NONE)
      .span(990, 1300, () => AWAY, NONE);
    const result = play(map, early, { mods: ['RX', 'NF'] });
    expect(result.counts.countMiss).toBe(1);
    expect(ofType(result.events, 'shake')).toEqual([]);
  });

  it('clicks a circle late when the cursor gets there late', () => {
    const map = { hitObjects: ['100,100,1000,1,0'] };
    // OD 8: 40 ms late is a 100 (between 31.5 and 75.5).
    const frames = new Frames()
      .span(900, 1040, () => AWAY, NONE)
      .span(1040, 1100, () => ({ x: 100, y: 100 }), NONE);
    expect(play(map, frames, { mods: ['RX'] }).counts.count100).toBe(1);
  });

  it('clicks a circle that only the 50 window still allows', () => {
    const map = { hitObjects: ['100,100,1000,1,0'] };
    // OD 8: 100 ms late is a 50 (between 75.5 and 119.5).
    const frames = new Frames()
      .span(900, 1100, () => AWAY, NONE, 10)
      .span(1100, 1200, () => ({ x: 100, y: 100 }), NONE, 10);
    expect(play(map, frames, { mods: ['RX'] }).counts.count50).toBe(1);
  });

  it('follows sliders and turns spinners without a key', () => {
    const slider = '100,100,1000,2,0,L|450:100,1,350';
    const map = { hitObjects: [slider, '256,192,3000,12,0,5000'] };
    const ball = (time: number) => sliderBallPositionAt(sliderOf(map), time);
    // A circle 50 px around the spinner's centre, 0.04 rad/ms (above 0.03).
    const around = (time: number) => ({
      x: 256 + 50 * Math.cos(0.04 * time),
      y: 192 + 50 * Math.sin(0.04 * time),
    });
    const frames = new Frames()
      .at(900, AWAY, NONE)
      .span(992, 2300, ball, NONE, 8)
      .span(2300, 5100, around, NONE);
    const result = play(map, frames, { mods: ['RX'] });
    expect(result.counts).toEqual({ count300: 2, count100: 0, count50: 0, countMiss: 0 });
    // The slider's head, ticks and tail, and the spinner.
    expect(result.maxCombo).toBe(5);
  });
});

describe('AP on synthetic replays', () => {
  it("moves the cursor by itself: the replay's cursor is not used", () => {
    const map = { hitObjects: ['100,100,1000,1,0', '300,300,1500,1,0'] };
    // Clicks on time, with the recorded cursor far away from both circles.
    const frames = new Frames().span(800, 1700, () => AWAY, NONE);
    for (const time of [1000, 1500]) frames.at(time, AWAY, K1).at(time + 1, AWAY, NONE);
    frames.list.sort((a, b) => a.time - b.time);
    expect(play(map, frames, { mods: ['AP'] }).counts.count300).toBe(2);
    expect(play(map, frames, { mods: ['NF'] }).counts.countMiss).toBe(2);
  });
});

describe('ScoreV2 on synthetic replays', () => {
  const slider = '100,100,1000,2,0,L|450:100,1,350';
  const map = { hitObjects: [slider, '300,300,3000,1,0'] };

  /** Follows the slider from `headTime` on with K1, then clicks the circle on time. */
  function frames(headTime: number): Frames {
    const ball = (time: number) => sliderBallPositionAt(sliderOf(map), Math.max(1000, time));
    return clickAt(
      new Frames()
        .span(900, headTime, () => AWAY, NONE)
        .span(headTime, 2300, ball, K1, 8)
        .at(2300, AWAY, NONE),
      3000,
      { x: 300, y: 300 },
    );
  }

  it('scores a full combo of 300s 1,000,000 times the mods multiplier', () => {
    expect(play(map, frames(1000), { mods: ['SV2'] }).score).toBe(1_000_000);
    // HD 1.06, HR... and NF 1 with ScoreV2 (0.5 with ScoreV1).
    expect(play(map, frames(1000), { mods: ['SV2', 'HD', 'NF'] }).score).toBe(1_060_000);
  });

  it('scores HR 1.10 times', () => {
    // A circle on the middle line, where HR's mirroring leaves it.
    const middle = { hitObjects: ['256,192,1000,1,0'] };
    const click = clickAt(new Frames().at(900, AWAY, NONE), 1000, { x: 256, y: 192 });
    expect(play(middle, click, { mods: ['SV2', 'HR'] }).score).toBe(1_100_000);
  });

  it('weighs each hit by 1 + combo / 10', () => {
    const circles = { hitObjects: ['100,100,1000,1,0', '300,100,1300,1,0'] };
    // The first circle 40 ms late (a 100 at OD 8), the second on time.
    const frames = clickAt(
      clickAt(new Frames().at(900, AWAY, NONE), 1040, { x: 100, y: 100 }),
      1300,
      { x: 300, y: 100 },
    );
    // Combo portion: 100 x 1.1 + 300 x 1.2 = 470 of 300 x 1.1 + 300 x 1.2 = 690.
    // Accuracy: (100 + 300) / 600 = 2/3. So 700,000 x 470 / 690 = 476,811.6
    // plus 300,000 x (2/3)^10 = 5,202.4: 482,014.
    const result = play(circles, frames, { mods: ['SV2'] });
    expect(result.counts).toEqual({ count300: 1, count100: 1, count50: 0, countMiss: 0 });
    expect(result.score).toBe(482_014);
  });

  it("makes a slider no better than its head's timing", () => {
    // The head 50 ms late is a 100 (OD 8); every point is hit.
    const late = frames(1050);
    const scoreV2 = play(map, late, { mods: ['SV2'] });
    expect(scoreV2.counts).toEqual({ count300: 1, count100: 1, count50: 0, countMiss: 0 });
    expect(scoreV2.maxCombo).toBe(5);
    expect(play(map, late).counts.count300).toBe(2);
  });
});
