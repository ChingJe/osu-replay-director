import { describe, expect, it } from 'vitest';
import { createGame, generateAutoInputs } from '@ord/core';
import type { GameEvent, Slider } from '@ord/core';
import { PlayStates } from '../src/playback/play-states.ts';
import { CIRCLE, SLIDER, SPINNER, makeMap } from './play-helpers.ts';

const beatmap = makeMap([CIRCLE, SLIDER, SPINNER]);
const slider = beatmap.hitObjects[1] as Slider;

describe('spinner bonus from engine events', () => {
  it('keeps the latest bonus rotation, with the points shown so far', () => {
    const states = new PlayStates(beatmap, 'lazer');
    const spin = (
      time: number,
      bonus: boolean,
      bonusScore: number,
      bonusMax = false,
    ): GameEvent => ({
      type: 'spinnerSpin',
      time,
      objectIndex: 2,
      spins: 1,
      requiredSpins: 1,
      cleared: false,
      bonus,
      bonusScore,
      bonusMax,
      scoreGained: 0,
    });
    states.apply(spin(7000, false, 0));
    expect(states.objects[2]!.spinnerBonus).toBeNull();
    states.apply(spin(7100, true, 50));
    states.apply(spin(7300, true, 100, true));
    expect(states.objects[2]!.spinnerBonus).toEqual({ time: 7300, score: 100, max: true });
  });
});

describe('play states from engine events', () => {
  it('starts blank', () => {
    const states = new PlayStates(beatmap, 'stable');
    expect(states.objects).toHaveLength(3);
    for (const state of states.objects) {
      expect(state.result).toBeNull();
      expect(state.sliderPoints).toBeNull();
      expect(state.tracking).toBe(false);
      expect(state.spinnerClearedAt).toBeNull();
    }
    expect(states.slidingSlider).toBeNull();
  });

  it('follows a perfect play step by step and ends equal to the engine state', () => {
    const game = createGame(beatmap);
    const states = new PlayStates(beatmap, 'stable');
    let sawSliding = false;
    let sawSpinning = false;
    const feed = (events: GameEvent[]): void => {
      for (const event of events) states.apply(event);
    };
    for (const input of generateAutoInputs(beatmap)) {
      feed(game.applyInput(input));
      states.syncSpinners(game.objects);
      // While the engine tracks the slider, so does the play state.
      const engineSlider = game.objects[1]!;
      if (engineSlider.kind === 'slider') {
        expect(states.objects[1]!.tracking).toBe(engineSlider.tracking);
        expect(states.slidingSlider).toBe(engineSlider.tracking ? 1 : null);
        sawSliding ||= engineSlider.tracking;
      }
      const spinning = states.spinningSpinner(game.objects, input.time);
      if (spinning !== null) {
        expect(spinning).toBe(2);
        sawSpinning = true;
      }
    }
    feed(game.advance(20000));
    states.syncSpinners(game.objects);
    expect(game.finished).toBe(true);
    expect(sawSliding).toBe(true);
    expect(sawSpinning).toBe(true);

    const [circle, sliderState, spinner] = states.objects;
    expect(circle).toMatchObject({ result: 300, judgedTime: 1000 });

    expect(sliderState).toMatchObject({
      result: 300,
      judgedTime: slider.endTime,
      headJudgedTime: 2000,
      tracking: false,
      trackingChangedAt: slider.endTime,
    });
    expect(sliderState!.sliderPoints).toEqual(slider.events.map(() => true));

    const engineSpinner = game.objects[2]!;
    if (engineSpinner.kind !== 'spinner') throw new Error('expected a spinner');
    expect(spinner!.result).toBe(300);
    expect(spinner!.judgedTime).toBe(12000);
    expect(spinner!.spinnerRotation).toBe(engineSpinner.angle);
    expect(spinner!.spinnerProgress).toBe(1);
    expect(spinner!.spinnerRpm).toBe(engineSpinner.rpm);
    expect(spinner!.spinnerClearedAt).toBeGreaterThan(6000);
    expect(spinner!.spinnerClearedAt).toBeLessThan(12000);
    // Nothing is spun once the spinner is over.
    expect(states.spinningSpinner(game.objects, 12000)).toBeNull();
  });

  it('records misses: results, missed slider points, and the head time', () => {
    const game = createGame(beatmap, { mods: [{ acronym: 'NF' }] });
    const states = new PlayStates(beatmap, 'stable');
    // No frame at all: everything happens at its own time.
    for (const event of game.endInput(20000)) states.apply(event);

    expect(states.objects[0]!.result).toBe(0);
    expect(states.objects[0]!.judgedTime).toBe(1000 + game.hitWindows.missAfter);
    const sliderState = states.objects[1]!;
    expect(sliderState.result).toBe(0);
    expect(sliderState.headJudgedTime).toBe(2000 + game.hitWindows.missAfter);
    expect(sliderState.sliderPoints).toEqual(slider.events.map(() => false));
    expect(sliderState.tracking).toBe(false);
    expect(sliderState.trackingChangedAt).toBeNull();
    expect(states.objects[2]!.result).toBe(0);
    expect(states.objects[2]!.spinnerClearedAt).toBeNull();
  });

  it('keeps the slide sound on the slider tracked last', () => {
    const states = new PlayStates(
      makeMap([SLIDER, SLIDER.replace('100,200,2000', '100,300,2100')]),
      'stable',
    );
    const tracking = (objectIndex: number, on: boolean, time: number): void =>
      states.apply({ type: 'sliderTracking', time, objectIndex, tracking: on });
    tracking(0, true, 2000);
    expect(states.slidingSlider).toBe(0);
    tracking(1, true, 2100);
    expect(states.slidingSlider).toBe(1);
    tracking(1, false, 2200);
    expect(states.slidingSlider).toBe(0);
    tracking(0, false, 2300);
    expect(states.slidingSlider).toBeNull();
    expect(states.objects[0]).toMatchObject({ tracking: false, trackingChangedAt: 2300 });
  });

  it('ignores events for objects that do not exist', () => {
    const states = new PlayStates(beatmap, 'stable');
    states.apply({
      type: 'judgement',
      time: 0,
      objectIndex: 99,
      objectKind: 'circle',
      result: 300,
      position: { x: 0, y: 0 },
      scoreGained: 300,
      combo: 1,
    });
    states.apply({ type: 'sliderTracking', time: 0, objectIndex: 99, tracking: true });
    expect(states.objects.every((state) => state.result === null)).toBe(true);
  });
});

describe('a spinner that requires no spins', () => {
  // Too short for a single rotation to be asked for.
  const short = makeMap(['256,192,6000,12,0,6010,0:0:0:0:']);

  it('counts as cleared from its start, although the engine never reports it', () => {
    const game = createGame(short);
    const states = new PlayStates(short, 'stable');
    const before = game.objects[0]!;
    expect(before.kind === 'spinner' && before.requiredSpins).toBe(0);
    expect(before.kind === 'spinner' && before.cleared).toBe(true);
    expect(states.objects[0]!.spinnerClearedAt).toBeNull();

    const events = game.advance(5000);
    for (const event of events) states.apply(event);
    states.syncSpinners(game.objects);
    expect(states.objects[0]!.spinnerClearedAt).toBe(6000);

    // Nothing later moves it.
    for (const event of game.advance(7000)) {
      expect(event.type === 'spinnerSpin' && event.cleared).toBe(false);
      states.apply(event);
    }
    states.syncSpinners(game.objects);
    expect(states.objects[0]!.spinnerClearedAt).toBe(6000);
  });

  it('keeps the time of the event for a spinner that has to be spun', () => {
    const game = createGame(beatmap);
    const states = new PlayStates(beatmap, 'stable');
    let clearedEvent: number | null = null;
    for (const input of generateAutoInputs(beatmap)) {
      for (const event of game.applyInput(input)) {
        states.apply(event);
        if (event.type === 'spinnerSpin' && event.cleared) clearedEvent ??= event.time;
      }
      states.syncSpinners(game.objects);
      if (clearedEvent === null) expect(states.objects[2]!.spinnerClearedAt).toBeNull();
    }
    expect(clearedEvent).not.toBeNull();
    expect(clearedEvent).toBeGreaterThan(6000);
    expect(states.objects[2]!.spinnerClearedAt).toBe(clearedEvent);
  });
});
