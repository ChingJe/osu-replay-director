import { describe, expect, it } from 'vitest';
import { PREVIEW_RATE, PreviewStream, SEAM_FRAMES } from '../src/studio/preview/preview-stream.ts';
import { NORM_RAMP_FRAMES } from '../src/studio/preview/preview-stream-gains.ts';
import { limit } from '../src/studio/preview/preview-stream-parts.ts';
import type { JoinMode } from '../src/studio/preview/preview-stream.ts';
import { sine as sineWave } from '../../../test-support/pcm.ts';

/** A sine of `frequency` Hz from sample `from`, `count` samples long, on both channels. */
const sine = (from: number, count: number, frequency = 440, amplitude = 0.5): Float32Array =>
  sineWave({ sampleRate: PREVIEW_RATE, frequency, amplitude, from, frames: count });

function chunk(video: number, data: Float32Array, mode: JoinMode, gen = 1, mix = gen) {
  return { gen, mix, video, left: data, right: data.slice(), mode };
}

/** Reads `count` frames of the stream's left channel. */
function play(stream: PreviewStream, count: number): Float32Array {
  const left = new Float32Array(count);
  const right = new Float32Array(count);
  stream.read(left, right, count);
  return left;
}

/** The largest step between neighbouring samples. */
function steepest(samples: Float32Array): number {
  let max = 0;
  for (let i = 1; i < samples.length; i++)
    max = Math.max(max, Math.abs(samples[i]! - samples[i - 1]!));
  return max;
}

/** The longest run of samples that are all quieter than `level`. */
function longestQuiet(samples: Float32Array, level: number): number {
  let best = 0;
  let run = 0;
  for (const value of samples) {
    run = Math.abs(value) < level ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/** The steepest step a sine of the test's frequency and amplitude makes by itself. */
const NATURAL_STEP = 0.5 * 2 * Math.PI * (440 / PREVIEW_RATE) + 1e-4;

/** A stream playing, with a steady sine written to it and read for a while. */
function steady(frames = 12_000): { stream: PreviewStream; heard: Float32Array } {
  const stream = new PreviewStream();
  stream.push(chunk(1000, sine(1000, frames), 'append'));
  stream.setPlaying(true);
  // Past the ramp up.
  const heard = play(stream, SEAM_FRAMES * 4);
  return { stream, heard };
}

describe('PreviewStream', () => {
  it('plays what it is given in order and says where in the video it is', () => {
    const stream = new PreviewStream();
    expect(stream.video).toBeNull();
    stream.push(chunk(5000, sine(5000, 2000), 'append'));
    stream.push(chunk(7000, sine(7000, 2000), 'append'));
    stream.setPlaying(true);
    play(stream, SEAM_FRAMES);
    expect(stream.video).toBe(5000 + SEAM_FRAMES);
    const rest = play(stream, 3000);
    // Past the ramp up, it is the sine itself, across the two chunks.
    const expected = sine(5000 + SEAM_FRAMES, 3000);
    for (let i = 0; i < 3000; i++) expect(rest[i]).toBeCloseTo(expected[i]!, 6);
    expect(stream.video).toBe(5000 + SEAM_FRAMES + 3000);
    expect(stream.buffered).toBe(4000 - SEAM_FRAMES - 3000);
  });

  it('stands still while paused and ramps instead of cutting off', () => {
    const { stream } = steady();
    const before = stream.video;
    stream.setPlaying(false);
    const fading = play(stream, SEAM_FRAMES * 2);
    expect(steepest(fading)).toBeLessThan(NATURAL_STEP + 0.5 / SEAM_FRAMES);
    // The ramp's end is silent, and the position stops once it is.
    expect(Math.abs(fading.at(-1)!)).toBe(0);
    const stopped = stream.video;
    expect(stopped! - before!).toBeLessThanOrEqual(SEAM_FRAMES + 1);
    expect(play(stream, 2000).every((value) => value === 0)).toBe(true);
    expect(stream.video).toBe(stopped);
    // Playing again ramps up, from where it stopped.
    stream.setPlaying(true);
    const resumed = play(stream, SEAM_FRAMES * 2);
    expect(steepest(resumed)).toBeLessThan(NATURAL_STEP + 0.5 / SEAM_FRAMES);
    expect(stream.video).toBe(stopped! + SEAM_FRAMES * 2 - 0);
  });

  it('moves without a click or a gap: the old sound ramps out, the new one ramps in', () => {
    const { stream, heard } = steady();
    // The playhead moves far away; its sound is another phase of the sine.
    stream.push(chunk(900_000, sine(33, 6000), 'seek'));
    const after = play(stream, 4000);
    const all = new Float32Array(heard.length + after.length);
    all.set(heard);
    all.set(after, heard.length);
    expect(steepest(all)).toBeLessThan(NATURAL_STEP + 0.5 / SEAM_FRAMES);
    // Nothing is silent for long: the two ramps meet, with a few quiet samples between them.
    // (No longer than two milliseconds: the ends of the two ramps and a zero crossing.)
    expect(longestQuiet(after, 0.01)).toBeLessThan(100);
    expect(stream.video).toBeGreaterThan(900_000);
    expect(stream.video).toBeLessThan(900_000 + 4000);
  });

  it('drops what is buffered when the playhead moves while paused, and plays the new sound', () => {
    const stream = new PreviewStream();
    stream.push(chunk(0, sine(0, 5000), 'append'));
    stream.push(chunk(70_000, sine(7, 5000), 'seek'));
    expect(stream.buffered).toBe(5000);
    expect(stream.video).toBe(70_000);
    stream.setPlaying(true);
    const heard = play(stream, SEAM_FRAMES * 3);
    expect(steepest(heard)).toBeLessThan(NATURAL_STEP + 0.5 / SEAM_FRAMES);
  });

  it('crosses an edit in over a seam without touching the sound before it', () => {
    const stream = new PreviewStream();
    const original = sine(0, 20_000);
    stream.push(chunk(0, original, 'append'));
    stream.setPlaying(true);
    const first = play(stream, 2000);
    // From video frame 6000 on, the sound is half as loud.
    const edited = sine(6000, 8000);
    for (let i = 0; i < edited.length; i++) edited[i]! *= 0.5;
    stream.push(chunk(6000, edited, 'splice', 2));
    const rest = play(stream, 12_000);
    // Before the seam: the original, exactly; after it: the edited sound.
    for (let i = 0; i < 4000; i++) expect(rest[i]).toBe(original[2000 + i]);
    for (let i = SEAM_FRAMES; i < 4000; i++) {
      expect(rest[4000 + i]).toBeCloseTo(edited[i]!, 6);
    }
    // The way over is smooth.
    const way = rest.subarray(4000 - 4, 4000 + SEAM_FRAMES + 4);
    expect(steepest(way)).toBeLessThan(NATURAL_STEP);
    expect(first.length).toBe(2000);
    expect(stream.gen).toBe(2);
    expect(stream.video).toBe(14_000);
  });

  it('crosses an edit identical to the sound it replaces without any change', () => {
    const stream = new PreviewStream();
    const whole = sine(0, 20_000);
    stream.push(chunk(0, whole, 'append'));
    stream.setPlaying(true);
    play(stream, SEAM_FRAMES);
    stream.push(chunk(5000, whole.slice(5000, 12_000), 'splice', 2));
    const heard = play(stream, 10_000);
    for (let i = 0; i < heard.length; i++) {
      expect(heard[i]).toBeCloseTo(whole[SEAM_FRAMES + i]!, 6);
    }
  });

  it('takes an edit that comes after its place was played as far as it can', () => {
    const stream = new PreviewStream();
    stream.push(chunk(0, sine(0, 20_000), 'append'));
    stream.setPlaying(true);
    play(stream, 6000 + 100);
    // The new sound is for video frame 6000 on; the stream is already past it.
    stream.push(
      chunk(
        6000,
        sine(6000, 8000).map((value) => value * 0.5),
        'splice',
        2,
      ),
    );
    const heard = play(stream, 3000);
    expect(steepest(heard)).toBeLessThan(NATURAL_STEP);
    expect(stream.video).toBe(6000 + 100 + 3000);
  });

  it('treats an edit for a place it does not hold as a move', () => {
    const stream = new PreviewStream();
    stream.push(chunk(0, sine(0, 5000), 'append'));
    stream.setPlaying(true);
    play(stream, 1000);
    stream.push(chunk(300_000, sine(0, 5000), 'splice', 2));
    expect(stream.video).toBeLessThan(1000 + SEAM_FRAMES + 1);
    const heard = play(stream, 3000);
    expect(steepest(heard)).toBeLessThan(NATURAL_STEP + 0.5 / SEAM_FRAMES);
  });

  it('goes back to the start of a loop with the two crossing in equal power, and goes on', () => {
    const stream = new PreviewStream();
    const inFrame = 10_000;
    const outFrame = 30_000;
    // A lap: the loop's span and a seam past its end; the sine is 480 samples' worth of periods long, so the lap fits itself.
    const period = PREVIEW_RATE / 480;
    const frequency = period;
    const lap = (from: number, count: number) => sine(from, count, frequency);
    stream.push(chunk(25_000, lap(25_000, outFrame + SEAM_FRAMES - 25_000), 'append'));
    stream.setPlaying(true);
    play(stream, SEAM_FRAMES);
    stream.push(chunk(inFrame, lap(inFrame, 12_000), 'loop'));
    const heard = play(stream, 5000 + SEAM_FRAMES + 2000);
    // Two different phases of the same note cross: the sum may be a little steeper than either.
    expect(steepest(heard)).toBeLessThan(1.5 * 0.5 * 2 * Math.PI * (frequency / PREVIEW_RATE));
    expect(longestQuiet(heard.subarray(1000), 0.01)).toBeLessThan(100);
    // The crossing began 480 frames before the end of the first lap's sound (stream frame 5000),
    // which is the loop's start; the stream has read 480 + 7480 frames.
    expect(stream.video).toBe(inFrame + (SEAM_FRAMES + 7480 - 5000));
  });

  it('plays silence and waits while it has nothing, and ramps back in', () => {
    const stream = new PreviewStream();
    stream.push(chunk(0, sine(0, 3000), 'append'));
    stream.setPlaying(true);
    play(stream, 3000);
    const silent = play(stream, 1000);
    expect(silent.every((value) => value === 0)).toBe(true);
    expect(stream.starved).toBe(true);
    const position = stream.video;
    expect(position).toBe(3000);
    stream.push(chunk(3000, sine(3000, 3000), 'append'));
    const back = play(stream, SEAM_FRAMES * 2);
    expect(stream.starved).toBe(false);
    expect(steepest(back)).toBeLessThan(NATURAL_STEP + 0.5 / SEAM_FRAMES);
    expect(stream.video).toBe(3000 + SEAM_FRAMES * 2);
  });

  it('is drained, not starved, once the video’s sound is all played', () => {
    const stream = new PreviewStream();
    stream.push(chunk(0, sine(0, 1000), 'append'));
    stream.finish();
    stream.setPlaying(true);
    play(stream, 1500);
    expect(stream.drained).toBe(true);
    expect(stream.starved).toBe(false);
    stream.push(chunk(0, sine(0, 1000), 'seek'));
    expect(stream.drained).toBe(false);
  });

  it('says where the sound heard is: what left the stream a latency ago, also across a turn', () => {
    const stream = new PreviewStream();
    stream.setLatency(100);
    stream.push(chunk(5000, sine(5000, 6000), 'append'));
    stream.setPlaying(true);
    play(stream, 300);
    expect(stream.video).toBe(5000 + 200);
    // The loop's turn: the sound read is at the loop's start at once, the one heard a latency later.
    stream.push(chunk(100, sine(100, 6000), 'loop'));
    // The turn is at stream frame 5520 (the last 480 of the first chunk cross over): 50 frames before the heard sound gets there.
    play(stream, 5570 - 300);
    // Not yet: the last frames heard are those read before the turn.
    const before = stream.video!;
    expect(before).toBeGreaterThan(5000 + 5000);
    play(stream, 100);
    expect(stream.video!).toBeLessThan(1000);
  });

  it('never holds more than its room: what does not fit is counted, not written over', () => {
    const stream = new PreviewStream(1000);
    stream.push(chunk(0, sine(0, 800), 'append'));
    stream.push(chunk(800, sine(800, 800), 'append'));
    expect(stream.buffered).toBe(1000);
    expect(stream.overflow).toBe(600);
  });

  describe('the loudness normalisation gain', () => {
    /** The level of the steady sine, read in a window. */
    const level = (samples: Float32Array): number => Math.max(...samples.map(Math.abs));

    it('ramps to a new gain over one short ramp while playing, without a step', () => {
      const { stream } = steady(40_000);
      stream.setNormalization(0.5);
      const ramp = play(stream, 20_000);
      expect(steepest(ramp)).toBeLessThan(NATURAL_STEP);
      // Half way along the ramp it is half way between the two gains, and there at its end.
      const half = NORM_RAMP_FRAMES / 2;
      expect(level(ramp.subarray(half - 240, half + 240))).toBeGreaterThan(0.3);
      expect(level(ramp.subarray(half - 240, half + 240))).toBeLessThan(0.45);
      expect(level(ramp.subarray(NORM_RAMP_FRAMES + 500, NORM_RAMP_FRAMES + 980))).toBeCloseTo(
        0.25,
        2,
      );
      // The ramp is short: between 50 and 150 ms.
      expect(NORM_RAMP_FRAMES).toBeGreaterThanOrEqual(PREVIEW_RATE * 0.05);
      expect(NORM_RAMP_FRAMES).toBeLessThanOrEqual(PREVIEW_RATE * 0.15);
    });

    it('applies a gain for the project already heard at once, as a gain for all sound does', () => {
      const { stream } = steady(40_000);
      stream.setNormalization(0.5, true, 1, true);
      const ramp = play(stream, NORM_RAMP_FRAMES + 1000);
      expect(level(ramp.subarray(NORM_RAMP_FRAMES + 500))).toBeCloseTo(0.25, 2);
    });

    it('takes the gain at once while nothing is heard, so that playing starts at the right level', () => {
      const stream = new PreviewStream();
      stream.push(chunk(1000, sine(1000, 20_000), 'append'));
      stream.setNormalization(0.5);
      stream.setPlaying(true);
      // Past the ramp up from silence: already at half the level, not on the way down from full.
      const heard = play(stream, SEAM_FRAMES * 3);
      expect(level(heard.subarray(SEAM_FRAMES * 2))).toBeCloseTo(0.25, 2);
    });

    it('takes a guess at once while nothing is heard, as high as it is', () => {
      const stream = new PreviewStream();
      stream.push(chunk(1000, sine(1000, 20_000, 440, 0.1), 'append'));
      stream.setNormalization(4, true, 1, false);
      stream.setPlaying(true);
      const heard = play(stream, SEAM_FRAMES * 3);
      expect(level(heard.subarray(SEAM_FRAMES * 2))).toBeCloseTo(0.4, 2);
    });
  });

  describe('a gain and the sound of another project', () => {
    const level = (samples: Float32Array): number => Math.max(...samples.map(Math.abs));
    const tail = (samples: Float32Array): number => level(samples.subarray(samples.length - 480));
    /** A playing stream with a quiet sound (0.2) of project 1 at gain 2 (0.4 out), 20,000 frames of it written. */
    function oldSound(ahead = 20_000): PreviewStream {
      const stream = new PreviewStream();
      stream.push(chunk(1000, sine(1000, ahead, 440, 0.2), 'append', 1));
      stream.setNormalization(2, true, 1, true);
      stream.setPlaying(true);
      play(stream, SEAM_FRAMES * 4 + NORM_RAMP_FRAMES + 100);
      return stream;
    }
    /** The sound of project `mix` (mixing `gen`) written `ahead` frames after the one heard. */
    const newSoundAt = (
      stream: PreviewStream,
      mix: number,
      ahead: number,
      amplitude = 0.3,
      gen = mix,
    ) => {
      const video = (stream.video ?? 0) + ahead;
      stream.push(chunk(video, sine(video, 20_000, 440, amplitude), 'splice', gen, mix));
    };

    it('is held for the join of its own sound, then ramps to it', () => {
      const stream = oldSound();
      newSoundAt(stream, 2, 2000, 0.8);
      stream.setNormalization(0.5, true, 2, true);
      // Still the old sound at the old gain: not turned down for a sound that has not come.
      expect(level(play(stream, 1500))).toBeCloseTo(0.4, 1);
      const through = play(stream, 2000 + SEAM_FRAMES * 3);
      // The sound is four times louder, the gain a quarter: at the join the two change together,
      // so the sound never gets near the 1.6 that the old gain would give it.
      expect(level(through)).toBeLessThan(0.8);
      expect(tail(through)).toBeCloseTo(0.4, 1);
    });

    it('is never taken for the sound of another project, though that is heard before its own', () => {
      const stream = oldSound();
      // The gain of the project 2 edit (a quiet one, so a big gain), whose sound is never heard:
      // project 3 takes its place.
      stream.setNormalization(6, true, 2, true);
      newSoundAt(stream, 3, 2000);
      const heard = play(stream, 10_000);
      // Project 3's sound is 1.5 times the old one: it stays at the gain of the old sound over
      // that (2 / 1.5, 0.4 out), not at the 6 of project 2.
      expect(level(heard)).toBeLessThan(0.3 * 2 + 0.01);
      expect(tail(heard)).toBeCloseTo(0.4, 1);
    });

    it('takes a gain that was not measured for its project only up to the gain heard', () => {
      const stream = oldSound();
      // The measure of the project before, told for project 2 before its own is known: 6.
      stream.setNormalization(6, true, 2, false);
      newSoundAt(stream, 2, 2000);
      expect(tail(play(stream, 10_000))).toBeCloseTo(0.4, 1);
      // A guess below the gain heard is taken.
      newSoundAt(stream, 3, 2000);
      stream.setNormalization(0.5, true, 3, false);
      expect(tail(play(stream, 10_000))).toBeCloseTo(0.15, 1);
    });

    it('goes to the measure of the project when it comes, after the cap', () => {
      const stream = oldSound();
      stream.setNormalization(6, true, 2, false);
      newSoundAt(stream, 2, 2000);
      play(stream, 10_000);
      stream.setNormalization(3, true, 2, true);
      expect(tail(play(stream, NORM_RAMP_FRAMES + 1000))).toBeCloseTo(0.9, 1);
    });

    it('holds while paused: a resume plays the old sound at the old gain until the new sound joins', () => {
      const stream = oldSound();
      stream.setPlaying(false);
      play(stream, SEAM_FRAMES * 2);
      newSoundAt(stream, 2, 3000, 0.8);
      stream.setNormalization(0.5, true, 2, true);
      stream.setPlaying(true);
      play(stream, SEAM_FRAMES * 2);
      // Old sound, old gain: 0.2 × 2.
      expect(level(play(stream, 1000))).toBeCloseTo(0.4, 1);
      expect(tail(play(stream, 6000))).toBeCloseTo(0.4, 1);
    });

    it('takes the later of two edits in a row, and never the first one’s gain', () => {
      const stream = oldSound();
      newSoundAt(stream, 2, 2000, 0.8);
      stream.setNormalization(0.5, true, 2, true);
      newSoundAt(stream, 3, 2500, 0.8);
      stream.setNormalization(0.25, true, 3, true);
      // The sound the first edit made is never heard at the first gain (0.8 × 0.5 = 0.4 or above):
      // the second edit's gain (0.25) applies, to a sound of 0.8 × 0.25 = 0.2.
      expect(tail(play(stream, 12_000))).toBeCloseTo(0.2, 1);
    });

    it('applies at the join of the sound a seek brings', () => {
      const stream = oldSound();
      stream.setNormalization(0.5, true, 2, true);
      stream.push(chunk(900_000, sine(900_000, 20_000, 440, 0.8), 'seek', 3, 2));
      const heard = play(stream, 8000);
      expect(tail(heard)).toBeCloseTo(0.4, 1);
      // The seek's sound did not come at the old gain: 0.8 × 2 would be 1.6.
      expect(level(heard.subarray(SEAM_FRAMES * 2, SEAM_FRAMES * 4))).toBeLessThan(0.9);
    });

    it('is kept through a pause and a seek, and taken when the sound of its project plays', () => {
      const stream = oldSound();
      stream.setNormalization(0.5, true, 2, true);
      stream.setPlaying(false);
      play(stream, SEAM_FRAMES * 2);
      stream.push(chunk(900_000, sine(900_000, 20_000, 440, 0.8), 'seek', 3, 2));
      stream.setPlaying(true);
      expect(tail(play(stream, 8000))).toBeCloseTo(0.4, 1);
    });

    it('is taken by sound that starts afresh after clear(), when it is of its project', () => {
      const stream = oldSound();
      stream.setNormalization(0.5, true, 2, true);
      stream.clear();
      stream.push(chunk(5000, sine(5000, 20_000, 440, 0.8), 'append', 4, 2));
      stream.setPlaying(true);
      expect(tail(play(stream, NORM_RAMP_FRAMES + SEAM_FRAMES * 4))).toBeCloseTo(0.4, 1);
    });

    it('is taken when the sound of its project comes after the stream ran dry and ended', () => {
      const stream = oldSound(2000);
      play(stream, 2000);
      stream.setNormalization(0.5, true, 2, true);
      stream.finish();
      // Out of sound for a long time: nothing is played, and nothing is given up.
      for (let i = 0; i < 4; i++) play(stream, PREVIEW_RATE);
      newSoundAt(stream, 2, 0, 0.8);
      const heard = play(stream, 6000);
      expect(tail(heard)).toBeCloseTo(0.4, 1);
      expect(level(heard.subarray(SEAM_FRAMES * 3, SEAM_FRAMES * 5))).toBeLessThan(0.9);
    });

    it('takes a gain for all sound at once, whichever project is heard', () => {
      const stream = oldSound();
      newSoundAt(stream, 2, 2000, 0.8);
      stream.setNormalization(0.5, true, null, true);
      expect(tail(play(stream, NORM_RAMP_FRAMES + 500))).toBeCloseTo(0.4, 1);
    });
  });

  describe('the sound of an edit that is much louder than the one it replaces', () => {
    const level = (samples: Float32Array): number => Math.max(...samples.map(Math.abs));
    const tail = (samples: Float32Array): number => level(samples.subarray(samples.length - 480));
    /** A playing stream with a quiet sound (0.02) of project 1 at the measured gain 16 (0.32 out). */
    function quiet(ahead = 40_000): PreviewStream {
      const stream = new PreviewStream();
      stream.push(chunk(1000, sine(1000, ahead, 440, 0.02), 'append', 1));
      stream.setNormalization(16, true, 1, true);
      stream.setPlaying(true);
      play(stream, SEAM_FRAMES * 4 + NORM_RAMP_FRAMES + 100);
      return stream;
    }
    const splice = (stream: PreviewStream, mix: number, ahead: number, amplitude: number) => {
      const video = (stream.video ?? 0) + ahead;
      stream.push(chunk(video, sine(video, 20_000, 440, amplitude), 'splice', mix, mix));
    };

    it('is heard at about the level of the sound it replaces, until its own gain comes', () => {
      const stream = quiet();
      // A fader moved up by 23 dB: the sound is 15 times the old one, and has the old gain as its guess.
      splice(stream, 2, 2000, 0.3);
      stream.setNormalization(16, true, 2, false);
      const heard = play(stream, 12_000);
      // 0.3 × 16 / 15 = 0.32: not the 4.8 (limited to just under 1) the old gain would give it.
      expect(level(heard)).toBeLessThan(0.5);
      expect(tail(heard)).toBeCloseTo(0.32, 1);
      // Its own measure, when it comes, takes over.
      stream.setNormalization(1, true, 2, true);
      expect(tail(play(stream, NORM_RAMP_FRAMES + 500))).toBeCloseTo(0.3, 1);
    });

    it('is heard so too when no gain was told for it at all', () => {
      const stream = quiet();
      splice(stream, 2, 2000, 0.3);
      expect(tail(play(stream, 12_000))).toBeCloseTo(0.32, 1);
    });

    it('chains the levels of two edits that are written before either is heard', () => {
      const stream = quiet();
      splice(stream, 2, 2000, 0.1);
      splice(stream, 3, 3500, 0.3);
      stream.setNormalization(16, true, 2, false);
      stream.setNormalization(16, true, 3, false);
      const heard = play(stream, 14_000);
      // 0.1 / 0.02 = 5 and 0.3 / 0.1 = 3: the last is 15 times the first.
      expect(level(heard)).toBeLessThan(0.55);
      expect(tail(heard)).toBeCloseTo(0.32, 1);
    });

    it('falls back to the gain heard when the old sound is silent', () => {
      const stream = new PreviewStream();
      stream.push(chunk(1000, sine(1000, 40_000, 440, 1e-5), 'append', 1));
      stream.setNormalization(16, true, 1, true);
      stream.setPlaying(true);
      play(stream, SEAM_FRAMES * 4 + NORM_RAMP_FRAMES + 100);
      splice(stream, 2, 2000, 0.05);
      stream.setNormalization(16, true, 2, false);
      // No level to go by: the rule of the gain heard stays (0.05 × 16 = 0.8).
      expect(tail(play(stream, 12_000))).toBeGreaterThan(0.7);
    });

    it('falls back to the gain heard when little of the old sound is written ahead', () => {
      const stream = quiet(8300);
      splice(stream, 2, 200, 0.05);
      stream.setNormalization(16, true, 2, false);
      expect(tail(play(stream, 6000))).toBeGreaterThan(0.7);
    });

    it('is held at the level of the sound it replaces when it was edited while paused', () => {
      const stream = quiet();
      stream.setPlaying(false);
      play(stream, SEAM_FRAMES * 2);
      // The edit is of the sound at the playhead, and its gain (the old one) is told while nothing is heard.
      splice(stream, 2, 0, 0.3);
      // The output reads on while paused: the sound of the edit is the one at the playhead.
      play(stream, 100);
      stream.setNormalization(16, true, 2, false);
      stream.setPlaying(true);
      const heard = play(stream, 12_000);
      expect(level(heard)).toBeLessThan(0.55);
      expect(tail(heard)).toBeCloseTo(0.32, 1);
    });

    it('is not made of a level that is not a number, and lowers a gain by 40 dB at most', () => {
      const stream = quiet();
      const bad = sine(0, 20_000, 440, 0.3);
      bad[100] = Number.NaN;
      const video = (stream.video ?? 0) + 2000;
      stream.push(chunk(video, bad, 'splice', 2, 2));
      stream.setNormalization(16, true, 2, false);
      const heard = play(stream, 12_000);
      expect(Number.isFinite(tail(heard))).toBe(true);
      // A near silent old sound under a loud edit: 0.001 to 0.5 is 500 times, the gain is lowered by 100 at most.
      const faint = new PreviewStream();
      faint.push(chunk(1000, sine(1000, 40_000, 440, 0.001), 'append', 1));
      faint.setNormalization(16, true, 1, true);
      faint.setPlaying(true);
      play(faint, SEAM_FRAMES * 4 + NORM_RAMP_FRAMES + 100);
      splice(faint, 2, 2000, 0.5);
      faint.setNormalization(16, true, 2, false);
      // 0.5 × 16 / 100 = 0.08, not the 0.016 of the whole ratio.
      expect(tail(play(faint, 12_000))).toBeCloseTo(0.08, 1);
    });

    it('keeps the entries a level chain of a needed project leads to', () => {
      const stream = quiet();
      splice(stream, 2, 2000, 0.1);
      splice(stream, 3, 3500, 0.3);
      // Until the sound of the project 3 is heard and the project 2's is gone.
      play(stream, 9000);
      for (let mix = 10; mix < 60; mix++) stream.setNormalization(1, true, mix, true);
      const kept = (stream as unknown as { normalization: { gains: Map<number, unknown> } })
        .normalization.gains;
      expect(kept.has(1)).toBe(true);
    });

    it('keeps the gain of a project whose sound is written, though many others were told since', () => {
      const stream = quiet();
      splice(stream, 2, 2000, 0.02);
      stream.setNormalization(8, true, 2, true);
      for (let mix = 10; mix < 40; mix++) stream.setNormalization(1, true, mix, true);
      expect(tail(play(stream, 12_000))).toBeCloseTo(0.16, 1);
    });
  });

  describe('the output limiter', () => {
    it('leaves the sound a mix that is not normalised has alone up to full scale, as the export writes it', () => {
      const stream = new PreviewStream();
      stream.push(chunk(0, sine(0, 8000, 440, 0.95), 'append'));
      stream.setNormalization(1, false);
      stream.setPlaying(true);
      play(stream, SEAM_FRAMES * 2);
      const heard = play(stream, 4000);
      const written = sine(SEAM_FRAMES * 2, 4000, 440, 0.95);
      for (let i = 0; i < 4000; i++) expect(heard[i]).toBe(written[i]);
      expect(limit(1.2, false)).toBe(1);
      expect(limit(-1.2, false)).toBe(-1);
      expect(limit(0.95, false)).toBe(0.95);
    });

    it('does not bend a peak that is exactly at the ceiling in 32-bit floats, or the float above it', () => {
      const ceiling = Math.fround(10 ** (-1 / 20));
      const above = new Float32Array([ceiling]);
      const bits = new Uint32Array(above.buffer);
      bits[0]! += 1;
      for (const x of [ceiling, above[0]!, -ceiling, -above[0]!]) expect(limit(x)).toBe(x);
    });

    it('leaves a sound that is at or below -1 dBFS as it is, sample for sample', () => {
      const ceiling = 10 ** (-1 / 20);
      for (const x of [0, 0.1, -0.5, ceiling, -ceiling, 0.7]) expect(limit(x)).toBe(x);
    });

    it('never lets a sound reach full scale, however loud, and keeps its sign and order', () => {
      let before = 0.89;
      for (const x of [0.9, 1, 1.5, 4, 40, 1000]) {
        expect(limit(x)).toBeLessThanOrEqual(1);
        expect(limit(-x)).toBe(-limit(x));
        expect(limit(x)).toBeGreaterThanOrEqual(before);
        before = limit(x);
      }
      expect(limit(1)).toBeGreaterThan(limit(0.9));
    });

    it('keeps the output of the stream below full scale when the gain takes the sound over it', () => {
      const stream = new PreviewStream();
      stream.push(chunk(0, sine(0, 20_000, 440, 0.9), 'append'));
      stream.setNormalization(1.3);
      stream.setPlaying(true);
      const heard = play(stream, 10_000);
      expect(level(heard)).toBeLessThanOrEqual(1);
      expect(level(heard.subarray(5000))).toBeGreaterThan(0.95);
      expect(level(heard.subarray(5000))).toBeLessThan(1);
      // It bends smoothly, without a corner: no step beyond what the sine makes by itself, scaled.
      expect(steepest(heard)).toBeLessThan(NATURAL_STEP * (0.9 / 0.5) * 1.3);
    });

    const level = (samples: Float32Array): number => Math.max(...samples.map(Math.abs));
  });
});
