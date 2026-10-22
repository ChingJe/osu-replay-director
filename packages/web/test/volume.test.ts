/** The user's volumes: the gains they give, where they apply, and how they are stored. */
import { describe, expect, it } from 'vitest';
import { MusicPlayer } from '../src/audio/music-player.ts';
import { SampleBank } from '../src/audio/sample-bank.ts';
import { DEFAULT_VOLUME, applyVolume, normalizePercent, volumeGain } from '../src/audio/volume.ts';
import { DEFAULT_PREFS, parsePrefs } from '../src/prefs.ts';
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

  it('defaults to half the master volume, the music and the effects a little under full', () => {
    expect(DEFAULT_VOLUME).toEqual({ master: 50, music: 80, effects: 80 });
  });

  it('sets the master, music and effects gains on their nodes', () => {
    const context = new FakeContext();
    const master = context.createGain();
    const music = new MusicPlayer(context, { now: context.now, destination: master });
    const bank = new SampleBank(context, { destination: master });
    applyVolume({ master: 50, music: 80, effects: 25 }, { master, music, effects: bank });
    const [, musicGain, bankGain] = context.gains;
    expect(master.gain.value).toBe(0.5);
    expect(musicGain!.gain.value).toBeCloseTo(0.8, 9);
    expect(bankGain!.gain.value).toBe(0.25);
    // Without the effects loaded yet, the others are set all the same.
    applyVolume({ master: 100, music: 10, effects: 90 }, { master, music, effects: null });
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
      parsePrefs(JSON.stringify({ volume: { master: 20, music: 'loud', effects: 120 } })).volume,
    ).toEqual({ master: 20, music: 80, effects: 100 });
    expect(parsePrefs(JSON.stringify({ volume: 7 })).volume).toEqual(DEFAULT_PREFS.volume);
    // Prefs saved before there was a volume.
    expect(parsePrefs(JSON.stringify({ showHit300: true })).volume).toEqual(DEFAULT_VOLUME);
  });
});
