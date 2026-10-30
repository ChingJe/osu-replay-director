import { describe, expect, it } from 'vitest';
import { DEFAULT_TRANSITION } from '@ord/core';
import type { ProgramClip, ProgramTimeline } from '@ord/core';
import { planMedia } from '../src/export/audio/media-cues.ts';
import { MixRenderer } from '../src/export/audio/mix-render.ts';
import type { LoopSpan } from '../src/export/audio/loops.ts';
import { CUT_FADE_MS, planMix } from '../src/export/audio/mix-plan.ts';
import type { MixPlan, Pcm } from '../src/export/audio/mix-plan.ts';
import { mix } from '../src/export/audio/mixer.ts';
import { whoosh } from '../src/export/audio/whoosh.ts';
import type { MixAssets } from '../src/export/audio/mixer.ts';
import type { TimedSound } from '../src/playback/sounds.ts';

const OUT = 48_000;

/** A sine of `frequency` Hz on two channels, at `rate`. */
function song(seconds: number, rate = 44_100, frequency = 440, amplitude = 0.5): Pcm {
  const data = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < data.length; i++) {
    data[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / rate);
  }
  return { sampleRate: rate, channels: [data, data.slice()] };
}

/** A short mono click: a decaying 2 kHz burst. */
function click(rate = 44_100): Pcm {
  const data = new Float32Array(Math.round(0.05 * rate));
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.exp(-i / (0.005 * rate)) * Math.sin((2 * Math.PI * 2000 * i) / rate);
  }
  return { sampleRate: rate, channels: [data] };
}

/** Root mean square of `channel` over video ms `from`–`to`. */
function rms(channel: Float32Array, from: number, to: number): number {
  const a = Math.round((from * OUT) / 1000);
  const b = Math.round((to * OUT) / 1000);
  let sum = 0;
  for (let i = a; i < b; i++) sum += channel[i]! ** 2;
  return Math.sqrt(sum / (b - a));
}

function peak(channel: Float32Array, from: number, to: number): number {
  let max = 0;
  for (let i = Math.round((from * OUT) / 1000); i < Math.round((to * OUT) / 1000); i++) {
    max = Math.max(max, Math.abs(channel[i]!));
  }
  return max;
}

const ASSETS: MixAssets = {
  music: song(40),
  samples: new Map([
    ['hit', click()],
    ['spin', { sampleRate: OUT, channels: [song(0.3, OUT, 300, 0.2).channels[0]!] }],
    ['slide', { sampleRate: OUT, channels: [song(0.25, OUT, 400, 0.2).channels[0]!] }],
    ['failsound', click(OUT)],
  ]),
};

const INFO = { volume: 80 } as never;

const SOUNDS: TimedSound[] = Array.from({ length: 300 }, (_, i) => ({
  time: i * 100,
  action: { type: 'hit', info: INFO },
}));

/** A clip before it is placed on the time line. */
type Unplaced = ProgramClip extends infer C
  ? C extends ProgramClip
    ? Omit<C, 'start'>
    : never
  : never;

function sequence(
  clips: Unplaced[],
  clockRate: number,
  failTime: number | null = null,
): ProgramTimeline {
  let at = 0;
  const placed = clips.map((clip) => {
    const withStart = { ...clip, start: at } as ProgramClip;
    at += clip.duration;
    return withStart;
  });
  return {
    clips: placed,
    durationMs: at,
    play: { start: 0, end: 30_000, failTime, clockRate },
    hudContinuity: 'continue',
  };
}

/** Every kind of cue: DT (stretched music), a fade, a fast-forward, loops, a classic failure. */
function busyPlan(): MixPlan {
  const rate = 1.5;
  const timeline = sequence(
    [
      { kind: 'gameplay', duration: 3000 / rate, from: 0, to: 3000, segment: 0 },
      {
        kind: 'transition',
        transition: 'fade',
        duration: 600,
        from: 3000,
        to: 8000,
        settings: { ...DEFAULT_TRANSITION, kind: 'fade' },
      },
      { kind: 'gameplay', duration: 3000 / rate, from: 8000, to: 11_000, segment: 1 },
      {
        kind: 'transition',
        transition: 'fastForward',
        duration: 700,
        from: 11_000,
        to: 20_000,
        settings: { ...DEFAULT_TRANSITION, kind: 'fastForward' },
      },
      { kind: 'gameplay', duration: 3000 / rate, from: 20_000, to: 23_000, segment: 2 },
      { kind: 'failEffect', style: 'classic', duration: 1500, at: 23_000 },
      { kind: 'scene', scene: 'failCard', duration: 1000 },
    ],
    rate,
    23_000,
  );
  return planMix({
    timeline,
    sounds: SOUNDS,
    loops: [
      { kind: 'slide', start: 1000, end: 2600, info: INFO },
      {
        kind: 'spin',
        start: 8500,
        end: 10_500,
        rates: [
          { time: 8500, rate: 0.5 },
          { time: 10_490, rate: 1.7 },
        ],
      },
    ],
    samplesOf: (action) => {
      switch (action.type) {
        case 'hit':
          return [{ url: 'hit', gain: 0.8 }];
        case 'slide':
          return [{ url: 'slide', gain: 0.8 }];
        case 'skin':
          return action.name === 'spinnerspin' ? [{ url: 'spin', gain: 1 }] : [];
        case 'tick':
          return [];
      }
    },
    speed: { rate, pitch: 1 },
    previewTime: -1,
    songLengthMs: 40_000,
    intro: { music: 'preview' },
    outro: { music: 'continue' },
    failSound: 'failsound',
    musicVolume: 80,
    effectsVolume: 70,
    fadeInMs: 1000,
    fadeOutMs: 2000,
  });
}

function concat(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function sameBits(a: Float32Array, b: Float32Array): boolean {
  if (a.length !== b.length) return false;
  const x = new Uint32Array(a.buffer, a.byteOffset, a.length);
  const y = new Uint32Array(b.buffer, b.byteOffset, b.length);
  return x.every((value, i) => value === y[i]);
}

describe('mix', () => {
  it('is exactly as long as the video, 48 kHz stereo', async () => {
    const plan = busyPlan();
    const pcm = await mix(plan, ASSETS);
    expect(pcm.sampleRate).toBe(OUT);
    expect(pcm.channels).toHaveLength(2);
    expect(pcm.channels[0]!.length).toBe(Math.round((plan.durationMs * OUT) / 1000));
    expect(peak(pcm.channels[0]!, 0, plan.durationMs)).toBeGreaterThan(0.05);
  });

  it('gives the same bits in blocks of any size as in one go', () => {
    const plan = busyPlan();
    const whole = new MixRenderer(plan, ASSETS).render(Number.MAX_SAFE_INTEGER);
    const renderer = new MixRenderer(plan, ASSETS);
    const left: Float32Array[] = [];
    const right: Float32Array[] = [];
    const sizes = [1, 4801, 13, 48_000, 777];
    for (let k = 0; renderer.position < renderer.length; k++) {
      const [l, r] = renderer.render(sizes[k % sizes.length]!);
      left.push(l);
      right.push(r);
    }
    expect(sameBits(concat(left), whole[0])).toBe(true);
    expect(sameBits(concat(right), whole[1])).toBe(true);
  });

  it('gives the same bits in blocks as in one go for a 48 kHz song under DT', () => {
    // A song at the output rate is stretched but not resampled.
    const plan = busyPlan();
    const assets: MixAssets = { ...ASSETS, music: song(40, OUT) };
    const whole = new MixRenderer(plan, assets).render(Number.MAX_SAFE_INTEGER);
    const renderer = new MixRenderer(plan, assets);
    const left: Float32Array[] = [];
    const right: Float32Array[] = [];
    const sizes = [4801, 1, 48_000, 999];
    for (let k = 0; renderer.position < renderer.length; k++) {
      const [l, r] = renderer.render(sizes[k % sizes.length]!);
      left.push(l);
      right.push(r);
    }
    expect(sameBits(concat(left), whole[0])).toBe(true);
    expect(sameBits(concat(right), whole[1])).toBe(true);
  });

  it('gives the same bits when the same plan is mixed again', async () => {
    const plan = busyPlan();
    const [a, b] = await Promise.all([mix(plan, ASSETS), mix(busyPlan(), ASSETS)]);
    expect(sameBits(a.channels[0]!, b.channels[0]!)).toBe(true);
    expect(sameBits(a.channels[1]!, b.channels[1]!)).toBe(true);
  });

  it('reports progress after each second and can be aborted', async () => {
    const plan = busyPlan();
    const progress: number[] = [];
    await mix(plan, ASSETS, { onProgress: (fraction) => progress.push(fraction) });
    expect(progress).toHaveLength(Math.ceil(plan.durationMs / 1000));
    expect(progress.at(-1)).toBe(1);
    expect(progress.every((value, i) => i === 0 || value > progress[i - 1]!)).toBe(true);

    const controller = new AbortController();
    const reason = new Error('stop');
    const aborted = mix(plan, ASSETS, {
      signal: controller.signal,
      onProgress: () => controller.abort(reason),
    });
    await expect(aborted).rejects.toBe(reason);
  });

  it('plays only the whoosh during a fast-forward', async () => {
    const plan = busyPlan();
    const ff = plan.whooshes[0]!;
    const pcm = await mix(plan, { music: ASSETS.music, samples: new Map() });
    // The music fades out before it; the whoosh is at most -18 dBFS times the effects volume.
    const inside = peak(pcm.channels[0]!, ff.at + 1, ff.at + ff.duration - 1);
    expect(inside).toBeGreaterThan(0);
    expect(inside).toBeLessThanOrEqual(10 ** (-18 / 20) * plan.effectsGain + 1e-6);
    const pcmNoWhoosh = await mix(
      { ...plan, whooshes: [] },
      { music: ASSETS.music, samples: new Map() },
    );
    expect(peak(pcmNoWhoosh.channels[0]!, ff.at, ff.at + ff.duration)).toBe(0);
  });

  it('winds the music down over a classic failure: its pitch falls, then it is silent', async () => {
    const plan = busyPlan();
    const windDown = plan.music.find((cue) => cue.windDown)!;
    const music = await mix(
      { ...plan, sounds: [], master: [] },
      { music: ASSETS.music, samples: new Map() },
    );
    const left = music.channels[0]!;
    const end = windDown.at + windDown.duration;
    // DT keeps the pitch: 440 Hz at the fail, falling linearly to 0.
    const early = crossings(left, windDown.at + 50, windDown.at + 150);
    const late = crossings(left, windDown.at + 1200, windDown.at + 1300);
    expect(early).toBeGreaterThanOrEqual(38);
    expect(early).toBeLessThanOrEqual(45);
    expect(late).toBeLessThan(early / 3);
    // The song (0.5 peak) at the music volume (0.8), not faded.
    expect(rms(left, windDown.at + 50, windDown.at + 150)).toBeCloseTo((0.5 * 0.8) / Math.SQRT2, 2);
    expect(peak(left, end - 1, end + 500)).toBeLessThan(0.02);
  });
});

/** Rising zero crossings of `channel` over video ms `from`–`to`. */
function crossings(channel: Float32Array, from: number, to: number): number {
  let count = 0;
  for (let i = Math.round((from * OUT) / 1000) + 1; i < Math.round((to * OUT) / 1000); i++) {
    if (channel[i - 1]! < 0 && channel[i]! >= 0) count++;
  }
  return count;
}

describe('mix of a cut', () => {
  /**
   * Two segments of a steady sine joined by a cut (or a fast-forward of `whooshMs`), with
   * `sounds` (all played by the sample `hit`) and `loops` (by the sample `loop`).
   */
  function cutPlan(sounds: TimedSound[] = [], loops: LoopSpan[] = [], whooshMs = 0): MixPlan {
    const timeline = sequence(
      [
        { kind: 'gameplay', duration: 2000, from: 0, to: 2000, segment: 0 },
        {
          kind: 'transition',
          transition: whooshMs > 0 ? 'fastForward' : 'cut',
          duration: whooshMs,
          from: 2000,
          to: 6000,
          settings: DEFAULT_TRANSITION,
        },
        { kind: 'gameplay', duration: 2000, from: 6000, to: 8000, segment: 1 },
      ],
      1,
    );
    return planMix({
      timeline,
      sounds,
      loops,
      samplesOf: (action) => {
        switch (action.type) {
          case 'hit':
            return [{ url: 'hit', gain: 1 }];
          case 'slide':
            return [{ url: 'loop', gain: 1 }];
          default:
            return [];
        }
      },
      speed: { rate: 1, pitch: 1 },
      previewTime: -1,
      songLengthMs: 40_000,
      intro: { music: 'none' },
      outro: { music: 'none' },
      failSound: null,
      musicVolume: 100,
      effectsVolume: 100,
      fadeInMs: 0,
      fadeOutMs: 0,
    });
  }

  it('fades the music out over the last 40 ms before it and in over the first 40 ms after', async () => {
    const pcm = await mix(cutPlan(), { music: song(40, OUT, 1000), samples: new Map() });
    const left = pcm.channels[0]!;
    const full = 0.5 / Math.SQRT2;
    expect(rms(left, 1000, 1500)).toBeCloseTo(full, 2);
    // The middle of each fade: about half the amplitude.
    expect(rms(left, 1975, 1985) / full).toBeCloseTo(0.5, 1);
    expect(rms(left, 2015, 2025) / full).toBeCloseTo(0.5, 1);
    expect(peak(left, 1999.98, 2000.02)).toBeLessThan(0.01);
    expect(rms(left, 2100, 2500)).toBeCloseTo(full, 2);
  });

  /** A hit 10 ms before the end of the first segment: its 50 ms sample would ring on past it. */
  const LATE_HIT: TimedSound[] = [{ time: 1990, action: { type: 'hit', info: INFO } }];
  const SAMPLES = new Map([['hit', click(OUT)]]);

  it(`ends a hit sound ringing past the cut with the music's ${CUT_FADE_MS} ms fade`, async () => {
    const left = (await mix(cutPlan(LATE_HIT), { music: null, samples: SAMPLES })).channels[0]!;
    expect(peak(left, 1990, 2000)).toBeGreaterThan(0);
    expect(peak(left, 2000, 2100)).toBe(0);
    // Within the fade: at most what is left of the fade's gain at 1990 (a quarter).
    expect(peak(left, 1990, 2000)).toBeLessThanOrEqual(0.25 + 1e-6);
  });

  it('ends a hit sound ringing past the start of a fast-forward', async () => {
    const plan = cutPlan(LATE_HIT, [], 700);
    const left = (await mix({ ...plan, whooshes: [] }, { music: null, samples: SAMPLES }))
      .channels[0]!;
    expect(peak(left, 1990, 2000)).toBeGreaterThan(0);
    expect(peak(left, 2000, 2100)).toBe(0);
  });

  it('fades a slide loop out where it stops, mid-clip and at the cut', async () => {
    // 455 Hz does not fit the 100 ms sample: the loop is cut off mid-wave.
    const tone = song(0.1, OUT, 455, 0.4).channels[0]!;
    const assets: MixAssets = {
      music: null,
      samples: new Map([['loop', { sampleRate: OUT, channels: [tone] }]]),
    };
    const loops: LoopSpan[] = [
      { kind: 'slide', start: 500, end: 1033, info: INFO },
      { kind: 'slide', start: 1500, end: 2500, info: INFO },
    ];
    const left = (await mix(cutPlan([], loops), assets)).channels[0]!;
    for (const end of [1033, 2000]) {
      expect(rms(left, end - 100, end - 50)).toBeCloseTo(0.4 / Math.SQRT2, 2);
      // The last half millisecond before the stop is near silence, the frames after it silent.
      expect(peak(left, end - 0.5, end)).toBeLessThan(0.03);
      expect(peak(left, end, end + 50)).toBe(0);
    }
  });
});

describe('mix of a fade at the end of the play', () => {
  /** A fade after a side that ends 100 ms before the play does (its fail). */
  function clampedPlan(): MixPlan {
    const line = sequence(
      [
        { kind: 'gameplay', duration: 2000, from: 0, to: 2000, segment: 0 },
        {
          kind: 'transition',
          transition: 'fade',
          duration: 600,
          from: 2000,
          to: 6000,
          settings: { ...DEFAULT_TRANSITION, kind: 'fade' },
        },
        { kind: 'gameplay', duration: 2000, from: 6000, to: 8000, segment: 1 },
      ],
      1,
    );
    return planMix({
      timeline: { ...line, play: { ...line.play, end: 2100 } },
      sounds: [],
      loops: [],
      samplesOf: () => [],
      speed: { rate: 1, pitch: 1 },
      previewTime: -1,
      songLengthMs: 40_000,
      intro: { music: 'none' },
      outro: { music: 'none' },
      failSound: null,
      musicVolume: 100,
      effectsVolume: 100,
      fadeInMs: 0,
      fadeOutMs: 0,
    });
  }

  it('fades the music out to silence where the picture holds, without a click', async () => {
    const plan = clampedPlan();
    const pcm = await mix(plan, { music: song(40, OUT, 1000), samples: new Map() });
    const left = pcm.channels[0]!;
    // Two thirds of the way down the fade, the music still sounds.
    expect(peak(left, 2070, 2085)).toBeGreaterThan(0.3);
    // Then it falls to about 0 at the stop and is silent until the next side starts.
    expect(peak(left, 2099.95, 2100)).toBeLessThan(0.003);
    expect(peak(left, 2100, 2300)).toBe(0);

    const whole = new MixRenderer(plan, { music: song(40, OUT, 1000), samples: new Map() });
    const renderer = new MixRenderer(plan, { music: song(40, OUT, 1000), samples: new Map() });
    const parts: Float32Array[] = [];
    while (renderer.position < renderer.length) parts.push(renderer.render(997)[0]);
    expect(sameBits(concat(parts), whole.render(Number.MAX_SAFE_INTEGER)[0])).toBe(true);
  });
});

describe('the music of a mix', () => {
  const cases = [
    { name: 'at rate 1', speed: { rate: 1, pitch: 1 }, hz: 440 },
    { name: 'with DT (pitch kept)', speed: { rate: 1.5, pitch: 1 }, hz: 440 },
    { name: 'with NC (pitch raised)', speed: { rate: 1.5, pitch: 1.5 }, hz: 660 },
    { name: 'with HT (pitch kept)', speed: { rate: 0.75, pitch: 1 }, hz: 440 },
  ];
  for (const { name, speed, hz } of cases) {
    it(`plays a 44.1 kHz song at the right pitch ${name}`, async () => {
      const plan: MixPlan = {
        durationMs: 2000,
        music: [{ at: 0, duration: 2000, from: 1000, speed, gain: [] }],
        sounds: [],
        musicGain: 1,
        effectsGain: 1,
        master: [],
        whooshes: [],
        media: [],
      };
      const pcm = await mix(plan, { music: song(10), samples: new Map() });
      const counted = crossings(pcm.channels[0]!, 500, 1500);
      expect(Math.abs(counted - hz)).toBeLessThanOrEqual(2);
    });
  }
});

describe('the samples of a mix', () => {
  it('plays a mono sample on both channels, resampled to 48 kHz, at its gains', async () => {
    const sample = click(44_100);
    const plan: MixPlan = {
      durationMs: 200,
      music: [],
      sounds: [{ at: 100, sample: 'hit', gain: 0.5 }],
      musicGain: 1,
      effectsGain: 0.5,
      master: [],
      whooshes: [],
      media: [],
    };
    const pcm = await mix(plan, { music: null, samples: new Map([['hit', sample]]) });
    const [left, right] = pcm.channels;
    expect(sameBits(left!, right!)).toBe(true);
    expect(peak(left!, 0, 100)).toBe(0);
    const source = Math.max(...sample.channels[0]!.map(Math.abs));
    expect(peak(left!, 100, 160)).toBeCloseTo(source * 0.25, 2);
    // 50 ms of sample at 48 kHz, starting at 100 ms.
    expect(left![Math.round(0.15 * OUT) + 2]).toBe(0);
  });

  it('repeats a loop without gaps until it ends', async () => {
    const tone = song(0.1, OUT, 500, 0.4).channels[0]!;
    const plan: MixPlan = {
      durationMs: 1000,
      music: [],
      sounds: [{ at: 100, sample: 'loop', gain: 1, loopUntil: 900 }],
      musicGain: 1,
      effectsGain: 1,
      master: [],
      whooshes: [],
      media: [],
    };
    const pcm = await mix(plan, {
      music: null,
      samples: new Map([['loop', { sampleRate: OUT, channels: [tone] }]]),
    });
    const left = pcm.channels[0]!;
    // 500 Hz fits the 100 ms sample exactly: the loop is a steady tone.
    for (let at = 100; at < 800; at += 100)
      expect(rms(left, at, at + 100)).toBeCloseTo(0.4 / Math.SQRT2, 3);
    expect(rms(left, 800, 890)).toBeCloseTo(0.4 / Math.SQRT2, 3);
    // It fades out over its last 8 ms.
    expect(peak(left, 896, 900)).toBeLessThanOrEqual(0.2 + 1e-6);
    expect(peak(left, 900, 1000)).toBe(0);
    expect(peak(left, 0, 100)).toBe(0);
  });

  it('plays nothing for a missing sample or a missing song', async () => {
    const plan = busyPlan();
    const pcm = await mix(plan, { music: null, samples: new Map() });
    // Only the whoosh is left.
    const ff = plan.whooshes[0]!;
    expect(peak(pcm.channels[0]!, 0, ff.at)).toBe(0);
    expect(peak(pcm.channels[0]!, ff.at + ff.duration, plan.durationMs)).toBe(0);
  });
});

describe('whoosh', () => {
  it('peaks at -18 dBFS and is the same every time', () => {
    const a = whoosh(800);
    expect(a).toHaveLength(Math.round(0.8 * OUT));
    expect(Math.max(...a.map(Math.abs))).toBeCloseTo(10 ** (-18 / 20), 6);
    expect(sameBits(a, whoosh(800))).toBe(true);
    // A swell: quiet at both ends.
    expect(Math.abs(a[0]!)).toBeLessThan(0.001);
    expect(Math.abs(a.at(-1)!)).toBeLessThan(0.001);
    expect(whoosh(0)).toHaveLength(0);
  });
});

describe('the sound of video elements in a mix', () => {
  /** A ramp: sample `i` is `i / 100000`, so that a sample tells where in the sound it is. */
  const ramp: Pcm = {
    sampleRate: OUT,
    channels: [Float32Array.from({ length: 48_000 }, (_, i) => i / 100_000)],
  };
  const plan = (cue: Partial<MixPlan['media'][number]>): MixPlan => ({
    durationMs: 3000,
    music: [],
    sounds: [],
    musicGain: 1,
    effectsGain: 1,
    master: [],
    whooshes: [],
    media: [
      { at: 500, duration: 2000, sample: 'video', from: 250, gain: 0.5, envelope: [], ...cue },
    ],
  });
  const frame = (ms: number): number => Math.round((ms * OUT) / 1000);

  it('plays from the element time, wrapping where the video loops, silent past its sound', async () => {
    const assets = { music: null, samples: new Map([['video', ramp]]) };
    const looping = (await mix(plan({ period: 800 }), assets)).channels[0]!;
    expect(looping[frame(400)]).toBe(0);
    // At video 500 the element time is 250 ms: sample 12000, at half gain.
    expect(looping[frame(500)]).toBeCloseTo((frame(250) / 100_000) * 0.5, 6);
    // Video 1100 is element time 850, which wraps to 50.
    expect(looping[frame(1100)]).toBeCloseTo((frame(50) / 100_000) * 0.5, 6);
    expect(looping[frame(2600)]).toBe(0);
    const once = (await mix(plan({}), assets)).channels[0]!;
    // Element time 1250 at video 1500: past the 1 s sound, silent.
    expect(once[frame(1200)]).toBeCloseTo((frame(950) / 100_000) * 0.5, 6);
    expect(once[frame(1500)]).toBe(0);
  });

  it('runs on into the results with its picture, or starts again there with it', async () => {
    const assets = { music: null, samples: new Map([['video', ramp]]) };
    // 1.5 s of gameplay from video 500, then 1 s of results.
    const timeline: ProgramTimeline = {
      clips: [
        { kind: 'scene', scene: 'playerCard', start: 0, duration: 500 },
        { kind: 'gameplay', start: 500, duration: 1500, from: 0, to: 1500, segment: 0 },
        { kind: 'scene', scene: 'results', start: 2000, duration: 1000 },
      ],
      durationMs: 3000,
      play: { start: 0, end: 1500, failTime: null, clockRate: 1 },
      hudContinuity: 'continue',
    };
    const media = {
      sample: 'video',
      gain: 1,
      loop: true,
      durationMs: 1000,
      windows: () => null,
      sceneWindows: (scene: string) => (scene === 'results' ? null : []),
      sceneStart: () => 0,
    };
    const played = (await mix({ ...plan({}), media: planMedia(media, timeline) }, assets))
      .channels[0]!;
    const value = (elementMs: number): number => frame(elementMs % 1000) / 100_000;
    // The gameplay: its element time from the gameplay's start, looping each second.
    expect(played[frame(400)]).toBe(0);
    expect(played[frame(1000)]).toBeCloseTo(value(500), 6);
    expect(played[frame(1900)]).toBeCloseTo(value(1400), 6);
    // Faded out into the cut and in after it: no click.
    expect(Math.abs(played[frame(2000) - 1]!)).toBeLessThan(0.002);
    expect(Math.abs(played[frame(2000)]!)).toBeLessThan(0.002);
    // The results: from the start of the file again, as the picture is.
    expect(played[frame(2100)]).toBeCloseTo(value(100), 6);
    expect(played[frame(2900)]).toBeCloseTo(value(900), 6);
    // Shown in the results only: silent through the gameplay, from the file's start after it.
    const resultsOnly = { ...media, windows: () => [] };
    const after = (await mix({ ...plan({}), media: planMedia(resultsOnly, timeline) }, assets))
      .channels[0]!;
    expect(peak(after, 0, 2000)).toBe(0);
    expect(after[frame(2500)]).toBeCloseTo(value(500), 6);
  });

  it('gives the same bits in blocks of any size, and nothing for a sound not decoded', async () => {
    const assets = { music: null, samples: new Map([['video', ramp]]) };
    const whole = new MixRenderer(plan({ period: 700 }), assets).render(Number.MAX_SAFE_INTEGER)[0];
    const renderer = new MixRenderer(plan({ period: 700 }), assets);
    const parts: Float32Array[] = [];
    while (renderer.position < renderer.length) parts.push(renderer.render(1013)[0]);
    expect(sameBits(concat(parts), whole)).toBe(true);
    const silent = await mix(plan({}), { music: null, samples: new Map() });
    expect(peak(silent.channels[0]!, 0, 3000)).toBe(0);
  });
});
