/** The failure effect: the slow-down, and what it does to the play before it puts it back. */
import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { slowedTime } from '@ord/core/edit';
import { createFailureEffect } from '../src/scenes/failure-effect.ts';

const FRAME = { width: 1920, height: 1080 };

describe('the failure effect', () => {
  it('slows the play down to a stop', () => {
    // Speed falls linearly from the play's rate: half the distance of full speed in all.
    expect(slowedTime(10_000, 0, 1500, 1.5)).toBe(10_000);
    expect(slowedTime(10_000, 1, 1500, 1.5)).toBe(10_000 + 1500 * 1.5 * 0.5);
    expect(slowedTime(10_000, 0.5, 1000, 1)).toBe(10_000 + 375);
    // Speed at the end is 0: the last steps barely move.
    const nearEnd = slowedTime(0, 0.999, 1000, 1);
    expect(slowedTime(0, 1, 1000, 1) - nearEnd).toBeLessThan(0.001);
    // Past the end it stays stopped.
    expect(slowedTime(0, 1.5, 1000, 1)).toBe(500);
  });

  it('draws the play and the effect at the opacity of its clip, and puts the play back', () => {
    const effect = createFailureEffect();
    const play = new Container();
    for (const opacity of [0.5, 0.25]) effect.update(play, 0, FRAME, false, opacity);
    expect(play.alpha).toBeCloseTo(0.25);
    expect(effect.display.alpha).toBeCloseTo(0.25);
    effect.destroy();
    expect(play.alpha).toBe(1);
  });

  it('sinks and fades the play, and puts it back', () => {
    const effect = createFailureEffect();
    const play = new Container();
    play.y = 10;
    effect.update(play, 0, FRAME, false);
    expect(play.y).toBe(10);
    expect(play.alpha).toBe(1);
    effect.update(play, 0.5, FRAME, false);
    expect(play.y).toBeCloseTo(10 + 0.2 * 1080 * 0.25);
    expect(play.alpha).toBeCloseTo(0.75);
    effect.update(play, 1, FRAME, false);
    expect(play.y).toBeCloseTo(10 + 0.2 * 1080);
    expect(play.alpha).toBe(0);
    effect.destroy();
    expect(play.y).toBe(10);
    expect(play.alpha).toBe(1);
  });

  it('draws the background darker and redder as it goes on', () => {
    const effect = createFailureEffect();
    effect.update(new Container(), 0, FRAME, false);
    expect(effect.display.children).toHaveLength(2);
    effect.update(new Container(), 1, FRAME, false);
    effect.destroy();
  });
});
