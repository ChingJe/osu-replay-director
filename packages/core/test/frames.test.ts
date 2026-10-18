import { describe, expect, it } from 'vitest';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { framesFromInputs } from '../src/game/frames.ts';
import { beatmapEndTime } from '../src/game/playback.ts';
import type { GameEvent, GameInput } from '../src/game/types.ts';
import { makeGame, perturbInputs } from './game-helpers.ts';
import { applied } from './mods.ts';

const move = (time: number, x = 0, y = 0): GameInput => ({ type: 'move', time, x, y });
const press = (time: number, source: string): GameInput => ({ type: 'press', time, source });
const release = (time: number, source: string): GameInput => ({ type: 'release', time, source });

describe('framesFromInputs', () => {
  it('puts a move, releases and presses at the same time into one frame', () => {
    expect(
      framesFromInputs([
        press(0, 'a'),
        press(0, 'b'),
        move(10, 5, 6),
        release(10, 'a'),
        press(10, 'c'),
      ]),
    ).toEqual([
      { time: 0, position: null, keys: ['a', 'b'] },
      { time: 10, position: { x: 5, y: 6 }, keys: ['b', 'c'] },
    ]);
  });

  it('begins a new frame when the order of the inputs is not the frame’s', () => {
    // A move after a press begins a frame (the release and press after it join
    // that one), and so does a release after a press of the same source.
    expect(
      framesFromInputs([press(0, 'a'), move(0, 1, 1), release(0, 'a'), press(0, 'b')]),
    ).toEqual([
      { time: 0, position: null, keys: ['a'] },
      { time: 0, position: { x: 1, y: 1 }, keys: ['b'] },
    ]);
    expect(framesFromInputs([press(0, 'a'), release(0, 'a')])).toEqual([
      { time: 0, position: null, keys: ['a'] },
      { time: 0, position: null, keys: [] },
    ]);
    // Releases against the order in which the keys went down.
    expect(framesFromInputs([release(5, 'b'), release(5, 'a')], ['a', 'b'])).toEqual([
      { time: 5, position: null, keys: ['a'] },
      { time: 5, position: null, keys: [] },
    ]);
    expect(framesFromInputs([release(5, 'a'), release(5, 'b')], ['a', 'b'])).toEqual([
      { time: 5, position: null, keys: [] },
    ]);
    // A release after a press: releases come first in a frame.
    expect(framesFromInputs([press(5, 'a'), release(5, 'b')], ['b'])).toEqual([
      { time: 5, position: null, keys: ['b', 'a'] },
      { time: 5, position: null, keys: ['a'] },
    ]);
    // Pressing again what went up in the same frame.
    expect(framesFromInputs([release(5, 'a'), press(5, 'a')], ['a'])).toEqual([
      { time: 5, position: null, keys: [] },
      { time: 5, position: null, keys: ['a'] },
    ]);
  });

  it('keeps inputs that change nothing as frames without changes', () => {
    expect(
      framesFromInputs([press(0, 'a'), press(3, 'a'), release(4, 'b'), move(4, 2, 2)]),
    ).toEqual([
      { time: 0, position: null, keys: ['a'] },
      { time: 3, position: null, keys: ['a'] },
      { time: 4, position: { x: 2, y: 2 }, keys: ['a'] },
    ]);
  });

  // Under rules that evaluate everything at the same time before a frame,
  // one frame does exactly what its inputs did one by one.
  const MAP = {
    hitObjects: [
      '100,100,1000,1,0',
      '100,100,1200,2,0,L|380:100,2,280',
      '256,192,3400,12,0,4600',
      '300,300,4700,1,0',
      '300,300,4750,1,0',
    ],
  };

  it.each([0, 1, 2, 3])('plays like the inputs one by one (sloppiness seed %i)', (seed) => {
    const beatmap = makeGame(MAP).beatmap;
    const clean = generateAutoInputs(beatmap);
    // Auto's own inputs and a sloppy player's, merged: plenty of inputs at equal times.
    const inputs = [...clean, ...perturbInputs(clean, seed)].sort((a, b) => a.time - b.time);
    const end = beatmapEndTime(beatmap);
    const one = makeGame(MAP, { mods: applied('HD') });
    const oneEvents: GameEvent[] = [];
    for (const input of inputs) oneEvents.push(...one.applyInput(input));
    oneEvents.push(...one.advance(end));
    const framed = makeGame(MAP, { mods: applied('HD') });
    const framedEvents: GameEvent[] = [];
    const frames = framesFromInputs(inputs);
    expect(frames.length).toBeLessThan(inputs.length);
    for (const frame of frames) framedEvents.push(...framed.applyFrame(frame));
    framedEvents.push(...framed.advance(end));
    expect(framedEvents).toEqual(oneEvents);
    expect(framed.snapshot()).toEqual(one.snapshot());
  });
});
