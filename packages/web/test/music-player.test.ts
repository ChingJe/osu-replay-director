import { beforeEach, describe, expect, it } from 'vitest';
import { ContextClock } from '../src/audio/context-clock.ts';
import type { AudioContextLike } from '../src/audio/context.ts';
import { MusicPlayer, loadAudioBuffer } from '../src/audio/music-player.ts';
import { FakeContext, FakeGain, buffer } from './fake-audio.ts';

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

  it('changes rate during playback without a jump in time', () => {
    player.start(1000);
    context.advance(1000);
    player.setRate(1.5);
    expect(player.rate).toBe(1.5);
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

  it('adds the global offset to the track time', () => {
    player.setGlobalOffset(30);
    // Beatmap time 1000 is track time 970.
    player.start(1000);
    expect(player.currentTime()).toBeCloseTo(1000, 6);
    expect(context.sources[0]!.started!.offset).toBeCloseTo(0.97 + LEAD, 9);

    context.advance(100);
    expect(player.currentTime()).toBeCloseTo(1100, 6);
    // Changing the offset shifts the clock at once, the audio is untouched.
    player.setGlobalOffset(-20);
    expect(player.globalOffset).toBe(-20);
    expect(player.currentTime()).toBeCloseTo(1050, 6);
    expect(context.sources).toHaveLength(1);
  });

  it('applies the offset to negative start times', () => {
    player.setGlobalOffset(-50);
    // Beatmap time -1000 is track time -950: the audio starts 950 ms later.
    player.start(-1000);
    expect(context.sources[0]!.started!.when).toBeCloseTo(t0 + 0.95, 9);
    expect(player.currentTime()).toBeCloseTo(-1000, 6);
  });

  it('keeps running past the end of the audio and reports it', () => {
    player.start(9000);
    expect(player.ended).toBe(false);
    context.advance(999);
    expect(player.ended).toBe(false);
    context.sources[0]!.finish();
    context.advance(2);
    expect(player.ended).toBe(true);
    expect(player.isPlaying).toBe(true);
    context.advance(4999);
    expect(player.currentTime()).toBeCloseTo(15000, 6);
  });

  it('measures the end in track time when an offset is set', () => {
    player.setGlobalOffset(100);
    player.start(10050);
    expect(player.ended).toBe(false);
    context.advance(51);
    expect(player.ended).toBe(true);
  });

  it('starts beyond the end without creating a source', () => {
    player.start(12000);
    expect(context.sources).toHaveLength(0);
    context.advance(500);
    expect(player.currentTime()).toBeCloseTo(12500, 6);
    expect(player.ended).toBe(true);
    player.pause();
    player.resume();
    expect(context.sources).toHaveLength(0);
  });

  it('runs the clock without any audio', () => {
    const silent = new MusicPlayer(context, { now: context.now });
    expect(silent.durationMs).toBe(0);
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

  it('converts event timestamps to beatmap time', () => {
    player.start(1000);
    context.advance(500);
    expect(player.timeAtEvent(context.perf - 8)).toBeCloseTo(1492, 6);
    expect(player.timeAtEvent(context.perf)).toBeCloseTo(player.currentTime(), 6);
    // Not in the future, and not before the playback anchor.
    expect(player.timeAtEvent(context.perf + 100)).toBeCloseTo(1500, 6);
    expect(player.timeAtEvent(context.perf - 5000)).toBeCloseTo(1000, 6);
  });

  it('converts event timestamps with rate and offset', () => {
    player.setRate(1.5);
    player.setGlobalOffset(25);
    player.start(-2000);
    context.advance(1000);
    expect(player.currentTime()).toBeCloseTo(-500, 6);
    expect(player.timeAtEvent(context.perf - 10)).toBeCloseTo(-515, 6);
  });

  it('gives the held time for events while paused', () => {
    player.start(0);
    context.advance(300);
    player.pause();
    context.advance(300);
    expect(player.timeAtEvent(context.perf - 100)).toBeCloseTo(300, 6);
  });

  it('gives event times with sub-step precision on a stepping context', () => {
    context.quantum = 0.01;
    const stepped = new MusicPlayer(context, { now: context.now });
    stepped.start(0);
    const startPerf = context.perf;
    for (let i = 0; i < 300; i++) {
      context.advance(6.9);
      stepped.currentTime();
    }
    // The anchor itself was taken on a step, so allow that one-off error (< one step).
    const bias = stepped.currentTime() - (context.perf - startPerf);
    expect(Math.abs(bias)).toBeLessThan(10);
    for (let i = 0; i < 100; i++) {
      context.advance(6.9);
      const eventAt = context.perf - 3.3;
      const eventError = stepped.timeAtEvent(eventAt) - (eventAt - startPerf) - bias;
      const frameError = stepped.currentTime() - (context.perf - startPerf) - bias;
      expect(Math.abs(eventError)).toBeLessThan(1.5);
      expect(Math.abs(frameError)).toBeLessThan(1.5);
    }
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
      let worstEvent = 0;
      for (let i = 0; i < 4000; i++) {
        coarse.advance(6.9);
        const time = stepped.currentTime();
        expect(time).toBeGreaterThanOrEqual(previous);
        const eventTime = stepped.timeAtEvent(coarse.perf - 3);
        expect(eventTime).toBeLessThanOrEqual(time);
        if (i > 1000) worstEvent = Math.max(worstEvent, time - eventTime);
        previous = time;
      }
      // Events 3 ms old are 4.5 ms of beatmap time back at rate 1.5.
      expect(worstEvent).toBeCloseTo(4.5, 6);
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

  it('clamps the volume', () => {
    player.setVolume(0.4);
    expect(context.gains[0]!.gain.value).toBe(0.4);
    player.setVolume(3);
    expect(player.volume).toBe(1);
    player.setVolume(-1);
    expect(player.volume).toBe(0);
    player.setVolume(Number.NaN);
    expect(player.volume).toBe(0);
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

  describe('fadeOutAndStop', () => {
    it('ramps the playing audio down to silence, then stops and releases it', () => {
      player.setVolume(0.6);
      player.start(2000);
      context.advance(500);
      const source = context.sources[0]!;
      const tail = context.gains[0]!;
      const now = context.currentTime;

      player.fadeOutAndStop(300);
      expect(tail.automation).toEqual([
        { type: 'set', value: 0.6, time: now },
        { type: 'ramp', value: 0, time: now + 0.3 },
      ]);
      expect(source.stopped).toBe(true);
      expect(source.stoppedAt).toBeCloseTo(now + 0.3, 9);
      // Still connected while it fades.
      expect(source.outputs).toEqual([tail]);
      expect(tail.outputs).toEqual([context.destination]);

      source.finish();
      expect(source.outputs).toHaveLength(0);
      expect(tail.outputs).toHaveLength(0);
    });

    it('holds the clock at once, like a pause', () => {
      player.start(2000);
      context.advance(500);
      player.fadeOutAndStop(300);
      expect(player.isPlaying).toBe(false);
      expect(player.currentTime()).toBeCloseTo(2500, 6);
      context.advance(1000);
      expect(player.currentTime()).toBeCloseTo(2500, 6);
    });

    it('leaves the player at its volume on a fresh node, ready to start again while fading', () => {
      player.setVolume(0.6);
      player.start(2000);
      context.advance(500);
      player.fadeOutAndStop(300);

      expect(context.gains).toHaveLength(2);
      const fresh = context.gains[1]!;
      expect(fresh.gain.value).toBe(0.6);
      expect(fresh.automation).toEqual([]);
      expect(fresh.outputs).toEqual([context.destination]);
      expect(player.volume).toBe(0.6);

      // A retry: the new audio plays through the fresh node at full volume.
      player.start(-1000);
      context.advance(100);
      expect(player.isPlaying).toBe(true);
      expect(player.currentTime()).toBeCloseTo(-900, 6);
      expect(context.sources).toHaveLength(2);
      expect(context.sources[1]!.outputs).toEqual([fresh]);
      // Volume changes go to the new audio, not to the fading one.
      player.setVolume(0.2);
      expect(fresh.gain.value).toBe(0.2);
      expect(context.gains[0]!.gain.value).toBe(0.6);
    });

    it('lets the fading audio finish when the player is disposed right after', () => {
      player.start(2000);
      context.advance(500);
      player.fadeOutAndStop(300);
      const source = context.sources[0]!;
      player.dispose();
      expect(source.outputs).toEqual([context.gains[0]]);
      expect(context.gains[0]!.outputs).toEqual([context.destination]);
      expect(context.gains[1]!.outputs).toHaveLength(0);
      source.finish();
      expect(context.gains[0]!.outputs).toHaveLength(0);
    });

    it('keeps the playback rate of the fading audio', () => {
      player.setRate(1.5);
      player.start(0);
      context.advance(500);
      const source = context.sources[context.sources.length - 1]!;
      player.fadeOutAndStop(300);
      expect(source.playbackRate.value).toBe(1.5);
    });

    it('does nothing while not playing, and only holds the clock when no audio sounds', () => {
      player.fadeOutAndStop(300);
      expect(context.gains).toHaveLength(1);
      player.start(2000);
      player.pause();
      player.fadeOutAndStop(300);
      expect(context.gains).toHaveLength(1);

      // Past the end of the audio: the clock runs, nothing sounds.
      player.start(9900);
      context.sources[context.sources.length - 1]!.finish();
      context.advance(500);
      player.fadeOutAndStop(300);
      expect(player.isPlaying).toBe(false);
      expect(context.gains).toHaveLength(1);
    });

    it('stops at once while the context is not running: nothing is left to sound on resume', () => {
      for (const state of ['suspended', 'interrupted', 'closed']) {
        const stalled = new FakeContext();
        const other = new MusicPlayer(stalled, { now: stalled.now });
        other.setBuffer(buffer(10));
        other.start(2000);
        stalled.advance(500);
        stalled.state = state;
        stalled.frozenAt = stalled.currentTime;

        other.fadeOutAndStop(300);
        const source = stalled.sources[0]!;
        expect(source.stopped, state).toBe(true);
        expect(source.stoppedAt, state).toBeUndefined();
        expect(source.outputs, state).toHaveLength(0);
        expect(stalled.gains[0]!.automation, state).toEqual([]);
        expect(stalled.gains[0]!.outputs, state).toHaveLength(0);
        // The player itself is as after a running fade: held, on a fresh node.
        expect(other.isPlaying, state).toBe(false);
        expect(stalled.gains[1]!.outputs, state).toEqual([stalled.destination]);
      }
    });

    it('stops at once where the gain cannot be ramped', () => {
      const plain = new FakeContext();
      plain.createGain = () => {
        const gain = new FakeGain();
        Object.assign(gain.gain, { setValueAtTime: undefined, linearRampToValueAtTime: undefined });
        plain.gains.push(gain);
        return gain;
      };
      const other = new MusicPlayer(plain, { now: plain.now });
      other.setBuffer(buffer(10));
      other.start(0);
      plain.advance(100);
      other.fadeOutAndStop(300);
      expect(plain.sources[0]!.stopped).toBe(true);
      expect(plain.sources[0]!.stoppedAt).toBeUndefined();
      expect(plain.sources[0]!.outputs).toHaveLength(0);
      expect(plain.gains[0]!.outputs).toHaveLength(0);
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
