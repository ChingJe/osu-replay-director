import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ContextClock } from '../src/audio/context-clock.ts';
import type { AudioContextLike } from '../src/audio/context.ts';
import { MusicPlayer, loadAudioBuffer } from '../src/audio/music-player.ts';
import { FakeContext, buffer } from './fake-audio.ts';

/** Compile-time check: the real Web Audio context satisfies the structural type. */
export const acceptsRealContext = (context: AudioContext): AudioContextLike => context;

/**
 * A context whose `currentTime` advances by `quantum` in audio callbacks that
 * happen every `quantum` of real time, each displaced by `jitter()` ms.
 * `trueTime` is the context time of an ideal, jitter-free, continuous clock.
 */
class CallbackContext extends FakeContext {
  private raw = 0;
  private callbacks = 0;
  private nextCallback: number;
  private readonly jitter: () => number;

  constructor(quantum: number, jitter: () => number = () => 0) {
    super();
    this.quantum = quantum;
    this.jitter = jitter;
    this.origin = this.perf;
    this.nextCallback = this.perf;
  }

  override get currentTime(): number {
    return this.raw;
  }

  override advance(ms: number): void {
    this.perf += ms;
    while (this.nextCallback <= this.perf) {
      this.callbacks++;
      this.raw = this.callbacks * this.quantum;
      this.nextCallback = this.origin + this.callbacks * this.quantum * 1000 + this.jitter();
    }
  }
}

/** Deterministic pseudo-random numbers in -1..1. */
function noise(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return (state / 4294967296) * 2 - 1;
  };
}

/** The scheduling lead of the player, in seconds. */
const LEAD = 0.02;

describe('ContextClock', () => {
  it('follows a continuous context exactly', () => {
    const context = new FakeContext();
    const clock = new ContextClock(context, { now: context.now });
    expect(clock.now()).toBeCloseTo(4, 9);
    context.advance(250);
    expect(clock.now()).toBeCloseTo(4.25, 9);
  });

  it('converts performance timestamps, never into the future', () => {
    const context = new FakeContext();
    const clock = new ContextClock(context, { now: context.now });
    expect(clock.timeAt(context.perf - 40)).toBeCloseTo(3.96, 9);
    expect(clock.timeAt(context.perf + 40)).toBeCloseTo(4, 9);
  });

  it('smooths out the steps of currentTime', () => {
    const context = new FakeContext();
    context.quantum = 0.01;
    const clock = new ContextClock(context, { now: context.now });

    // Sample at an interval that visits many phases of the 10 ms step.
    for (let i = 0; i < 200; i++) {
      context.advance(6.9);
      clock.now();
    }
    let worst = 0;
    let worstRaw = 0;
    let previous = clock.now();
    for (let i = 0; i < 500; i++) {
      context.advance(6.9);
      const time = clock.now();
      expect(time).toBeGreaterThan(previous);
      expect(time).toBeGreaterThanOrEqual(context.currentTime);
      previous = time;
      worst = Math.max(worst, Math.abs(time - context.trueTime));
      worstRaw = Math.max(worstRaw, Math.abs(context.currentTime - context.trueTime));
    }
    expect(worstRaw).toBeGreaterThan(0.008);
    expect(worst).toBeLessThan(0.0015);
  });

  it('returns raw currentTime when smoothing is off', () => {
    const context = new FakeContext();
    context.quantum = 0.01;
    const clock = new ContextClock(context, { now: context.now, smoothing: false });
    for (let i = 0; i < 50; i++) {
      context.advance(3.3);
      expect(clock.now()).toBe(context.currentTime);
    }
    const raw = context.currentTime;
    expect(clock.timeAt(context.perf - 20)).toBeCloseTo(raw - 0.02, 9);
  });

  it('is frozen while the context is not running and resyncs afterwards', () => {
    const context = new FakeContext();
    const clock = new ContextClock(context, { now: context.now });
    expect(clock.now()).toBeCloseTo(4, 9);

    context.state = 'suspended';
    context.frozenAt = 4;
    context.advance(3000);
    expect(clock.now()).toBe(4);
    expect(clock.timeAt(context.perf - 500)).toBe(4);

    // Resumed: the context continues from where it stopped.
    context.state = 'running';
    context.frozenAt = null;
    context.origin += 3000;
    expect(clock.now()).toBeCloseTo(4, 9);
    context.advance(100);
    expect(clock.now()).toBeCloseTo(4.1, 9);
  });

  it('resyncs after the audio clock stalls', () => {
    const context = new FakeContext();
    const clock = new ContextClock(context, { now: context.now });
    for (let i = 0; i < 20; i++) {
      context.advance(10);
      clock.now();
    }
    const before = clock.now();
    // The device stalls for 300 ms without the context leaving the running state.
    context.origin += 300;
    context.advance(300);
    // The clock holds (it never goes back) and timestamps map to the stalled time.
    expect(clock.now()).toBe(before);
    expect(clock.timeAt(context.perf)).toBeCloseTo(context.currentTime, 9);
    context.advance(50);
    expect(clock.now()).toBeCloseTo(context.currentTime, 9);
    expect(clock.now()).toBeCloseTo(before + 0.05, 9);
  });

  for (const quantum of [0.128, 0.256]) {
    for (const poll of [6.9, 16.67, 33.4]) {
      it(`handles ${quantum * 1000} ms steps polled every ${poll} ms`, () => {
        const context = new CallbackContext(quantum);
        const clock = new ContextClock(context, { now: context.now });
        let previous = clock.now();
        const settleAfter = context.perf + 20 * quantum * 1000;
        let worst = 0;
        for (let i = 0; i < 3000; i++) {
          context.advance(poll);
          const time = clock.now();
          expect(time).toBeGreaterThanOrEqual(previous);
          expect(time).toBeGreaterThanOrEqual(context.currentTime);
          expect(time).toBeLessThanOrEqual(context.trueTime + quantum + 1e-9);
          if (context.perf > settleAfter) {
            // No resets, no holds: the clock moves on every read.
            expect(time).toBeGreaterThan(previous);
            expect(time - previous).toBeLessThan((poll * 2) / 1000);
            worst = Math.max(worst, Math.abs(time - (context.trueTime + quantum)));
          }
          previous = time;
        }
        // Within one poll interval of the audio timeline (the raw clock is off by up to a step).
        expect(worst).toBeLessThan(poll / 1000 + 0.002);
      });
    }
  }

  for (const [quantum, jitterMs] of [
    [0.01, 3],
    [0.128, 25],
    [0.256, 40],
  ] as const) {
    it(`handles ${quantum * 1000} ms steps with ±${jitterMs} ms of callback jitter`, () => {
      const random = noise(quantum * 1000 + jitterMs);
      const context = new CallbackContext(quantum, () => random() * jitterMs);
      const clock = new ContextClock(context, { now: context.now });
      const pollNoise = noise(7);
      let previous = clock.now();
      const settleAfter = context.perf + 40 * quantum * 1000;
      for (let i = 0; i < 6000; i++) {
        // Irregular polling as well, 4..20 ms.
        const poll = 12 + pollNoise() * 8;
        context.advance(poll);
        const time = clock.now();
        expect(time).toBeGreaterThanOrEqual(previous);
        expect(time).toBeGreaterThanOrEqual(context.currentTime);
        if (context.perf > settleAfter) {
          expect(time).toBeGreaterThan(previous);
          // The estimate follows the earliest callbacks: ahead of the ideal
          // line by at most the jitter, behind it by little.
          const error = time - (context.trueTime + quantum);
          expect(error).toBeLessThan(jitterMs / 1000 + 0.001);
          expect(error).toBeGreaterThan(-(jitterMs / 1000) - 0.022);
          // Timestamps of past events map consistently.
          expect(clock.timeAt(context.perf - 5)).toBeCloseTo(clock.timeAt(context.perf) - 0.005, 9);
        }
        previous = time;
      }
    });
  }

  it('forgets an oversized step observed across a main-thread hitch', () => {
    const context = new CallbackContext(0.01);
    const clock = new ContextClock(context, { now: context.now });
    for (let i = 0; i < 100; i++) {
      context.advance(6.9);
      clock.now();
    }
    // One read arrives 2 s late: the step looks like 2 s.
    context.advance(2000);
    clock.now();
    for (let i = 0; i < 400; i++) {
      context.advance(6.9);
      clock.now();
    }
    // A 300 ms stall is detected again.
    const stalledAt = context.currentTime;
    context.perf += 300;
    expect(clock.timeAt(context.perf)).toBe(stalledAt);
  });

  for (const gap of [10, 120]) {
    for (const rate of [1, 0.9, 0.5, 0.34]) {
      it(`starts again after ${gap} s without reads in which the context ran at ${rate}x`, () => {
        const context = new FakeContext();
        const clock = new ContextClock(context, { now: context.now });
        for (let i = 0; i < 300; i++) {
          context.advance(16.7);
          clock.now();
        }
        // No frames (a hidden window), and the audio clock loses time against the system clock.
        context.advance(gap * 1000);
        context.origin += (1 - rate) * gap * 1000;
        let previous = clock.now();
        expect(previous - context.currentTime).toBeLessThanOrEqual(0.02);
        expect(previous).toBeGreaterThanOrEqual(context.currentTime);
        for (let i = 0; i < 10; i++) {
          context.advance(16.7);
          const time = clock.now();
          expect(time).toBeGreaterThan(previous);
          expect(time - context.currentTime).toBeLessThanOrEqual(0.02);
          previous = time;
        }
      });
    }
  }

  it('follows an audio clock that runs slower than the system clock', () => {
    const context = new FakeContext();
    const clock = new ContextClock(context, { now: context.now });
    for (let i = 0; i < 1000; i++) {
      // 0.1 % slow: the context loses 10 us every 10 ms.
      context.advance(10);
      context.origin += 0.01;
      expect(Math.abs(clock.now() - context.trueTime)).toBeLessThan(1e-6);
    }
  });
});

describe('MusicPlayer', () => {
  let context: FakeContext;
  let player: MusicPlayer;
  /** Context time at the start of each test. */
  let t0: number;

  beforeEach(() => {
    context = new FakeContext();
    player = new MusicPlayer(context, { now: context.now });
    player.setBuffer(buffer(10));
    t0 = context.currentTime;
  });

  it('plays the volume times the mix gain, and the volume stays what was set', () => {
    player.setVolume(0.5);
    player.setMix(0.5);
    expect(context.gains[0]!.gain.value).toBeCloseTo(0.25, 9);
    expect(player.volume).toBe(0.5);
    // A new volume keeps the mix; a new mix keeps the volume.
    player.setVolume(0.8);
    expect(context.gains[0]!.gain.value).toBeCloseTo(0.4, 9);
    player.setMix(0);
    expect(context.gains[0]!.gain.value).toBe(0);
    expect(player.volume).toBe(0.8);
  });

  it('routes through a gain node to the destination', () => {
    expect(context.gains).toHaveLength(1);
    expect(context.gains[0]!.outputs).toEqual([context.destination]);
    player.start(0);
    expect(context.sources[0]!.outputs).toEqual([context.gains[0]]);
  });

  it('is stopped at time 0 before start', () => {
    expect(player.isPlaying).toBe(false);
    expect(player.currentTime()).toBe(0);
    context.advance(500);
    expect(player.currentTime()).toBe(0);
    expect(context.sources).toHaveLength(0);
  });

  it('starts from a position inside the audio', () => {
    player.start(1500);
    expect(player.isPlaying).toBe(true);
    expect(player.currentTime()).toBeCloseTo(1500, 6);
    expect(context.sources).toHaveLength(1);
    const { when, offset } = context.sources[0]!.started!;
    // The source starts a moment later, at the position the clock has by then.
    expect(when).toBeCloseTo(t0 + LEAD, 9);
    expect(offset).toBeCloseTo(1.5 + LEAD, 9);

    context.advance(750);
    expect(player.currentTime()).toBeCloseTo(2250, 6);
  });

  it('starts at a negative time: the clock runs and the audio joins at 0', () => {
    player.start(-2000);
    expect(player.currentTime()).toBeCloseTo(-2000, 6);
    const { when, offset } = context.sources[0]!.started!;
    expect(when).toBeCloseTo(t0 + 2, 9);
    expect(offset).toBe(0);

    context.advance(500);
    expect(player.currentTime()).toBeCloseTo(-1500, 6);
    context.advance(1500);
    expect(player.currentTime()).toBeCloseTo(0, 6);
    context.advance(1000);
    expect(player.currentTime()).toBeCloseTo(1000, 6);
    expect(context.sources).toHaveLength(1);
  });

  it.each([90, -15])('plays %d ms further in its file, and the clock is as without', (ms) => {
    let fileOffset = 0;
    const moved = new MusicPlayer(context, { now: context.now, fileOffset: () => fileOffset });
    moved.setBuffer(buffer(10));
    fileOffset = ms;
    const startOf = (time: number) => {
      const before = context.sources.length;
      moved.start(time);
      expect(moved.currentTime()).toBeCloseTo(time, 6);
      return context.sources[before]!.started!;
    };
    expect(startOf(1500).offset).toBeCloseTo(1.5 + LEAD + ms / 1000, 9);
    expect(moved.contextTimeAt(1600)).toBeCloseTo(context.currentTime + 0.1, 9);
    expect(startOf(-2000)).toEqual({
      when: expect.closeTo(context.currentTime + 2 - ms / 1000, 9) as number,
      offset: 0,
    });
    moved.setRate(0.75);
    const { offset } = startOf(3000);
    expect(offset).toBeCloseTo(3 + LEAD * 0.75 + ms / 1000, 9);
  });

  it('handles a lead-in shorter than the scheduling lead', () => {
    player.start(-5);
    const { when, offset } = context.sources[0]!.started!;
    expect(when).toBeCloseTo(t0 + LEAD, 9);
    expect(offset).toBeCloseTo(LEAD - 0.005, 9);
  });

  it('pauses and resumes at the same time', () => {
    player.start(-1000);
    context.advance(400);
    player.pause();
    expect(player.isPlaying).toBe(false);
    expect(context.sources[0]!.stopped).toBe(true);
    expect(player.currentTime()).toBeCloseTo(-600, 6);

    context.advance(5000);
    expect(player.currentTime()).toBeCloseTo(-600, 6);

    const resumeAt = context.currentTime;
    player.resume();
    expect(player.currentTime()).toBeCloseTo(-600, 6);
    expect(context.sources).toHaveLength(2);
    expect(context.sources[1]!.started!.when).toBeCloseTo(resumeAt + 0.6, 9);
    expect(context.sources[1]!.started!.offset).toBe(0);

    context.advance(1600);
    expect(player.currentTime()).toBeCloseTo(1000, 6);
    player.pause();
    context.advance(100);
    const again = context.currentTime;
    player.resume();
    expect(context.sources[2]!.started).toEqual({
      when: expect.closeTo(again + LEAD, 9),
      offset: expect.closeTo(1 + LEAD, 9),
    });
  });

  it('resumes on time after a long gap without reads in which the context lost time', () => {
    player.start(0);
    for (let i = 0; i < 100; i++) {
      context.advance(16.7);
      player.currentTime();
    }
    player.pause();
    // Hidden for 60 s, the audio clock running at half speed meanwhile.
    context.advance(60_000);
    context.origin += 30_000;
    // Back, and paused for 2 s of frames before play.
    for (let i = 0; i < 120; i++) {
      context.advance(16.7);
      player.currentTime();
    }
    const position = player.currentTime();
    player.resume();
    expect(player.contextTimeAt(position)! - context.currentTime).toBeLessThanOrEqual(0.02);
    context.advance(16.7);
    expect(player.currentTime()).toBeGreaterThan(position);
  });

  it('ignores redundant pause and resume calls', () => {
    player.start(0);
    player.resume();
    expect(context.sources).toHaveLength(1);
    player.pause();
    player.pause();
    player.resume();
    expect(context.sources).toHaveLength(2);
  });

  it('seeks while playing', () => {
    player.start(-3000);
    context.advance(200);
    const seekAt = context.currentTime;
    player.seek(4000);
    expect(player.isPlaying).toBe(true);
    expect(player.currentTime()).toBeCloseTo(4000, 6);
    expect(context.sources[0]!.stopped).toBe(true);
    expect(context.sources[1]!.started).toEqual({
      when: expect.closeTo(seekAt + LEAD, 9),
      offset: expect.closeTo(4 + LEAD, 9),
    });
    context.advance(100);
    expect(player.currentTime()).toBeCloseTo(4100, 6);
  });

  it('seeks to a negative time (skip into the lead-in)', () => {
    player.start(-5000);
    context.advance(1000);
    const seekAt = context.currentTime;
    player.seek(-800);
    expect(player.currentTime()).toBeCloseTo(-800, 6);
    expect(context.sources[1]!.started).toEqual({
      when: expect.closeTo(seekAt + 0.8, 9),
      offset: 0,
    });
  });

  it('seeks while paused without starting playback', () => {
    player.start(0);
    player.pause();
    player.seek(2500);
    expect(player.isPlaying).toBe(false);
    expect(context.activeSources).toHaveLength(0);
    expect(player.currentTime()).toBe(2500);
    const resumeAt = context.currentTime;
    player.resume();
    expect(context.sources[1]!.started!.when).toBeCloseTo(resumeAt + LEAD, 9);
    expect(context.sources[1]!.started!.offset).toBeCloseTo(2.5 + LEAD, 9);
  });

  it('plays at rate 1.5: beatmap time advances 1.5x and lead-in shrinks in real time', () => {
    player.setRate(1.5);
    player.start(-3000);
    const source = context.sources[0]!;
    expect(source.playbackRate.value).toBe(1.5);
    expect(source.started!.when).toBeCloseTo(t0 + 2, 9);
    expect(source.started!.offset).toBe(0);

    context.advance(1000);
    expect(player.currentTime()).toBeCloseTo(-1500, 6);
    context.advance(1000);
    expect(player.currentTime()).toBeCloseTo(0, 6);
    context.advance(1000);
    expect(player.currentTime()).toBeCloseTo(1500, 6);

    player.pause();
    const resumeAt = context.currentTime;
    player.resume();
    // The buffer position after the lead accounts for the rate.
    expect(context.sources[1]!.started!.when).toBeCloseTo(resumeAt + LEAD, 9);
    expect(context.sources[1]!.started!.offset).toBeCloseTo(1.5 + LEAD * 1.5, 9);
    expect(context.sources[1]!.playbackRate.value).toBe(1.5);
  });

  it('glides the rate of the playing source without stopping or starting one, the clock following it', () => {
    player.start(1000);
    context.advance(1000);
    const first = context.sources[0]!;
    // A wind-down over 1500 ms: the speed falls linearly to 0, so the song's time is t - t²/(2·1500).
    const total = 1500;
    const began = player.currentTime();
    let elapsed = 0;
    while (elapsed < 1200) {
      expect(player.glideRate(Math.max(1 / 32, 1 - elapsed / total))).toBe(true);
      context.advance(16);
      elapsed += 16;
      const expected = began + elapsed - (elapsed * elapsed) / (2 * total);
      // The rate is held for each 16 ms step: at most half a step's change in speed off.
      expect(Math.abs(player.currentTime() - expected)).toBeLessThan(8);
    }
    expect(context.sources).toHaveLength(1);
    expect(first.stopped).toBe(false);
    expect(first.playbackRate.value).toBeLessThan(0.3);
  });

  it('crossfades a stretched wind-down: the next rendering starts before the old one ends', () => {
    // DT that keeps the pitch: rate 1.5, pitch 1, so the audio is a stream of rendered pieces.
    player.setRate(1.5, 1);
    player.setBuffer(buffer(30));
    player.start(0);
    context.advance(500);
    const steps = 8;
    for (let step = 1; step <= steps; step++) {
      const factor = 1 - step / 10;
      const before = context.gains.length;
      const now = context.currentTime;
      player.crossfadeRate(1.5 * factor, factor);
      // A new stream node was made; the stream before it fades out as this one fades in.
      expect(context.gains.length).toBe(before + 1);
      const fresh = context.gains[before]!;
      const old = context.gains[before - 1]!;
      expect(fresh.gain.value).toBe(0);
      const start = now + LEAD;
      expect(fresh.gain.events).toEqual([
        { kind: 'set', value: 0, time: start },
        { kind: 'ramp', value: 1, time: start + LEAD },
      ]);
      expect(old.gain.events.slice(-2)).toEqual([
        { kind: 'set', value: 1, time: start },
        { kind: 'ramp', value: 0, time: start + LEAD },
      ]);
      // No piece of the old stream is stopped before the new one has started: the stops are
      // scheduled at the end of the crossfade, and the new stream's first piece starts earlier.
      const stopped = context.sources.filter((source) => source.stopAt !== undefined);
      expect(stopped.length).toBeGreaterThan(0);
      const pieces = context.sources.filter((each) => each.outputs.includes(old));
      expect(pieces.length).toBeGreaterThan(0);
      for (const source of pieces) {
        // Stopped later, at the end of the crossfade; an immediate stop (no time) is a hard cut.
        // Only the last step's old stream still plays; the ones before were let go (stopped).
        if (source.stopAt !== undefined)
          expect(source.stopAt).toBeGreaterThanOrEqual(start + LEAD - 1e-9);
        else expect(source.stopped).toBe(false);
      }
      const first = context.sources.find((source) => source.outputs.includes(fresh))!;
      expect(first.started!.when).toBeCloseTo(start, 6);
      context.advance(100);
    }
    // The clock was never moved by the crossfades.
    expect(player.currentTime()).toBeGreaterThan(0);
  });

  it('refuses another step until the last one has faded in, and leaves both renderings playing', () => {
    player.setRate(1.5, 1);
    player.setBuffer(buffer(30));
    player.start(0);
    context.advance(500);
    expect(player.crossfadeRate(1.2, 0.8)).toBe(true);
    const old = context.sources.filter((source) => source.outputs.includes(context.gains[1]!));
    context.advance(30);
    const made = context.sources.length;
    expect(player.crossfadeRate(0.9, 0.6)).toBe(false);
    expect(context.sources).toHaveLength(made);
    for (const source of old) expect(source.stopAt).toBeGreaterThan(context.currentTime);
    context.advance(11);
    expect(player.crossfadeRate(0.9, 0.6)).toBe(true);
  });

  it('stops the fading old rendering at once on a pause inside the crossfade window', () => {
    player.setRate(1.5, 1);
    player.setBuffer(buffer(30));
    player.start(0);
    context.advance(500);
    player.crossfadeRate(1.2, 0.8);
    const old = context.gains[1]!;
    const oldPieces = context.sources.filter((source) => source.outputs.includes(old));
    expect(oldPieces.length).toBeGreaterThan(0);
    // Inside the window the old pieces only have a scheduled stop.
    for (const source of oldPieces) expect(source.stopAt).toBeGreaterThan(context.currentTime);
    context.advance(5);
    player.pause();
    for (const source of oldPieces) expect(source.stopAt).toBeUndefined();
    expect(old.outputs).toHaveLength(0);
    expect(context.activeSources).toHaveLength(0);
  });

  it('does not glide a paused player or a time-stretched one', () => {
    expect(player.glideRate(0.5)).toBe(false);
    player.setRate(1.5, 1);
    player.start(1000);
    expect(player.glideRate(0.5)).toBe(false);
  });

  it('does not glide a song that is scheduled and not heard yet: its start was worked out for the old rate', () => {
    player.start(-1000);
    context.advance(500);
    expect(player.glideRate(0.5)).toBe(false);
    expect(context.sources[0]!.playbackRate.value).toBe(1);
    context.advance(600);
    expect(player.glideRate(0.5)).toBe(true);
  });

  it('changes rate during playback without a jump in time', () => {
    player.start(1000);
    context.advance(1000);
    player.setRate(1.5);
    expect(player.currentTime()).toBeCloseTo(2000, 6);
    expect(context.sources[0]!.stopped).toBe(true);
    expect(context.sources[1]!.playbackRate.value).toBe(1.5);
    expect(context.sources[1]!.started!.offset).toBeCloseTo(2 + LEAD * 1.5, 9);
    context.advance(1000);
    expect(player.currentTime()).toBeCloseTo(3500, 6);
  });

  it('rejects invalid rates', () => {
    expect(() => player.setRate(0)).toThrow(RangeError);
    expect(() => player.setRate(-1)).toThrow(RangeError);
    expect(() => player.setRate(Number.NaN)).toThrow(RangeError);
  });

  it('keeps running past the end of the audio', () => {
    player.start(9000);
    context.advance(1001);
    context.sources[0]!.finish();
    expect(player.isPlaying).toBe(true);
    context.advance(4999);
    expect(player.currentTime()).toBeCloseTo(15000, 6);
  });

  it('starts beyond the end without creating a source', () => {
    player.start(12000);
    expect(context.sources).toHaveLength(0);
    context.advance(500);
    expect(player.currentTime()).toBeCloseTo(12500, 6);
    player.pause();
    player.resume();
    expect(context.sources).toHaveLength(0);
  });

  it('runs the clock without any audio', () => {
    const silent = new MusicPlayer(context, { now: context.now });
    silent.start(-500);
    context.advance(700);
    expect(silent.currentTime()).toBeCloseTo(200, 6);
    expect(context.sources).toHaveLength(0);

    // Audio that arrives late joins at the current position.
    const joinAt = context.currentTime;
    silent.setBuffer(buffer(10));
    expect(context.sources[0]!.started).toEqual({
      when: expect.closeTo(joinAt + LEAD, 9),
      offset: expect.closeTo(0.2 + LEAD, 9),
    });
    expect(silent.currentTime()).toBeCloseTo(200, 6);
  });

  it('settles the clock before start when polled, so the start has no catch-up', () => {
    context.quantum = 0.01;
    const stepped = new MusicPlayer(context, { now: context.now });
    for (let i = 0; i < 300; i++) {
      context.advance(6.9);
      expect(stepped.currentTime()).toBe(0);
    }
    stepped.start(0);
    const startPerf = context.perf;
    for (let i = 0; i < 100; i++) {
      context.advance(6.9);
      expect(Math.abs(stepped.currentTime() - (context.perf - startPerf))).toBeLessThan(1.5);
    }
  });

  for (const quantum of [0.128, 0.256]) {
    it(`never runs backwards on a context with ${quantum * 1000} ms steps`, () => {
      const random = noise(99);
      const coarse = new CallbackContext(quantum, () => random() * 20);
      const stepped = new MusicPlayer(coarse, { now: coarse.now });
      stepped.setBuffer(buffer(600));
      stepped.setRate(1.5);
      stepped.start(-1000);
      const startPerf = coarse.perf;
      let previous = stepped.currentTime();
      for (let i = 0; i < 4000; i++) {
        coarse.advance(6.9);
        const time = stepped.currentTime();
        expect(time).toBeGreaterThanOrEqual(previous);
        previous = time;
      }
      // Overall the clock ran at the playback rate (one step of start-up error allowed).
      const expected = -1000 + (coarse.perf - startPerf) * 1.5;
      expect(Math.abs(previous - expected)).toBeLessThan(quantum * 1000 * 1.5 + 40);
    });
  }

  it('stays frozen while the context is suspended', () => {
    context.state = 'suspended';
    context.frozenAt = context.currentTime;
    player.start(-1000);
    context.advance(2000);
    expect(player.currentTime()).toBeCloseTo(-1000, 6);
    const { when } = context.sources[0]!.started!;
    expect(when).toBeCloseTo(context.frozenAt + 1, 9);
  });

  it('stays paused, with nothing sounding, when the audio cannot be scheduled', () => {
    player.start(1000);
    context.advance(500);
    player.pause();
    const createSource = vi.spyOn(context, 'createBufferSource').mockImplementationOnce(() => {
      throw new Error('no source');
    });
    expect(() => player.resume()).toThrow('no source');
    expect(player.isPlaying).toBe(false);
    expect(player.contextTimeAt(0)).toBeNull();
    expect(context.activeSources).toHaveLength(0);
    context.advance(500);
    expect(player.currentTime()).toBeCloseTo(1500, 6);
    // The next resume plays on from where it was held.
    createSource.mockRestore();
    player.resume();
    expect(player.isPlaying).toBe(true);
    context.advance(100);
    expect(player.currentTime()).toBeCloseTo(1600, 6);
    expect(context.activeSources).toHaveLength(1);
  });

  it('is paused when a seek or a rate change cannot schedule the audio', () => {
    player.start(1000);
    const createSource = vi.spyOn(context, 'createBufferSource').mockImplementation(() => {
      throw new Error('no source');
    });
    expect(() => player.seek(2000)).toThrow('no source');
    expect(player.isPlaying).toBe(false);
    expect(player.currentTime()).toBe(2000);
    expect(() => player.start(3000)).toThrow('no source');
    expect(player.isPlaying).toBe(false);
    createSource.mockRestore();
    player.start(3000);
    vi.spyOn(context, 'createBufferSource').mockImplementationOnce(() => {
      throw new Error('no source');
    });
    context.advance(100);
    expect(() => player.setRate(1.5)).toThrow('no source');
    expect(player.isPlaying).toBe(false);
    expect(player.currentTime()).toBeCloseTo(3100, 6);
    expect(context.activeSources).toHaveLength(0);
  });

  it('forgets a source that ended by itself', () => {
    player.start(9900);
    const source = context.sources[0]!;
    source.finish();
    expect(source.outputs).toHaveLength(0);
    // Pausing afterwards must not stop it again.
    player.pause();
    expect(source.stopped).toBe(false);
  });

  describe('contextTimeAt', () => {
    it('maps beatmap times to the context times the clock reaches them at', () => {
      expect(player.contextTimeAt(1000)).toBeNull();
      player.start(1000);
      expect(player.contextTimeAt(1000)).toBeCloseTo(t0, 9);
      expect(player.contextTimeAt(1500)).toBeCloseTo(t0 + 0.5, 9);
      // An earlier time lies in the past.
      expect(player.contextTimeAt(800)).toBeCloseTo(t0 - 0.2, 9);
      // The clock really is there then.
      context.advance(500);
      expect(player.currentTime()).toBeCloseTo(1500, 6);
    });

    it('follows the rate: beatmap time passes faster than context time', () => {
      player.setRate(1.5);
      player.start(-1500);
      expect(player.contextTimeAt(0)).toBeCloseTo(t0 + 1, 9);
      // The audio's own start agrees: track time 0 is reached then.
      expect(context.sources[0]!.started!.when).toBeCloseTo(t0 + 1, 9);
    });

    it('is re-anchored by a seek, a rate change and a resume', () => {
      player.start(0);
      context.advance(200);
      const now = context.currentTime;
      player.setRate(2);
      expect(player.contextTimeAt(400)).toBeCloseTo(now + 0.1, 9);
      player.seek(5000);
      expect(player.contextTimeAt(5000)).toBeCloseTo(now, 9);
      player.pause();
      expect(player.contextTimeAt(5000)).toBeNull();
      context.advance(1000);
      player.resume();
      expect(player.contextTimeAt(5100)).toBeCloseTo(now + 1 + 0.05, 9);
    });
  });

  it('stops and disconnects on dispose', () => {
    player.start(0);
    player.dispose();
    expect(context.activeSources).toHaveLength(0);
    expect(context.gains[0]!.outputs).toHaveLength(0);
  });
});

describe('loadAudioBuffer', () => {
  it('fetches and decodes', async () => {
    const context = new FakeContext();
    context.decodedDuration = 93.5;
    const urls: string[] = [];
    const decoded = await loadAudioBuffer(context, '/api/x/audio.mp3', (url) => {
      urls.push(url);
      return Promise.resolve(new ArrayBuffer(16));
    });
    expect(urls).toEqual(['/api/x/audio.mp3']);
    expect(decoded.duration).toBe(93.5);
  });

  it('rejects when the fetch fails', async () => {
    const context = new FakeContext();
    await expect(
      loadAudioBuffer(context, '/missing', () => Promise.reject(new Error('HTTP 404'))),
    ).rejects.toThrow('HTTP 404');
  });
});
