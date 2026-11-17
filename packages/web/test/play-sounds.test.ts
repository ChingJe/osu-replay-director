import { describe, expect, it } from 'vitest';
import { createGame, framesFromInputs, generateAutoInputs, recordPlay } from '@ord/core';
import type { GameEvent, Slider } from '@ord/core';
import {
  COMBO_BREAK_SOUND_COMBO,
  edgeSoundIndex,
  playSoundAction,
  soundActionFor,
  soundTimeline,
} from '../src/playback/sounds.ts';
import type { SoundAction } from '../src/playback/sounds.ts';
import type { HitSoundPlayer } from '../src/audio/hitsound-player.ts';
import { CIRCLE, SLIDER, SPINNER, makeMap } from './play-helpers.ts';

const beatmap = makeMap([CIRCLE, SLIDER, SPINNER]);
const slider = beatmap.hitObjects[1] as Slider;
const autoEvents = recordPlay(
  createGame(beatmap),
  framesFromInputs(generateAutoInputs(beatmap)),
).events;

function eventsOf<T extends GameEvent['type']>(type: T): Extract<GameEvent, { type: T }>[] {
  return autoEvents.filter(
    (event): event is Extract<GameEvent, { type: T }> => event.type === type,
  );
}

describe('edge sound index', () => {
  it('maps head, repeats and tail to their edgeSounds entries; ticks have none', () => {
    expect(slider.slides).toBe(3);
    expect(slider.edgeSounds).toHaveLength(4);
    const byKind = slider.events.map((event, index) => ({
      kind: event.kind,
      span: event.spanIndex,
      edge: edgeSoundIndex(slider, index),
    }));
    expect(byKind.filter((entry) => entry.kind === 'head')).toEqual([
      { kind: 'head', span: 0, edge: 0 },
    ]);
    expect(byKind.filter((entry) => entry.kind === 'repeat')).toEqual([
      { kind: 'repeat', span: 0, edge: 1 },
      { kind: 'repeat', span: 1, edge: 2 },
    ]);
    expect(byKind.filter((entry) => entry.kind === 'tail').map((entry) => entry.edge)).toEqual([3]);
    expect(byKind.filter((entry) => entry.kind === 'tick').map((entry) => entry.edge)).toEqual([
      null,
      null,
      null,
    ]);
    expect(edgeSoundIndex(slider, 99)).toBeNull();
  });
});

describe('sound of an engine event', () => {
  it('plays the head and each repeat with its own edge sound, at the point', () => {
    const points = eventsOf('sliderPoint').filter((event) => event.objectIndex === 1);
    const sounded = points
      .filter((event) => event.kind === 'head' || event.kind === 'repeat')
      .map((event) => soundActionFor(event, beatmap));
    expect(sounded).toEqual([
      { type: 'hit', info: slider.edgeSounds[0] },
      { type: 'hit', info: slider.edgeSounds[1] },
      { type: 'hit', info: slider.edgeSounds[2] },
    ]);
    // The entries really differ (whistle, clap, finish).
    expect(slider.edgeSounds.map((info) => info.hitSound)).toEqual([2, 8, 4, 10]);
  });

  it('plays the tick sample with the body hit sound on a tick', () => {
    const ticks = eventsOf('sliderPoint').filter((event) => event.kind === 'tick');
    expect(ticks).toHaveLength(3);
    for (const tick of ticks) {
      expect(soundActionFor(tick, beatmap)).toEqual({ type: 'tick', info: slider.hitSound });
    }
  });

  it('keeps the tail point silent and plays the end sound on sliderEnd', () => {
    const tail = eventsOf('sliderPoint').find((event) => event.kind === 'tail')!;
    expect(tail.hit).toBe(true);
    expect(tail.time).toBeLessThan(slider.endTime);
    expect(soundActionFor(tail, beatmap)).toBeNull();

    const end = eventsOf('sliderEnd')[0]!;
    expect(end.time).toBe(slider.endTime);
    expect(soundActionFor(end, beatmap)).toEqual({ type: 'hit', info: slider.edgeSounds[3] });
    expect(soundActionFor({ ...end, tailHit: false }, beatmap)).toBeNull();
  });

  it('is silent for missed slider points', () => {
    for (const point of eventsOf('sliderPoint')) {
      expect(soundActionFor({ ...point, hit: false }, beatmap)).toBeNull();
    }
  });

  it('plays the object hit sound for a hit circle and spinner, nothing for a slider or a miss', () => {
    const [circle, sliderJudgement, spinner] = eventsOf('judgement');
    expect(soundActionFor(circle!, beatmap)).toEqual({
      type: 'hit',
      info: beatmap.hitObjects[0]!.hitSound,
    });
    expect(sliderJudgement!.objectKind).toBe('slider');
    expect(soundActionFor(sliderJudgement!, beatmap)).toBeNull();
    expect(soundActionFor(spinner!, beatmap)).toEqual({
      type: 'hit',
      info: beatmap.hitObjects[2]!.hitSound,
    });
    expect(soundActionFor({ ...circle!, result: 0 }, beatmap)).toBeNull();
    expect(soundActionFor({ ...spinner!, result: 0 }, beatmap)).toBeNull();
  });

  it('plays spinnerbonus for bonus rotations only', () => {
    const spins = eventsOf('spinnerSpin');
    const bonus = spins.filter((event) => event.bonus);
    const plain = spins.filter((event) => !event.bonus);
    expect(bonus.length).toBeGreaterThan(0);
    expect(plain.length).toBeGreaterThan(0);
    for (const event of bonus) {
      expect(soundActionFor(event, beatmap)).toEqual({ type: 'skin', name: 'spinnerbonus' });
    }
    for (const event of plain) expect(soundActionFor(event, beatmap)).toBeNull();
  });

  it('plays combobreak only when more than 20 combo is lost', () => {
    const at = (combo: number): SoundAction | null =>
      soundActionFor({ type: 'comboBreak', time: 0, combo }, beatmap);
    expect(COMBO_BREAK_SOUND_COMBO).toBe(20);
    expect(at(1)).toBeNull();
    expect(at(20)).toBeNull();
    expect(at(21)).toEqual({ type: 'skin', name: 'combobreak' });
  });

  it('plays failsound on failing and nothing for the remaining events', () => {
    expect(soundActionFor({ type: 'failed', time: 0 }, beatmap)).toEqual({
      type: 'skin',
      name: 'failsound',
    });
    expect(soundActionFor({ type: 'completed', time: 0 }, beatmap)).toBeNull();
    // A play that goes on after failing is only marked: no failure sound.
    expect(soundActionFor({ type: 'markedFailed', time: 0 }, beatmap)).toBeNull();
    expect(
      soundActionFor({ type: 'shake', time: 0, objectIndex: 0, reason: 'early' }, beatmap),
    ).toBeNull();
    for (const event of eventsOf('sliderTracking')) {
      expect(soundActionFor(event, beatmap)).toBeNull();
    }
  });

  it('ignores events that point at no such object', () => {
    const end = eventsOf('sliderEnd')[0]!;
    expect(soundActionFor({ ...end, objectIndex: 0 }, beatmap)).toBeNull();
    expect(soundActionFor({ ...end, objectIndex: 99 }, beatmap)).toBeNull();
  });
});

describe('playing a sound action', () => {
  it('calls the matching method of the hit sound player, with the start time', () => {
    const calls: unknown[][] = [];
    const player = {
      playHitSound: (...args: unknown[]) => void calls.push(['hit', ...args]),
      playSliderTick: (...args: unknown[]) => void calls.push(['tick', ...args]),
      playSkinSound: (...args: unknown[]) => void calls.push(['skin', ...args]),
    } as unknown as HitSoundPlayer;
    playSoundAction(player, { type: 'hit', info: slider.edgeSounds[1]! }, 2.5);
    playSoundAction(player, { type: 'tick', info: slider.hitSound }, 3);
    playSoundAction(player, { type: 'skin', name: 'combobreak' });
    expect(calls).toEqual([
      ['hit', slider.edgeSounds[1], 2.5],
      ['tick', slider.hitSound, 3],
      ['skin', 'combobreak', undefined],
    ]);
  });
});

describe('the sound timeline', () => {
  it('lists the sounding events in time order, keeping the order of equal times', () => {
    const late: GameEvent = { type: 'failed', time: 900 };
    const early: GameEvent = { type: 'comboBreak', time: 100, combo: 50 };
    const silent: GameEvent = { type: 'completed', time: 50 };
    const same: GameEvent = { type: 'failed', time: 100 };
    expect(soundTimeline([late, silent, early, same], beatmap)).toEqual([
      { time: 100, action: { type: 'skin', name: 'combobreak' } },
      { time: 100, action: { type: 'skin', name: 'failsound' } },
      { time: 900, action: { type: 'skin', name: 'failsound' } },
    ]);
  });
});
