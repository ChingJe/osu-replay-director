import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MusicPlayer } from '../src/audio/music-player.ts';
import { FAKE_SAMPLE_RATE, FakeBuffer, FakeContext } from './fake-audio.ts';
import type { FakeSource } from './fake-audio.ts';

const SR = FAKE_SAMPLE_RATE;
/** The scheduling lead of the player, in seconds. */
const LEAD = 0.02;

/** Silence with a 400 Hz tone from `toneAt` seconds on, `seconds` long in all. */
function toneBuffer(seconds: number, toneAt: number): FakeBuffer {
  const buffer = new FakeBuffer(2, seconds * SR, SR);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = Math.round(toneAt * SR); i < data.length; i++) {
      data[i] = 0.5 * Math.sin((2 * Math.PI * 400 * i) / SR);
    }
  }
  return buffer;
}

/** The pieces of a stream: started, not stopped, in start order. */
function pieces(context: FakeContext): FakeSource[] {
  return context.activeSources
    .filter((source) => source.buffer instanceof FakeBuffer)
    .sort((a, b) => a.started!.when - b.started!.when);
}

/** Context time of the first sample of `pieces` louder than `threshold`. */
function firstSoundAt(list: FakeSource[], threshold = 0.05): number | null {
  for (const source of list) {
    const data = (source.buffer as FakeBuffer).getChannelData(0);
    const i = data.findIndex((v) => Math.abs(v) > threshold);
    if (i >= 0) return source.started!.when + i / SR;
  }
  return null;
}

describe('MusicPlayer with time-stretching', () => {
  let context: FakeContext;
  let player: MusicPlayer;
  let t0: number;

  beforeEach(() => {
    vi.useFakeTimers();
    context = new FakeContext();
    player = new MusicPlayer(context, { now: context.now });
    t0 = context.currentTime;
  });

  afterEach(() => {
    player.dispose();
    vi.useRealTimers();
  });

  /** Advances the context and the timers together. */
  function advance(ms: number): void {
    for (let done = 0; done < ms; done += 10) {
      context.advance(10);
      vi.advanceTimersByTime(10);
    }
  }

  it('plays pieces at rate 1, each starting where the previous ends', () => {
    player.setBuffer(toneBuffer(10, 0));
    player.setRate(1.5, 1);
    player.start(1000);
    const list = pieces(context);
    expect(list.length).toBeGreaterThan(1);
    expect(list[0]!.started!.when).toBeCloseTo(t0 + LEAD, 9);
    for (const source of list) {
      expect(source.playbackRate.value).toBe(1);
      expect(source.started!.offset).toBe(0);
      // A stream plays through a node of its own, which feeds the music's gain.
      expect(source.outputs).toEqual([context.gains[1]]);
      expect(context.gains[1]!.outputs).toEqual([context.gains[0]]);
    }
    for (let i = 1; i < list.length; i++) {
      const previous = list[i - 1]!;
      const end = previous.started!.when + (previous.buffer as FakeBuffer).length / SR;
      expect(list[i]!.started!.when).toBeCloseTo(end, 9);
    }
    // About a second is rendered at once (a stall right after the start
    // leaves no gap), then kept scheduled ahead; never the whole song.
    const scheduledTo = (list: FakeSource[]): number => {
      const last = list.at(-1)!;
      return last.started!.when + (last.buffer as FakeBuffer).length / SR;
    };
    expect(scheduledTo(list) - t0).toBeGreaterThan(1);
    expect(scheduledTo(list) - t0).toBeLessThan(1.3);
    advance(300);
    const later = pieces(context);
    expect(scheduledTo(later) - context.currentTime).toBeGreaterThan(0.9);
    expect(scheduledTo(later) - context.currentTime).toBeLessThan(1.3);
  });

  it('reads the song when the buffer or the speed is set, not when playback starts', () => {
    const song = toneBuffer(10, 0);
    const read = vi.spyOn(song, 'getChannelData');
    player.setRate(1.5, 1);
    player.setBuffer(song);
    expect(read).toHaveBeenCalledTimes(2);
    player.start(1000);
    player.seek(3000);
    player.pause();
    player.resume();
    expect(read).toHaveBeenCalledTimes(2);
    // The same speed again reuses what was read; a new one reads again.
    player.setRate(1.5, 1);
    expect(read).toHaveBeenCalledTimes(2);
    player.setRate(0.75, 1);
    expect(read).toHaveBeenCalledTimes(4);
  });

  it('starts every piece on a sample', () => {
    // A clock between two samples.
    context.advance(0.03);
    player.setBuffer(toneBuffer(10, 0));
    player.setRate(1.5, 1);
    player.start(1000);
    for (const source of pieces(context)) {
      const frames = source.started!.when * SR;
      expect(Math.abs(frames - Math.round(frames))).toBeLessThan(1e-6);
    }
    expect(pieces(context)[0]!.started!.when).toBeCloseTo(context.currentTime + LEAD, 4);
  });

  it('keeps the schedule topped up as the clock runs, without gaps', () => {
    player.setBuffer(toneBuffer(20, 0));
    player.setRate(0.75, 1);
    player.start(0);
    advance(5000);
    const all = context.sources
      .filter((source) => source.started !== null)
      .sort((a, b) => a.started!.when - b.started!.when);
    for (let i = 1; i < all.length; i++) {
      const previous = all[i - 1]!;
      const end = previous.started!.when + (previous.buffer as FakeBuffer).length / SR;
      expect(all[i]!.started!.when).toBeCloseTo(end, 9);
    }
    const last = all.at(-1)!;
    const scheduledTo = last.started!.when + (last.buffer as FakeBuffer).length / SR;
    expect(scheduledTo - context.currentTime).toBeGreaterThan(0.9);
    expect(player.currentTime()).toBeCloseTo(3750, 6);
  });

  for (const [rate, pitch] of [
    [1.5, 1],
    [0.75, 1],
    [1.2, 1.5],
  ] as const) {
    it(`plays the audio when the clock reaches it (rate ${rate}, pitch ${pitch})`, () => {
      // The tone starts 2 s into the track.
      player.setBuffer(toneBuffer(10, 2));
      player.setRate(rate, pitch);
      player.start(500);
      const expected = player.contextTimeAt(2000)!;
      advance(Math.ceil(((expected - t0) * 1000) / 250) * 250);
      const heard = firstSoundAt(
        context.sources
          .filter((s) => s.started !== null)
          .sort((a, b) => a.started!.when - b.started!.when),
      );
      expect(heard).not.toBeNull();
      // Within the stretching's search range and a frame's fade-in.
      expect(Math.abs(heard! - expected)).toBeLessThan(0.035);
    });
  }

  it('stops the pieces and the timer on pause, and starts again on resume', () => {
    player.setBuffer(toneBuffer(10, 0));
    player.setRate(1.5, 1);
    player.start(0);
    advance(300);
    player.pause();
    expect(pieces(context)).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
    const time = player.currentTime();
    advance(1000);
    const resumeAt = context.currentTime;
    player.resume();
    expect(pieces(context)[0]!.started!.when).toBeCloseTo(resumeAt + LEAD, 9);
    expect(player.currentTime()).toBeCloseTo(time, 6);
  });

  it('re-renders on a seek and on a rate change', () => {
    const song = toneBuffer(10, 6);
    player.setBuffer(song);
    player.setRate(1.5, 1);
    player.start(0);
    advance(200);
    // The tone, 1 s ahead in track time, is heard when the clock reaches it.
    player.seek(5000);
    advance(300);
    expect(Math.abs(firstSoundAt(pieces(context))! - player.contextTimeAt(6000)!)).toBeLessThan(
      0.035,
    );
    player.seek(5000);
    player.setRate(1.25, 1);
    advance(300);
    expect(Math.abs(firstSoundAt(pieces(context))! - player.contextTimeAt(6000)!)).toBeLessThan(
      0.035,
    );
    // Back to a plain source when the pitch follows the rate.
    player.setRate(1.5);
    expect(context.activeSources).toHaveLength(1);
    expect(context.activeSources[0]!.buffer).toBe(song);
    expect(context.activeSources[0]!.playbackRate.value).toBe(1.5);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('skips ahead to stay on the clock when the timer was held up', () => {
    player.setBuffer(toneBuffer(20, 8));
    player.setRate(2, 1);
    player.start(0);
    // The main thread stalls for 3 s: the context runs on, the timer does not.
    context.advance(3000);
    vi.advanceTimersByTime(100);
    const list = pieces(context).filter((source) => source.started!.when >= context.currentTime);
    expect(list[0]!.started!.when).toBeGreaterThanOrEqual(context.currentTime + 0.01);
    expect(list[0]!.started!.when).toBeLessThan(context.currentTime + 0.02);
    // And the audio is still where the clock is: the tone at 8 s is at real 4 s.
    advance(1000);
    const heard = firstSoundAt(
      context.sources
        .filter((s) => s.started !== null && s.started.when > t0 + 3)
        .sort((a, b) => a.started!.when - b.started!.when),
    );
    expect(Math.abs(heard! - player.contextTimeAt(8000)!)).toBeLessThan(0.035);
  });

  it('ends with the audio and then stops the timer', () => {
    player.setBuffer(toneBuffer(2, 0));
    player.setRate(1.5, 1);
    player.start(1000);
    advance(2000);
    expect(vi.getTimerCount()).toBe(0);
    const all = context.sources.filter((s) => s.started !== null);
    const frames = all.reduce((sum, s) => sum + (s.buffer as FakeBuffer).length, 0);
    expect(frames).toBe(Math.ceil((2 * SR - (1 + LEAD * 1.5) * SR) / 1.5));
    expect(player.currentTime()).toBeCloseTo(4000, 6);
  });

  it('waits for the lead-in before rendering', () => {
    player.setBuffer(toneBuffer(10, 0));
    player.setRate(0.75, 1);
    player.start(-3000);
    expect(pieces(context)).toHaveLength(0);
    advance(3500);
    expect(pieces(context)[0]!.started!.when).toBeCloseTo(t0 + 4, 9);
  });

  it('rejects invalid pitches', () => {
    expect(() => player.setRate(1.5, 0)).toThrow(RangeError);
    expect(() => player.setRate(1.5, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});
