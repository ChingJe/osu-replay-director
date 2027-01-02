/**
 * The built-in hitsounds, synthesised offline sample by sample.
 *
 * One set is shared by every style. It is bass-led: the basic hit is a low,
 * round thump with a small mid-range attack, and all three sample sets use
 * it. Relative levels follow the median of common skins: whistles and
 * finishes are a few dB below the hit, slider ticks much quieter, and the
 * slider slide and slider whistle are silent, as in most skins.
 *
 * The voices model the Web Audio nodes they were designed with (oscillators
 * with exponential frequency glides, biquad-filtered noise and exponential
 * gain envelopes), following the formulas of the Web Audio specification.
 */

export const SAMPLE_RATE = 44100;
/** Every sound starts this long after the beginning of its file. */
const START = 0.002;

const dB = (x: number): number => Math.pow(10, x / 20);

/**
 * Applied to every file. The layers of the basic hit add up to just over full
 * scale; this leaves about 1.4 dB of headroom without changing the balance.
 */
const OUTPUT_GAIN = dB(-1.5);

/** Value of an exponential ramp from (t0, v0) to (t1, v1) at time t. */
function expRamp(t: number, t0: number, v0: number, t1: number, v1: number): number {
  if (t <= t0) return v0;
  if (t >= t1) return v1;
  return v0 * Math.pow(v1 / v0, (t - t0) / (t1 - t0));
}

const FLOOR = 0.0001;

/** The envelope used everywhere: up to `peak` in `a`, back down to the floor in `d`. */
function envelope(t: number, start: number, a: number, peak: number, d: number): number {
  const p = Math.max(0.0002, peak);
  return t < start + a
    ? expRamp(t, start, FLOOR, start + a, p)
    : expRamp(t, start + a, p, start + a + d, FLOOR);
}

class Track {
  readonly samples: Float64Array;
  /** Time after which nothing more sounds. */
  end = 0;
  constructor(seconds: number) {
    this.samples = new Float64Array(Math.ceil(seconds * SAMPLE_RATE));
  }

  /** Runs `voice` for every sample from `start` (inclusive) to `stop`. */
  render(start: number, stop: number, voice: (t: number, n: number) => number): void {
    this.end = Math.max(this.end, stop);
    const first = Math.ceil(start * SAMPLE_RATE);
    const last = Math.min(this.samples.length, Math.ceil(stop * SAMPLE_RATE));
    for (let i = first; i < last; i++) this.samples[i]! += voice(i / SAMPLE_RATE, i - first);
  }
}

interface ToneOptions {
  f0?: number;
  f1?: number;
  a?: number;
  peak?: number;
  d?: number;
  glide?: number;
}

/** A sine whose frequency glides exponentially from f0 to f1, under the envelope. */
function tone(track: Track, t: number, options: ToneOptions): void {
  const { f0 = 800, f1 = 300, a = 0.001, peak = 0.5, d = 0.08, glide = 0.04 } = options;
  const target = Math.max(20, f1);
  let phase = 0;
  track.render(t, t + a + d + 0.05, (time) => {
    const out = Math.sin(2 * Math.PI * phase) * envelope(time, t, a, peak, d);
    phase += expRamp(time, t, f0, t + glide, target) / SAMPLE_RATE;
    return out;
  });
}

interface FmOptions {
  carrier?: number;
  ratio?: number;
  index?: number;
  peak?: number;
  d?: number;
  a?: number;
}

/** A sine carrier frequency-modulated by a sine whose depth decays. */
function fm(track: Track, t: number, options: FmOptions): void {
  const { carrier = 880, ratio = 3.5, index = 400, peak = 0.3, d = 0.6, a = 0.002 } = options;
  let phase = 0;
  let modPhase = 0;
  track.render(t, t + a + d + 0.05, (time) => {
    const out = Math.sin(2 * Math.PI * phase) * envelope(time, t, a, peak, d);
    const depth = expRamp(time, t, index, t + d, 1);
    phase += (carrier + Math.sin(2 * Math.PI * modPhase) * depth) / SAMPLE_RATE;
    modPhase += (carrier * ratio) / SAMPLE_RATE;
    return out;
  });
}

/** Two seconds of reproducible white noise (a fixed linear congruential generator). */
const NOISE: Float64Array = (() => {
  const data = new Float64Array(SAMPLE_RATE * 2);
  let s = 12345;
  for (let i = 0; i < data.length; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    data[i] = s / 0x3fffffff - 1;
  }
  return data;
})();
/** Noise is read from this offset into the buffer. */
const NOISE_OFFSET = Math.round(0.37 * SAMPLE_RATE);

interface NoiseOptions {
  type?: 'bandpass' | 'lowpass' | 'highpass';
  freq?: number;
  q?: number;
  a?: number;
  peak?: number;
  d?: number;
}

/** Biquad coefficients as defined by the Web Audio specification. */
function biquad(type: NonNullable<NoiseOptions['type']>, freq: number, q: number): number[] {
  const w0 = (2 * Math.PI * freq) / SAMPLE_RATE;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (type === 'bandpass') {
    const alpha = sin / (2 * q);
    [b0, b1, b2, a0, a1, a2] = [alpha, 0, -alpha, 1 + alpha, -2 * cos, 1 - alpha];
  } else {
    // For low- and high-pass filters Web Audio reads Q in decibels.
    const alpha = sin / (2 * Math.pow(10, q / 20));
    const k = type === 'lowpass' ? (1 - cos) / 2 : (1 + cos) / 2;
    const k1 = type === 'lowpass' ? 1 - cos : -(1 + cos);
    [b0, b1, b2, a0, a1, a2] = [k, k1, k, 1 + alpha, -2 * cos, 1 - alpha];
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

/** Filtered noise under the envelope. */
function noise(track: Track, t: number, options: NoiseOptions): void {
  const { type = 'bandpass', freq = 3000, q = 1, a = 0.001, peak = 0.5, d = 0.05 } = options;
  const [b0, b1, b2, a1, a2] = biquad(type, freq, q) as [number, number, number, number, number];
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  track.render(t, t + a + d + 0.05, (time, n) => {
    const x = NOISE[(NOISE_OFFSET + n) % NOISE.length]!;
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y * envelope(time, t, a, peak, d);
  });
}

export type SampleSet = 'normal' | 'soft' | 'drum';
export type HitSound =
  | 'hitnormal'
  | 'hitwhistle'
  | 'hitfinish'
  | 'hitclap'
  | 'slidertick'
  | 'sliderslide'
  | 'sliderwhistle';

/** The shared hit: a low thump with a small mid-range attack, plus a deeper drum layer. */
function hit(track: Track, t: number): void {
  tone(track, t, { f0: 210, f1: 85, peak: 0.85, d: 0.13, glide: 0.06 });
  tone(track, t, { f0: 640, f1: 330, peak: 0.22, d: 0.045, glide: 0.02 });
  noise(track, t, { type: 'lowpass', freq: 1100, q: 0.7, peak: 0.18, d: 0.025 });
  tone(track, t, { f0: 120, f1: 48, peak: 0.35, d: 0.12, glide: 0.07 });
}

function finish(track: Track, t: number, set: SampleSet): void {
  tone(track, t, { f0: 150, f1: 60, peak: 0.6 * dB(-3), d: 0.35, glide: 0.18 });
  noise(track, t, {
    type: 'bandpass',
    freq: set === 'drum' ? 1800 : 2400,
    q: 0.6,
    peak: 0.22 * dB(-3),
    d: set === 'soft' ? 0.4 : 0.3,
  });
  fm(track, t, {
    carrier: set === 'soft' ? 520 : 330,
    ratio: set === 'soft' ? 2 : 3.73,
    index: set === 'soft' ? 120 : 260,
    peak: 0.12 * dB(-3),
    d: 0.4,
  });
}

function clap(track: Track, t: number, set: SampleSet): void {
  for (let i = 0; i < 3; i++) {
    noise(track, t + i * 0.009, {
      freq: set === 'drum' ? 900 : 1100,
      q: 0.9,
      peak: 2.2,
      d: i === 2 ? 0.1 : 0.01,
    });
  }
  tone(track, t, { f0: 260, f1: 160, peak: 0.35, d: 0.07, glide: 0.04 });
}

/** A sound file: mono samples in -1..1, or an empty array for a silent file. */
export type Sound = Float64Array;

/** Length of the silent placeholder files, in samples (10 ms). */
const SILENT_LENGTH = 441;

function silent(): Sound {
  return new Float64Array(SILENT_LENGTH);
}

/** Renders a one-shot sound and trims it after its last voice ends. */
function oneShot(draw: (track: Track, t: number) => void): Sound {
  const track = new Track(2);
  draw(track, START);
  const length = Math.min(track.samples.length, Math.ceil(track.end * SAMPLE_RATE));
  const out = track.samples.slice(0, length).map((v) => v * OUTPUT_GAIN);
  // A 2 ms fade removes the step where the last voice stops.
  const fade = Math.round(0.002 * SAMPLE_RATE);
  for (let i = 0; i < fade && i < length; i++) out[length - 1 - i]! *= i / fade;
  return out;
}

export function hitSound(set: SampleSet, name: HitSound): Sound {
  switch (name) {
    case 'hitnormal':
      return oneShot((track, t) => hit(track, t));
    case 'hitwhistle':
      return oneShot((track, t) =>
        tone(track, t, {
          f0: set === 'soft' ? 760 : 920,
          f1: set === 'soft' ? 700 : 860,
          peak: 0.6 * dB(-4),
          d: 0.2,
          glide: 0.14,
          a: 0.008,
        }),
      );
    case 'hitfinish':
      return oneShot((track, t) => finish(track, t, set));
    case 'hitclap':
      return oneShot((track, t) => clap(track, t, set));
    case 'slidertick':
      if (set === 'drum') return silent();
      return oneShot((track, t) =>
        tone(track, t, { f0: 780, f1: 620, peak: 0.6 * dB(-15), d: 0.04, glide: 0.02 }),
      );
    case 'sliderslide':
    case 'sliderwhistle':
      return silent();
  }
}

/**
 * The spinner spin loop: a steady low sine with a whole number of cycles, so
 * that it loops without a click. Players raise its pitch as the spinner
 * speeds up.
 */
function spinnerSpin(): Sound {
  const frequency = 200;
  const cycles = 100;
  const length = Math.round((cycles * SAMPLE_RATE) / frequency);
  const level = 0.35 * dB(-28) * OUTPUT_GAIN;
  const out = new Float64Array(length);
  for (let i = 0; i < length; i++)
    out[i] = Math.sin((2 * Math.PI * frequency * i) / SAMPLE_RATE) * level;
  return out;
}

/** Every sound file of the skin, by file name. */
export function allSounds(): Map<string, Sound> {
  const sounds = new Map<string, Sound>();
  const sets: SampleSet[] = ['normal', 'soft', 'drum'];
  const names: HitSound[] = [
    'hitnormal',
    'hitwhistle',
    'hitfinish',
    'hitclap',
    'slidertick',
    'sliderslide',
    'sliderwhistle',
  ];
  for (const set of sets)
    for (const name of names) sounds.set(`${set}-${name}.wav`, hitSound(set, name));

  sounds.set('spinnerspin.wav', spinnerSpin());
  sounds.set(
    'spinnerbonus.wav',
    oneShot((track, t) => fm(track, t, { carrier: 880, ratio: 2, index: 90, peak: 0.55, d: 0.25 })),
  );
  sounds.set(
    'combobreak.wav',
    oneShot((track, t) =>
      tone(track, t, { f0: 300, f1: 60, peak: 0.6 * dB(-3), d: 0.32, glide: 0.25 }),
    ),
  );

  // Break results: a short rising pair of notes, and a falling tone.
  sounds.set(
    'sectionpass.wav',
    oneShot((track, t) => {
      fm(track, t, { carrier: 523, ratio: 2, index: 60, peak: 0.3, d: 0.18 });
      fm(track, t + 0.11, { carrier: 784, ratio: 2, index: 60, peak: 0.3, d: 0.3 });
    }),
  );
  sounds.set(
    'sectionfail.wav',
    oneShot((track, t) => tone(track, t, { f0: 260, f1: 70, peak: 0.45, d: 0.45, glide: 0.35 })),
  );

  // Nightcore beats reuse the hit sounds; the hat is a short, quiet tick.
  sounds.set(
    'nightcore-kick.wav',
    oneShot((track, t) => hit(track, t)),
  );
  sounds.set(
    'nightcore-clap.wav',
    oneShot((track, t) => clap(track, t, 'normal')),
  );
  sounds.set(
    'nightcore-finish.wav',
    oneShot((track, t) => finish(track, t, 'normal')),
  );
  sounds.set(
    'nightcore-hat.wav',
    oneShot((track, t) =>
      noise(track, t, { type: 'highpass', freq: 6000, q: 0, peak: 0.2, d: 0.03 }),
    ),
  );

  // Silent, as in most skins.
  for (const name of ['failsound', 'applause', 'readys', 'count3s', 'count2s', 'count1s', 'gos']) {
    sounds.set(`${name}.wav`, silent());
  }
  return sounds;
}

/** Encodes mono samples as a 16-bit PCM WAV file. */
export function encodeWav(samples: Sound, rate = SAMPLE_RATE): Uint8Array {
  const n = samples.length;
  const out = new Uint8Array(44 + n * 2);
  const view = new DataView(out.buffer);
  const ascii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i++) out[offset + i] = text.charCodeAt(i);
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + n * 2, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i]!)) * 32767), true);
  }
  return out;
}
