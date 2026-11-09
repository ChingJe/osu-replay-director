import { describe, expect, it } from 'vitest';
import { PREVIEW_RATE, PreviewStream, SEAM_FRAMES } from '../src/studio/preview/preview-stream.ts';
import type { JoinMode } from '../src/studio/preview/preview-stream.ts';

/** A sine of `frequency` Hz from sample `from`, `count` samples long, on both channels. */
function sine(from: number, count: number, frequency = 440, amplitude = 0.5): Float32Array {
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * frequency * (from + i)) / PREVIEW_RATE);
  }
  return out;
}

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

    it('ramps to a new gain over 300 ms while playing, without a step', () => {
      const { stream } = steady(40_000);
      stream.setNormalization(0.5);
      const ramp = play(stream, 20_000);
      expect(steepest(ramp)).toBeLessThan(NATURAL_STEP);
      // Still on the way a fifth of a second in, and there by 300 ms.
      expect(level(ramp.subarray(9_000, 9_480))).toBeGreaterThan(0.3);
      expect(level(ramp.subarray(9_000, 9_480))).toBeLessThan(0.5);
      expect(level(ramp.subarray(15_000, 15_480))).toBeCloseTo(0.25, 2);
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
});
