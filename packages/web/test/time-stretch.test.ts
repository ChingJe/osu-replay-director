import { describe, expect, it } from 'vitest';
import { MusicRenderer, needsStretch } from '../src/audio/music-render.ts';
import type { MusicSpeed } from '../src/audio/music-render.ts';
import { TempoStretcher } from '../src/audio/time-stretch.ts';
import type { PcmSource } from '../src/audio/time-stretch.ts';

const RATE = 44_100;

/** A sine of `frequency` Hz, `seconds` long, on every channel. */
function sine(frequency: number, seconds: number, channels = 2, amplitude = 0.5): PcmSource {
  const length = Math.round(seconds * RATE);
  const data = new Float32Array(length);
  for (let i = 0; i < length; i++)
    data[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / RATE);
  return { channels: Array.from({ length: channels }, () => data.slice()), sampleRate: RATE };
}

function silence(frames: number, channels = 2): PcmSource {
  return {
    channels: Array.from({ length: channels }, () => new Float32Array(frames)),
    sampleRate: RATE,
  };
}

/** Frequency of a sine from its rising zero crossings (interpolated between samples). */
function frequencyOf(signal: Float32Array, from = 0, to = signal.length): number {
  let first = -1;
  let last = -1;
  let crossings = 0;
  for (let i = from + 1; i < to; i++) {
    const a = signal[i - 1]!;
    const b = signal[i]!;
    if (a < 0 && b >= 0) {
      const at = i - 1 + a / (a - b);
      if (first < 0) first = at;
      last = at;
      crossings++;
    }
  }
  return ((crossings - 1) * RATE) / (last - first);
}

/** Root mean square of `signal` over each window of `size` samples. */
function rmsWindows(signal: Float32Array, size: number, from = 0, to = signal.length): number[] {
  const result: number[] = [];
  for (let start = from; start + size <= to; start += size) {
    let sum = 0;
    for (let i = start; i < start + size; i++) sum += signal[i]! * signal[i]!;
    result.push(Math.sqrt(sum / size));
  }
  return result;
}

/**
 * Mean amplitude of the `frequency` Hz component of `signal` over Hann
 * windows of 100 ms (a short-time spectrum, as the ear hears it).
 */
function amplitudeAt(signal: Float32Array, frequency: number, from: number, to: number): number {
  const size = RATE / 10;
  let total = 0;
  let windows = 0;
  for (let start = from; start + size <= to; start += size / 2) {
    let re = 0;
    let im = 0;
    for (let n = 0; n < size; n++) {
      const value = signal[start + n]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * n) / size));
      const phase = (2 * Math.PI * frequency * n) / RATE;
      re += value * Math.cos(phase);
      im += value * Math.sin(phase);
    }
    // The Hann window halves the amplitude.
    total += (4 * Math.hypot(re, im)) / size;
    windows++;
  }
  return total / windows;
}

function render(source: PcmSource, speed: MusicSpeed, frames?: number, at = 0): Float32Array[] {
  const renderer = new MusicRenderer(source, speed);
  renderer.seek(at);
  const length = source.channels[0]!.length;
  return renderer.render(frames ?? Math.ceil((length - at) / speed.rate));
}

const TEMPOS = [0.5, 0.75, 1.25, 1.5, 2];

/** Gain of the amplitude modulation used to measure timing: two smooth swells a second. */
function swell(seconds: number): number {
  return 0.15 + 0.85 * (0.5 - 0.5 * Math.cos(2 * Math.PI * 2 * seconds));
}

/** `carrier` (a function of the frame index), modulated by {@link swell}, mono. */
function swelling(seconds: number, carrier: (i: number) => number): PcmSource {
  const data = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < data.length; i++) data[i] = swell(i / RATE) * carrier(i);
  return { channels: [data], sampleRate: RATE };
}

/**
 * How early the output plays the source, in real ms (negative: late): the
 * shift that best fits the output's energy envelope (log energy in 10 ms
 * windows) to the source's swell at `rate`.
 */
function timingOffset(source: PcmSource, speed: MusicSpeed): number {
  const [out] = render(source, speed);
  const window = Math.round(0.01 * RATE);
  const step = Math.round(0.001 * RATE);
  const envelope: number[] = [];
  for (let start = 0; start + window <= out!.length; start += step) {
    let sum = 0;
    for (let i = start; i < start + window; i++) sum += out![i]! ** 2;
    envelope.push(Math.log(sum / window + 1e-12));
  }
  // The carrier's own level, so that only the swell's shape is compared.
  const mean = envelope.reduce((a, b) => a + b, 0) / envelope.length;
  let best = 0;
  let bestError = Number.POSITIVE_INFINITY;
  for (let shift = -0.04; shift <= 0.04; shift += 0.00025) {
    let error = 0;
    let expectedMean = 0;
    const expected: number[] = [];
    // Away from the ends, where the stream starts and the source runs out.
    for (let k = 500; k < envelope.length - 500; k += 2) {
      const t = (k * step + window / 2) / RATE;
      const value = 2 * Math.log(swell(t * speed.rate + shift));
      expected.push(value);
      expectedMean += value;
    }
    expectedMean /= expected.length;
    let n = 0;
    for (let k = 500; k < envelope.length - 500; k += 2) {
      error += (envelope[k]! - mean - (expected[n++]! - expectedMean)) ** 2;
    }
    if (error < bestError) {
      bestError = error;
      best = shift;
    }
  }
  return (best / speed.rate) * 1000;
}

describe('TempoStretcher', () => {
  for (const tempo of TEMPOS) {
    it(`keeps the pitch of a sine at tempo ${tempo}`, () => {
      const [out] = render(sine(440, 2), { rate: tempo, pitch: 1 });
      // Away from the ends, where the stream starts and the source runs out.
      const frequency = frequencyOf(out!, 4410, out!.length - 4410);
      expect(frequency).toBeGreaterThan(440 * 0.995);
      expect(frequency).toBeLessThan(440 * 1.005);
    });

    it(`keeps a steady sine steady (no clicks or dips) at tempo ${tempo}`, () => {
      const [out] = render(sine(440, 2), { rate: tempo, pitch: 1 });
      const levels = rmsWindows(out!, 441, 4410, out!.length - 4410);
      const expected = 0.5 / Math.SQRT2;
      for (const level of levels) {
        expect(level).toBeGreaterThan(expected * 0.95);
        expect(level).toBeLessThan(expected * 1.05);
      }
      // No step larger than the steepest slope of the sine.
      const slope = (0.5 * 2 * Math.PI * 440) / RATE;
      for (let i = 4411; i < out!.length - 4410; i++) {
        expect(Math.abs(out![i]! - out![i - 1]!)).toBeLessThan(slope * 1.1);
      }
    });
  }

  for (const tempo of [0.75, 1.5]) {
    it(`keeps the notes of a chord at tempo ${tempo}`, () => {
      const notes = [220, 277.18, 329.63];
      const length = 2 * RATE;
      const data = new Float32Array(length);
      for (let i = 0; i < length; i++) {
        for (const f of notes) data[i]! += 0.2 * Math.sin((2 * Math.PI * f * i) / RATE);
      }
      const [out] = render({ channels: [data], sampleRate: RATE }, { rate: tempo, pitch: 1 });
      const from = 4410;
      const to = out!.length - 4410;
      for (const f of notes) {
        // Each note keeps most of its level...
        expect(amplitudeAt(out!, f, from, to)).toBeGreaterThan(0.15);
        // ...and is not moved by the tempo (where that is not near another note).
        const moved = f * tempo;
        if (notes.every((note) => Math.abs(note - moved) > 30)) {
          expect(amplitudeAt(out!, moved, from, to)).toBeLessThan(0.02);
        }
      }
    });
  }

  describe('plays each part of the source when the clock reaches it', () => {
    const tone = swelling(6, (i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / RATE));
    let seed = 1;
    const noise = swelling(6, () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return (seed / 4294967296) * 2 - 1;
    });
    for (const [rate, pitch] of [
      [0.25, 1],
      [0.5, 1],
      [0.75, 1],
      [1.2, 1.5],
      [1.5, 1],
      [2, 1],
    ] as const) {
      it(`at rate ${rate}, pitch ${pitch}`, () => {
        // A tone lines up exactly; noise, which only matches its own
        // continuation, pulls the frames towards it, a little.
        expect(Math.abs(timingOffset(tone, { rate, pitch }))).toBeLessThan(1);
        expect(Math.abs(timingOffset(noise, { rate, pitch }))).toBeLessThan(4.5);
      });
    }
  });

  it('maps output time to source time at the tempo', () => {
    // Silence with a burst of tone at 1 s and at 3 s.
    const source = silence(4 * RATE, 1);
    const tone = sine(1000, 0.2, 1).channels[0]!;
    source.channels[0]!.set(tone, RATE);
    source.channels[0]!.set(tone, 3 * RATE);
    for (const tempo of TEMPOS) {
      const [out] = render(source, { rate: tempo, pitch: 1 });
      // Where the level (in 5 ms windows) rises above a tenth of the tone's
      // after 100 ms of silence. (Slowed down, the abrupt end of a burst is
      // heard more than once: WSOLA repeats a transient it stretches.)
      const levels = rmsWindows(out!, 220);
      const onsets = levels.flatMap((level, i) =>
        level > 0.035 && levels.slice(Math.max(0, i - 20), i).every((before) => before <= 0.035)
          ? [(i * 220) / RATE]
          : [],
      );
      expect(onsets).toHaveLength(2);
      // Within the search range of the stretching and the fade-in of a frame.
      expect(Math.abs(onsets[0]! - 1 / tempo)).toBeLessThan(0.035);
      expect(Math.abs(onsets[1]! - 3 / tempo)).toBeLessThan(0.035);
      expect(out!.length).toBe(Math.ceil((4 * RATE) / tempo));
    }
  });

  it('gives the source back at tempo 1', () => {
    const source = sine(440, 0.5, 1);
    const stretcher = new TempoStretcher(source, 1);
    const out = [new Float32Array(source.channels[0]!.length)];
    stretcher.read(out, 0, out[0]!.length);
    let worst = 0;
    for (let i = 0; i < out[0]!.length; i++) {
      worst = Math.max(worst, Math.abs(out[0]![i]! - source.channels[0]![i]!));
    }
    expect(worst).toBeLessThan(1e-6);
  });

  it('gives the same output however it is read in pieces', () => {
    const source = sine(330, 1.5);
    const whole = render(source, { rate: 1.37, pitch: 1 });
    const renderer = new MusicRenderer(source, { rate: 1.37, pitch: 1 });
    const pieces: Float32Array[][] = [];
    let done = 0;
    let size = 1;
    while (done < whole[0]!.length) {
      const count = Math.min(size, whole[0]!.length - done);
      pieces.push(renderer.render(count));
      done += count;
      size = (size * 7 + 3) % 5000;
    }
    for (let c = 0; c < 2; c++) {
      const joined = new Float32Array(done);
      let at = 0;
      for (const piece of pieces) {
        joined.set(piece[c]!, at);
        at += piece[c]!.length;
      }
      expect(joined).toEqual(whole[c]);
    }
  });

  it('analyses a source again when only its later channels differ', () => {
    const shared = sine(440, 1, 1).channels[0]!;
    const left = sine(300, 1, 1).channels[0]!;
    const right = sine(523, 1, 1).channels[0]!;
    const speed = { rate: 0.75, pitch: 1 };
    // Renders with [shared, left] first, then [shared, right], which must
    // give what a source that was never seen before gives.
    render({ channels: [shared, left], sampleRate: RATE }, speed);
    const reused = render({ channels: [shared, right], sampleRate: RATE }, speed);
    const fresh = render({ channels: [shared.slice(), right], sampleRate: RATE }, speed);
    // Compared as one flag: a diff of arrays this long would take minutes.
    const same = reused.every((channel, c) => channel.every((v, i) => v === fresh[c]![i]));
    expect(same).toBe(true);
  });

  it('turns silence into silence', () => {
    for (const tempo of TEMPOS) {
      const out = render(silence(RATE / 2), { rate: tempo, pitch: 1 });
      for (const channel of out) expect(channel.every((v) => v === 0)).toBe(true);
    }
  });

  it('handles sources shorter than a frame, and empty ones', () => {
    for (const frames of [0, 1, 10, 500]) {
      const source = sine(440, frames / RATE, 2);
      for (const speed of [
        { rate: 1.5, pitch: 1 },
        { rate: 0.75, pitch: 1 },
        { rate: 1.5, pitch: 1.5 },
        { rate: 1.2, pitch: 1.5 },
      ]) {
        const out = render(source, speed, 2000);
        expect(out).toHaveLength(2);
        for (const channel of out) {
          expect(channel).toHaveLength(2000);
          expect(channel.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.6)).toBe(true);
        }
      }
    }
  });

  it('starts at a seek position, also before the start of the source', () => {
    const source = sine(440, 1, 1);
    const [late] = render(source, { rate: 1.5, pitch: 1 }, 4410, RATE / 2);
    expect(rmsWindows(late!, 441, 441)[0]).toBeGreaterThan(0.3);
    const [early] = render(source, { rate: 1.5, pitch: 1 }, 2 * 4410, -RATE / 10);
    // 0.1 s of source before the start is 1/15 s of silence.
    expect(rmsWindows(early!, 441, 0, 2000)[0]).toBe(0);
    expect(rmsWindows(early!, 441, 4410)[0]).toBeGreaterThan(0.3);
  });

  it('rejects invalid tempos', () => {
    expect(() => new TempoStretcher(sine(440, 0.1), 0)).toThrow(RangeError);
    expect(() => new TempoStretcher(sine(440, 0.1), Number.NaN)).toThrow(RangeError);
    expect(() => new MusicRenderer(sine(440, 0.1), { rate: 1, pitch: -1 })).toThrow(RangeError);
  });
});

describe('MusicRenderer', () => {
  it('stretches only when the tempo changes', () => {
    expect(needsStretch({ rate: 1.5, pitch: 1.5 })).toBe(false);
    expect(needsStretch({ rate: 1, pitch: 1 })).toBe(false);
    expect(needsStretch({ rate: 1.5, pitch: 1 })).toBe(true);
    expect(needsStretch({ rate: 1.2, pitch: 1.5 })).toBe(true);
  });

  for (const [rate, pitch] of [
    [1.5, 1.5], // Nightcore
    [0.75, 0.75], // Daycore
    [1.2, 1.5], // Nightcore at 1.2x: the pitch of 1.5x, the tempo of 1.2x
    [0.9, 0.75], // Daycore at 0.9x
    [1.5 * 0.5, 1.5], // Nightcore watched at half speed
  ] as const) {
    it(`plays at rate ${rate} with the pitch shifted by ${pitch}`, () => {
      const source = sine(440, 2);
      const [out] = render(source, { rate, pitch });
      expect(out!.length).toBe(Math.ceil((2 * RATE) / rate));
      const frequency = frequencyOf(out!, 4410, out!.length - 4410);
      expect(frequency / (440 * pitch)).toBeCloseTo(1, 2);
    });
  }

  it('plays the source unchanged at rate 1', () => {
    const source = sine(440, 0.3);
    const out = render(source, { rate: 1, pitch: 1 });
    expect(out[0]).toEqual(source.channels[0]);
  });

  it('resamples with cubic interpolation, from a fractional position', () => {
    // 2 kHz is high enough that linear interpolation would be off by 0.005.
    const source = sine(2000, 1, 1);
    const position = 1000.5;
    const [out] = render(source, { rate: 1.37, pitch: 1.37 }, 4000, position);
    // Away from the very first frames, it follows the source at 1.37x.
    for (let j = 10; j < 4000; j++) {
      const expected = 0.5 * Math.sin((2 * Math.PI * 2000 * (position + j * 1.37)) / RATE);
      expect(Math.abs(out![j]! - expected)).toBeLessThan(1e-3);
    }
  });

  it('keeps a bounded history however long it renders', () => {
    const renderer = new MusicRenderer(sine(440, 20), { rate: 1.2, pitch: 1.5 });
    for (let i = 0; i < 80; i++) renderer.render(RATE / 4);
    // The frames kept for interpolation (private; read here on purpose).
    const history = renderer['history'] as Float32Array[];
    expect(history[0]!.length).toBeLessThan(4096);
  });
});
