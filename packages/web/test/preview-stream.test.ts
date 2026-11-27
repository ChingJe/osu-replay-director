import { describe, expect, it } from 'vitest';
import {
  NORM_RAMP_FRAMES,
  PREVIEW_RATE,
  PreviewStream,
  SEAM_FRAMES,
  limit,
} from '../src/studio/preview/preview-stream.ts';
import type { JoinMode } from '../src/studio/preview/preview-stream.ts';
import { sine as sineWave } from '../../../test-support/pcm.ts';

/** A sine of `frequency` Hz from sample `from`, `count` samples long, on both channels. */
const sine = (from: number, count: number, frequency = 440, amplitude = 0.5): Float32Array =>
  sineWave({ sampleRate: PREVIEW_RATE, frequency, amplitude, from, frames: count });

function chunk(video: number, data: Float32Array, mode: JoinMode, gen = 1) {
  return { gen, video, left: data, right: data.slice(), mode };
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

    it('holds a gain that is for the sound of a later mixing until that sound is heard, then ramps to it', () => {
      const stream = new PreviewStream();
      stream.push(chunk(1000, sine(1000, 40_000, 440, 0.2), 'append', 1));
      stream.setPlaying(true);
      play(stream, SEAM_FRAMES * 4);
      stream.setNormalization(2);
      play(stream, NORM_RAMP_FRAMES + 100);
      // The edit's sound (a louder one) is written from 2000 frames ahead; its gain is waited for.
      const at = 1000 + SEAM_FRAMES * 4 + NORM_RAMP_FRAMES + 100 + 2000;
      stream.push(chunk(at, sine(at, 20_000, 440, 0.8), 'splice', 2));
      stream.setNormalization(0.5, 2);
      const before = play(stream, 1500);
      // Still the old sound at the old gain: not turned down for a sound that has not come.
      expect(level(before)).toBeCloseTo(0.4, 1);
      const through = play(stream, 2000 + SEAM_FRAMES * 3);
      // The sound is four times louder, the gain a quarter of what it was: at the join the two
      // change together, so the sound never gets near the 1.6 that the old gain would give it.
      expect(level(through)).toBeLessThan(0.8);
      expect(level(through.subarray(through.length - 480))).toBeCloseTo(0.4, 1);
    });

    it('takes a gain that waits for a sound that never plays after a second', () => {
      const { stream } = steady(120_000);
      stream.setNormalization(0.5, 99);
      expect(level(play(stream, PREVIEW_RATE / 2))).toBeCloseTo(0.5, 1);
      play(stream, PREVIEW_RATE / 2 + 100);
      expect(level(play(stream, NORM_RAMP_FRAMES + 2000).subarray(NORM_RAMP_FRAMES))).toBeCloseTo(
        0.25,
        2,
      );
    });

    it('applies a gain for the mixing already heard at once, as a gain with none does', () => {
      const { stream } = steady(40_000);
      stream.setNormalization(0.5, 1);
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
  });

  describe('a gain held for a project that was edited since', () => {
    const level = (samples: Float32Array): number => Math.max(...samples.map(Math.abs));

    /** Quiet sound of mixing 1 at gain 2 playing, mixing 2 (a louder project) written ahead of it. */
    function edited(): { stream: PreviewStream; at: number } {
      const stream = new PreviewStream();
      stream.push(chunk(1000, sine(1000, 20_000, 440, 0.2), 'append', 1));
      stream.setNormalization(2);
      stream.setPlaying(true);
      play(stream, SEAM_FRAMES * 4 + NORM_RAMP_FRAMES + 100);
      return { stream, at: 1000 + SEAM_FRAMES * 4 + NORM_RAMP_FRAMES + 100 + 2000 };
    }

    it('is not taken for the sound of the next edit when that is heard before its own', () => {
      const { stream, at } = edited();
      // The gain of the edit that mixing 2 is of (a quiet one, so a big gain), held for it.
      stream.setNormalization(6, 2);
      // Mixing 3 is of another project again and takes mixing 2's place before it is heard.
      stream.seal(3);
      stream.push(chunk(at, sine(at, 30_000, 440, 0.3), 'splice', 3));
      const heard = play(stream, 8000);
      // The loud sound stays at the gain it had (2, 0.6): never at the 6 of the project before it.
      expect(Math.max(...heard.map(Math.abs))).toBeLessThan(0.3 * 2 + 0.01);
      expect(level(heard.subarray(heard.length - 480))).toBeCloseTo(0.6, 1);
    });

    it('is taken at the join of its own sound when that comes first', () => {
      const { stream, at } = edited();
      stream.setNormalization(0.5, 2);
      stream.seal(3);
      stream.push(chunk(at, sine(at, 30_000, 440, 0.8), 'splice', 2));
      const heard = play(stream, 8000);
      expect(level(heard.subarray(heard.length - 480))).toBeCloseTo(0.4, 1);
    });

    it('goes down to a lower gain the held one is when the sound it was held for never comes', () => {
      const { stream, at } = edited();
      stream.setNormalization(0.5, 2);
      stream.seal(3);
      stream.push(chunk(at, sine(at, 30_000, 440, 0.8), 'splice', 3));
      const heard = play(stream, 8000);
      expect(level(heard.subarray(heard.length - 480))).toBeCloseTo(0.4, 1);
    });
  });

  describe('a gain held for the sound of a later mixing', () => {
    const level = (samples: Float32Array): number => Math.max(...samples.map(Math.abs));
    /** A playing stream with a quiet old sound (0.2) at gain 2, `ahead` frames of it written. */
    function oldSound(ahead = 20_000): PreviewStream {
      const stream = new PreviewStream();
      stream.push(chunk(1000, sine(1000, ahead, 440, 0.2), 'append', 1));
      stream.setNormalization(2);
      stream.setPlaying(true);
      play(stream, SEAM_FRAMES * 4);
      return stream;
    }
    const newSoundAt = (stream: PreviewStream, gen: number, ahead: number, amplitude = 0.8) => {
      const video = (stream.video ?? 0) + ahead;
      stream.push(chunk(video, sine(video, 20_000, 440, amplitude), 'splice', gen));
    };

    it('holds while paused: a resume plays the old sound at the old gain until the new sound joins', () => {
      const stream = oldSound();
      stream.setPlaying(false);
      play(stream, SEAM_FRAMES * 2);
      newSoundAt(stream, 2, 3000);
      stream.setNormalization(0.5, 2);
      stream.setPlaying(true);
      play(stream, SEAM_FRAMES * 2);
      // Old sound, old gain: 0.2 × 2.
      expect(level(play(stream, 1000))).toBeCloseTo(0.4, 1);
      const through = play(stream, 6000);
      expect(level(through.subarray(through.length - 480))).toBeCloseTo(0.4, 1);
    });

    it('takes the later of two edits in a row, and never the first one’s gain', () => {
      const stream = oldSound();
      newSoundAt(stream, 2, 2000);
      stream.setNormalization(0.5, 2);
      newSoundAt(stream, 3, 2500);
      stream.setNormalization(0.25, 3);
      const heard = play(stream, 12_000);
      // The sound the first edit made is never heard at the first gain (0.8 × 0.5 = 0.4 or above):
      // the second edit's gain (0.25) is the one that applies, to a sound of 0.8 × 0.25 = 0.2.
      expect(level(heard.subarray(heard.length - 480))).toBeCloseTo(0.2, 1);
    });

    it('applies at the join of the sound a seek brings, when a seek lands while it is held', () => {
      const stream = oldSound();
      stream.setNormalization(0.5, 2);
      stream.push(chunk(900_000, sine(900_000, 20_000, 440, 0.8), 'seek', 3));
      const heard = play(stream, 8000);
      expect(level(heard.subarray(heard.length - 480))).toBeCloseTo(0.4, 1);
      // The seek's sound did not come at the old gain: 0.8 × 2 would be 1.6.
      expect(level(heard.subarray(SEAM_FRAMES * 2, SEAM_FRAMES * 4))).toBeLessThan(0.9);
    });

    it('is taken at once by clear(), for sound that will not come', () => {
      const stream = oldSound();
      stream.setNormalization(0.5, 2);
      stream.clear();
      stream.push(chunk(5000, sine(5000, 20_000, 440, 0.8), 'append', 1));
      stream.setPlaying(true);
      const heard = play(stream, NORM_RAMP_FRAMES + SEAM_FRAMES * 4);
      expect(level(heard.subarray(heard.length - 480))).toBeCloseTo(0.4, 1);
    });

    it('does not count a starved stream against the wait, and applies once the sound comes', () => {
      const stream = oldSound(2000);
      play(stream, 2000);
      stream.setNormalization(0.5, 2);
      // Out of sound for much longer than the wait: nothing is played, so nothing is given up.
      for (let i = 0; i < 4; i++) play(stream, PREVIEW_RATE);
      expect(stream.starved).toBe(true);
      newSoundAt(stream, 2, 0, 0.8);
      const heard = play(stream, 6000);
      // The sound that comes is heard at the new gain, from its start (past the ramp in).
      expect(level(heard.subarray(heard.length - 480))).toBeCloseTo(0.4, 1);
      expect(level(heard.subarray(SEAM_FRAMES * 3, SEAM_FRAMES * 5))).toBeLessThan(0.9);
    });
  });

  describe('the output limiter', () => {
    it('leaves the sound a mix that is not normalised has alone up to full scale, as the export writes it', () => {
      const stream = new PreviewStream();
      stream.push(chunk(0, sine(0, 8000, 440, 0.95), 'append'));
      stream.setNormalization(1, null, false);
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
