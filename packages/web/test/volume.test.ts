/** The user's volumes: the gains they give, where they apply, and how they are stored. */
import { describe, expect, it } from 'vitest';
import { MusicPlayer } from '../src/audio/music-player.ts';
import { SampleBank } from '../src/audio/sample-bank.ts';
import {
  DEFAULT_VOLUME,
  INITIAL_STEP,
  applyVolume,
  audibleVolume,
  normalizePercent,
  volumeGain,
  volumeStep,
} from '../src/audio/volume.ts';
import type { StepState } from '../src/audio/volume.ts';
import { setMuted } from '../src/audio/volume-sync.ts';
import { DEFAULT_PREFS, parsePrefs } from '../src/prefs/prefs.ts';
import { listenGain } from '../src/studio/transport/listen-control.ts';
import { FakeContext, buffer } from './fake-audio.ts';

describe('volume gains', () => {
  it('turns percent into a gain, within 0..1', () => {
    expect(volumeGain(0)).toBe(0);
    expect(volumeGain(50)).toBe(0.5);
    expect(volumeGain(100)).toBe(1);
    expect(volumeGain(150)).toBe(1);
    expect(volumeGain(-5)).toBe(0);
    expect(volumeGain(Number.NaN)).toBe(0);
  });

  it('defaults to half the master volume, the music, the effects and the studio a little under full', () => {
    expect(DEFAULT_VOLUME).toEqual({ master: 50, music: 80, effects: 80, listen: 80 });
  });

  it('sets the master, music and effects gains on their nodes', () => {
    const context = new FakeContext();
    const master = context.createGain();
    const music = new MusicPlayer(context, { now: context.now, destination: master });
    const bank = new SampleBank(context, { destination: master });
    applyVolume(
      { master: 50, music: 80, effects: 25, listen: 80 },
      { master, music, effects: bank },
    );
    const [, musicGain, bankGain] = context.gains;
    expect(master.gain.value).toBe(0.5);
    expect(musicGain!.gain.value).toBeCloseTo(0.8, 9);
    expect(bankGain!.gain.value).toBe(0.25);
    // Without the effects loaded yet, the others are set all the same.
    applyVolume(
      { master: 100, music: 10, effects: 90, listen: 80 },
      { master, music, effects: null },
    );
    expect(master.gain.value).toBe(1);
    expect(musicGain!.gain.value).toBeCloseTo(0.1, 9);
    expect(bankGain!.gain.value).toBe(0.25);
  });

  it("multiplies a hit sound's own volume by the effects volume", async () => {
    const context = new FakeContext();
    const bank = new SampleBank(context, {
      fetchData: () => Promise.resolve(new ArrayBuffer(64)),
    });
    await bank.load('hit.wav');
    bank.setVolume(volumeGain(60));
    bank.play('hit.wav', 0.5);
    const [output, sampleGain] = context.gains;
    // The sample's gain feeds the bank's output: 0.5 x 0.6 in all.
    expect(sampleGain!.outputs).toEqual([output]);
    expect(sampleGain!.gain.value * output!.gain.value).toBeCloseTo(0.3, 9);
  });

  it('changes the music volume while it plays', () => {
    const context = new FakeContext();
    const music = new MusicPlayer(context, { now: context.now });
    music.setBuffer(buffer(10));
    music.start(0);
    music.setVolume(0.3);
    expect(context.gains[0]!.gain.value).toBe(0.3);
    expect(music.isPlaying).toBe(true);
    expect(context.activeSources).toHaveLength(1);
  });
});

describe('stored volumes', () => {
  it('are whole percents 0-100, and anything else takes the default', () => {
    expect(normalizePercent(42.4)).toBe(42);
    expect(normalizePercent(250)).toBe(100);
    expect(normalizePercent(-1)).toBe(0);
    expect(normalizePercent('50')).toBeNull();
    expect(
      parsePrefs({ volume: { master: 20, music: 'loud', effects: 120, listen: 33.3 } }).volume,
    ).toEqual({ master: 20, music: 80, effects: 100, listen: 33 });
    // Prefs saved before the studio had a listening volume of its own.
    expect(parsePrefs({ volume: { master: 20, music: 30, effects: 40 } }).volume.listen).toBe(80);
    expect(parsePrefs({ volume: { listen: 'loud' } }).volume.listen).toBe(80);
    expect(parsePrefs({ volume: 7 }).volume).toEqual(DEFAULT_PREFS.volume);
    // Prefs saved before there was a volume.
    expect(parsePrefs({ showHit300: true }).volume).toEqual(DEFAULT_VOLUME);
  });
});

describe("the studio's listening volume", () => {
  it('is a gain of its own, 80 % to start with, and 0 while it is muted', () => {
    expect(DEFAULT_PREFS.volume.listen).toBe(80);
    expect(listenGain(DEFAULT_PREFS.volume.listen)).toBe(0.8);
    expect(listenGain(0)).toBe(0);
    expect(listenGain(100)).toBe(1);
    setMuted('listen', true);
    try {
      expect(listenGain(80)).toBe(0);
    } finally {
      setMuted('listen', false);
    }
    expect(listenGain(80)).toBe(0.8);
  });
});

describe('audibleVolume', () => {
  it('silences a muted master or listening volume and nothing else', () => {
    const volume = { master: 50, music: 80, effects: 70, listen: 60 };
    expect(audibleVolume(volume, { master: false, listen: false })).toBe(volume);
    expect(audibleVolume(volume, { master: true, listen: false })).toEqual({
      ...volume,
      master: 0,
    });
    expect(audibleVolume(volume, { master: false, listen: true })).toEqual({
      ...volume,
      listen: 0,
    });
  });
});

describe('volumeStep', () => {
  /** Runs the steps `[amount, precise, at]` from `value`; the values after each. */
  function run(
    value: number,
    steps: readonly (readonly [number, boolean, number])[],
    from: StepState = INITIAL_STEP,
  ): number[] {
    const values: number[] = [];
    let state = from;
    for (const [amount, precise, at] of steps) {
      const result = volumeStep(state, value, amount, precise, at);
      state = result.state;
      value = result.value;
      values.push(value);
    }
    return values;
  }

  it('changes the volume by one percent for a single step, up or down', () => {
    expect(run(50, [[1, false, 1000]])).toEqual([51]);
    expect(run(50, [[-1, false, 1000]])).toEqual([49]);
  });

  it('speeds up in a quick run: 1, 1.8 and 3.24 steps (rounded to a whole percent)', () => {
    // 50 -> 51 -> 52.8 (53) -> 56.24 (56).
    expect(
      run(50, [
        [1, false, 1000],
        [1, false, 1050],
        [1, false, 1100],
      ]),
    ).toEqual([51, 53, 56]);
  });

  it('starts again from a single step after a pause of 150 ms', () => {
    // 150 ms between is still a run (x1.8), 151 ms is not.
    expect(
      run(50, [
        [1, false, 1000],
        [1, false, 1150],
      ]),
    ).toEqual([51, 53]);
    expect(
      run(50, [
        [1, false, 1000],
        [1, false, 1151],
      ]),
    ).toEqual([51, 52]);
  });

  it('never takes a step of more than five times the first', () => {
    const times = Array.from({ length: 10 }, (_, i) => [1, false, 1000 + i * 10] as const);
    const values = run(0, times);
    const steps = values.map((value, i) => value - (values[i - 1] ?? 0));
    expect(Math.max(...steps)).toBe(5);
    expect(steps.at(-1)).toBe(5);
  });

  it('adds up the small amounts of a touchpad and changes the volume once a whole percent is reached', () => {
    expect(
      run(50, [
        [0.3, true, 1000],
        [0.3, true, 1010],
        [0.4, true, 1020],
      ]),
    ).toEqual([50, 50, 51]);
    expect(
      run(50, [
        [-0.6, true, 1000],
        [-0.6, true, 1010],
      ]),
    ).toEqual([50, 49]);
  });

  it('drops what a touchpad scroll left over after a pause', () => {
    // 0.9 % is left over; a small scroll a minute later must not tip it over into a step.
    expect(
      run(50, [
        [0.9, true, 1000],
        [0.2, true, 61_000],
      ]),
    ).toEqual([50, 50]);
  });

  it('keeps the volume within 0 and 100', () => {
    expect(run(100, [[1, false, 1000]])).toEqual([100]);
    expect(run(0, [[-1, false, 1000]])).toEqual([0]);
    expect(
      run(98, [
        [1, false, 1000],
        [1, false, 1010],
        [1, false, 1020],
      ]),
    ).toEqual([99, 100, 100]);
  });
});
