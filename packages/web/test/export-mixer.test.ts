import { describe, expect, it, vi } from 'vitest';
import type { GainCurve } from '@ord/core';
import type { Level } from '@ord/core/edit';
import { MixRenderer } from '../src/export/audio/mix-render.ts';
import type { MixPlan, Pcm } from '../src/export/audio/mix-types.ts';
import { BlockMixer, mix, mixBlocks } from '../src/export/audio/mixer.ts';
import type { MixAssets } from '../src/export/audio/mixer.ts';
import { nextTurn } from '../../../test-support/timing.ts';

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

/** A level of `constant` times `curves`. */
function level(constant: number, ...curves: GainCurve[]): Level {
  return { constant, curves };
}

const FADE_OUT_AT_2000: GainCurve = [
  { at: 1960, gain: 1 },
  { at: 2000, gain: 0 },
];

/** A plan with the cues given. */
function plan(parts: Partial<MixPlan> & { durationMs: number }): MixPlan {
  return { music: [], sounds: [], media: [], ...parts };
}

/** Every kind of cue: DT (stretched music), hit sounds with a fade, loops, a classic failure. */
function busyPlan(): MixPlan {
  const hits = Array.from({ length: 40 }, (_, i) => ({
    at: 50 + i * 100,
    sample: 'hit',
    level: level(0.8 * 0.7, FADE_OUT_AT_2000),
  }));
  return plan({
    durationMs: 6000,
    music: [
      {
        at: 0,
        duration: 2000,
        from: 0,
        speed: { rate: 1.5, pitch: 1 },
        level: level(0.8, FADE_OUT_AT_2000),
      },
      { at: 3000, duration: 1500, from: 8000, speed: { rate: 1.5, pitch: 1 }, level: level(0.8) },
      {
        at: 4500,
        duration: 1500,
        from: 12_000,
        speed: { rate: 1.5, pitch: 1 },
        windDown: { elapsed: 0, total: 1500 },
        // The schedule fades the failure's sound out at its end.
        level: level(0.8, [
          { at: 5960, gain: 1 },
          { at: 6000, gain: 0 },
        ]),
      },
    ],
    sounds: [
      ...hits,
      { at: 100, sample: 'slide', level: level(0.56), loopUntil: 900 },
      {
        at: 3200,
        sample: 'spin',
        level: level(0.7),
        loopUntil: 4200,
        rate: [
          { at: 3200, gain: 0.5 },
          { at: 4200, gain: 1.7 },
        ],
      },
      { at: 4500, sample: 'failsound', level: level(0.7) },
    ],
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

/** Rising zero crossings of `channel` over video ms `from`–`to`. */
function crossings(channel: Float32Array, from: number, to: number): number {
  let count = 0;
  for (let i = Math.round((from * OUT) / 1000) + 1; i < Math.round((to * OUT) / 1000); i++) {
    if (channel[i - 1]! < 0 && channel[i]! >= 0) count++;
  }
  return count;
}

function blocks(plan: MixPlan, assets: MixAssets, sizes: number[]): [Float32Array, Float32Array] {
  const renderer = new MixRenderer(plan, assets);
  const left: Float32Array[] = [];
  const right: Float32Array[] = [];
  for (let k = 0; renderer.position < renderer.length; k++) {
    const [l, r] = renderer.render(sizes[k % sizes.length]!);
    left.push(l);
    right.push(r);
  }
  return [concat(left), concat(right)];
}

describe('mix', () => {
  it('is exactly as long as the video, 48 kHz stereo', async () => {
    const mixed = busyPlan();
    const pcm = await mix(mixed, ASSETS);
    expect(pcm.sampleRate).toBe(OUT);
    expect(pcm.channels).toHaveLength(2);
    expect(pcm.channels[0]!.length).toBe(Math.round((mixed.durationMs * OUT) / 1000));
    expect(peak(pcm.channels[0]!, 0, mixed.durationMs)).toBeGreaterThan(0.05);
  });

  it('gives the same bits in blocks of any size as in one go', () => {
    const mixed = busyPlan();
    const whole = new MixRenderer(mixed, ASSETS).render(Number.MAX_SAFE_INTEGER);
    const [left, right] = blocks(mixed, ASSETS, [1, 4801, 13, 48_000, 777]);
    expect(sameBits(left, whole[0])).toBe(true);
    expect(sameBits(right, whole[1])).toBe(true);
  });

  it('gives the same bits in blocks as in one go for a 48 kHz song under DT', () => {
    // A song at the output rate is stretched but not resampled.
    const mixed = busyPlan();
    const assets: MixAssets = { ...ASSETS, music: song(40, OUT) };
    const whole = new MixRenderer(mixed, assets).render(Number.MAX_SAFE_INTEGER);
    const [left, right] = blocks(mixed, assets, [4801, 1, 48_000, 999]);
    expect(sameBits(left, whole[0])).toBe(true);
    expect(sameBits(right, whole[1])).toBe(true);
  });

  it('gives the same bits when the same plan is mixed again', async () => {
    const [a, b] = await Promise.all([mix(busyPlan(), ASSETS), mix(busyPlan(), ASSETS)]);
    expect(sameBits(a.channels[0]!, b.channels[0]!)).toBe(true);
    expect(sameBits(a.channels[1]!, b.channels[1]!)).toBe(true);
  });

  it('reports progress after each second and can be aborted', async () => {
    const mixed = busyPlan();
    const progress: number[] = [];
    await mix(mixed, ASSETS, { onProgress: (fraction) => progress.push(fraction) });
    expect(progress).toHaveLength(Math.ceil(mixed.durationMs / 1000));
    expect(progress.at(-1)).toBe(1);
    expect(progress.every((value, i) => i === 0 || value > progress[i - 1]!)).toBe(true);

    const controller = new AbortController();
    const reason = new Error('stop');
    const aborted = mix(mixed, ASSETS, {
      signal: controller.signal,
      onProgress: () => controller.abort(reason),
    });
    await expect(aborted).rejects.toBe(reason);
  });

  it('plays the rest of a sample that a range cut into, and nothing once it has ended', async () => {
    const assets: MixAssets = { music: null, samples: ASSETS.samples };
    const render = async (offset: number) =>
      (
        await mix(
          plan({
            durationMs: 500,
            sounds: [{ at: 0, sample: 'spin', level: level(1), ...(offset > 0 ? { offset } : {}) }],
          }),
          assets,
        )
      ).channels[0]!;
    const whole = await render(0);
    const cut = await render(100);
    // The sample is 300 ms: from 100 ms in, 200 ms of it are left, the same samples as before.
    const frames = Math.round((100 * OUT) / 1000);
    expect(sameBits(cut.subarray(0, 9600), whole.subarray(frames, frames + 9600))).toBe(true);
    expect(peak(cut, 201, 500)).toBe(0);
    expect(peak(whole, 0, 300)).toBeGreaterThan(0.1);
    expect(peak(await render(300), 0, 500)).toBe(0);
    expect(peak(await render(4000), 0, 500)).toBe(0);
  });

  it('winds the music down over a classic failure: its pitch falls, then it is silent', async () => {
    const mixed = busyPlan();
    const windDown = mixed.music.find((cue) => cue.windDown)!;
    const music = await mix({ ...mixed, sounds: [] }, { music: ASSETS.music, samples: new Map() });
    const left = music.channels[0]!;
    const end = windDown.at + windDown.duration;
    // DT keeps the pitch: 440 Hz at the fail, falling linearly to 0.
    const early = crossings(left, windDown.at + 50, windDown.at + 150);
    const late = crossings(left, windDown.at + 1200, windDown.at + 1300);
    expect(early).toBeGreaterThanOrEqual(38);
    expect(early).toBeLessThanOrEqual(45);
    expect(late).toBeLessThan(early / 3);
    // The song (0.5 peak) at the music level (0.8), not faded.
    expect(rms(left, windDown.at + 50, windDown.at + 150)).toBeCloseTo((0.5 * 0.8) / Math.SQRT2, 2);
    expect(peak(left, end - 1, end)).toBeLessThan(0.02);
  });

  it('picks a wind-down up where a cut into it left it', async () => {
    // The whole wind-down is 1500 ms; a cue that starts 500 ms into it has the pitch it had there.
    const cue = (elapsed: number, at: number) => ({
      at,
      duration: 1500 - elapsed,
      from: 0,
      speed: { rate: 1, pitch: 1 },
      windDown: { elapsed, total: 1500 },
      level: level(1),
    });
    const whole = await mix(plan({ durationMs: 1500, music: [cue(0, 0)] }), {
      music: song(10, OUT),
      samples: new Map(),
    });
    const cut = await mix(plan({ durationMs: 1000, music: [cue(500, 0)] }), {
      music: song(10, OUT),
      samples: new Map(),
    });
    // Falling linearly: at 500 ms into the wind-down the rate is 2/3, at the cut's start too.
    const wholeAt = crossings(whole.channels[0]!, 500, 600);
    const cutAt = crossings(cut.channels[0]!, 0, 100);
    expect(Math.abs(wholeAt - cutAt)).toBeLessThanOrEqual(2);
    expect(cutAt).toBeGreaterThanOrEqual(24);
    expect(cutAt).toBeLessThanOrEqual(31);
  });
});

describe('mixBlocks', () => {
  /** The blocks of `mixBlocks`, kept (a test may; the export does not). */
  async function collected(
    mixed: MixPlan,
    assets: MixAssets,
  ): Promise<{ at: number; block: Pcm }[]> {
    const got: { at: number; block: Pcm }[] = [];
    await mixBlocks(mixed, assets, (block, at) => {
      got.push({ at, block });
    });
    return got;
  }

  it('hands over the blocks that mix joins, one second each and a shorter last one', async () => {
    const mixed = { ...busyPlan(), durationMs: 5500 };
    const whole = await mix(mixed, ASSETS);
    const got = await collected(mixed, ASSETS);
    expect(got.map((entry) => entry.at)).toEqual([0, 1, 2, 3, 4, 5].map((s) => s * OUT));
    expect(got.map((entry) => entry.block.channels[0]!.length)).toEqual([
      OUT,
      OUT,
      OUT,
      OUT,
      OUT,
      OUT / 2,
    ]);
    for (const c of [0, 1]) {
      const joined = new Float32Array(whole.channels[c]!.length);
      for (const { at, block } of got) joined.set(block.channels[c]!, at);
      expect(sameBits(joined, whole.channels[c]!)).toBe(true);
    }
  });

  it('keeps nothing of the mix: every block is its own arrays, and the plan is read as it goes', async () => {
    const mixed = busyPlan();
    const seen = new Set<ArrayBufferLike>();
    await mixBlocks(mixed, ASSETS, (block) => {
      for (const channel of block.channels) {
        expect(channel.length).toBeLessThanOrEqual(OUT);
        expect(seen.has(channel.buffer)).toBe(false);
        seen.add(channel.buffer);
      }
    });
    expect(seen.size).toBe(2 * Math.ceil(mixed.durationMs / 1000));
  });

  it('gives the thread back by a message after a few milliseconds of work, not after every block', async () => {
    let clock = 0;
    const now = vi.spyOn(performance, 'now').mockImplementation(() => (clock += 1.5));
    let channels = 0;
    const Real = globalThis.MessageChannel;
    vi.stubGlobal(
      'MessageChannel',
      class extends Real {
        constructor() {
          super();
          channels++;
        }
      },
    );
    let timers = 0;
    const realTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((...args: Parameters<typeof setTimeout>) => {
      timers++;
      return realTimeout(...args);
    }) as typeof setTimeout);
    try {
      let blocks = 0;
      await mixBlocks(plan({ durationMs: 30_000 }), ASSETS, () => {
        blocks++;
      });
      expect(blocks).toBe(30);
      // Each block's two readings of the clock are 1.5 ms apart per call: about one yield in three blocks.
      expect(channels).toBeGreaterThan(3);
      expect(channels).toBeLessThan(30);
      // No timer is used (nested timers are held to 4 ms each).
      expect(timers).toBe(0);
    } finally {
      now.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('stops at an abort even when the thread is only given back now and then', async () => {
    const control = new AbortController();
    let blocks = 0;
    const done = mixBlocks(
      plan({ durationMs: 30_000 }),
      ASSETS,
      () => {
        if (++blocks === 3) control.abort();
      },
      { signal: control.signal },
    );
    await expect(done).rejects.toThrow();
    expect(blocks).toBe(3);
  });

  it('waits for a handler that is asynchronous before it mixes the next block', async () => {
    const order: string[] = [];
    await mixBlocks(plan({ durationMs: 2500 }), ASSETS, async (_block, at) => {
      order.push(`start ${at}`);
      await nextTurn();
      order.push(`end ${at}`);
    });
    expect(order).toEqual([
      'start 0',
      'end 0',
      `start ${OUT}`,
      `end ${OUT}`,
      `start ${2 * OUT}`,
      `end ${2 * OUT}`,
    ]);
  });

  it('asks for the sound of each block before it, by the block’s video times', async () => {
    const asked: [number, number][] = [];
    const assets: MixAssets = {
      ...ASSETS,
      prepare: async (from, to) => {
        asked.push([from, to]);
      },
    };
    await mixBlocks(plan({ durationMs: 2500 }), assets, () => {});
    expect(asked).toEqual([
      [0, 1000],
      [1000, 2000],
      [2000, 3000],
    ]);
  });

  it('reports progress and aborts as mix does, and for a mix of no length', async () => {
    const progress: number[] = [];
    await mixBlocks(busyPlan(), ASSETS, () => {}, { onProgress: (f) => progress.push(f) });
    expect(progress).toHaveLength(6);
    expect(progress.at(-1)).toBe(1);
    const empty: number[] = [];
    await mixBlocks(plan({ durationMs: 0 }), ASSETS, () => {}, {
      onProgress: (f) => empty.push(f),
    });
    expect(empty).toEqual([1]);
    const controller = new AbortController();
    const reason = new Error('stop');
    await expect(
      mixBlocks(busyPlan(), ASSETS, () => controller.abort(reason), { signal: controller.signal }),
    ).rejects.toBe(reason);
  });

  it('can be paused between blocks and go on, to the same bits', async () => {
    const mixed = busyPlan();
    const whole = await mix(mixed, ASSETS);
    const mixer = new BlockMixer(mixed, ASSETS);
    const left = new Float32Array(mixer.length);
    const take = (block: Pcm, at: number): void => left.set(block.channels[0]!, at);
    await mixer.run(take, { until: 2 * OUT });
    expect(mixer.position).toBe(2 * OUT);
    await mixer.run(take, { until: 2 * OUT + 1 });
    // The block that crosses the frame is mixed whole.
    expect(mixer.position).toBe(3 * OUT);
    await mixer.run(take);
    expect(mixer.position).toBe(mixer.length);
    expect(sameBits(left, whole.channels[0]!)).toBe(true);
  });
});

describe('the levels of a mix', () => {
  const tone = {
    music: null,
    samples: new Map([
      ['tone', { sampleRate: OUT, channels: [song(1, OUT, 500, 1).channels[0]!] }],
    ]),
  };

  it('multiplies the constant and every curve of a level', async () => {
    const half: GainCurve = [{ at: 0, gain: 0.5 }];
    const ramp: GainCurve = [
      { at: 0, gain: 0 },
      { at: 100, gain: 1 },
    ];
    const pcm = await mix(
      plan({
        durationMs: 300,
        sounds: [{ at: 0, sample: 'tone', level: level(0.4, half, ramp), loopUntil: 300 }],
      }),
      tone,
    );
    // 0.4 × 0.5 × the ramp, which reaches 1 at 100 ms.
    expect(peak(pcm.channels[0]!, 150, 290)).toBeCloseTo(0.2, 2);
    expect(peak(pcm.channels[0]!, 0, 10)).toBeLessThan(0.02);
  });

  it('is exactly the constant at 0 dB: no curve, a constant of 1', async () => {
    const pcm = await mix(
      plan({
        durationMs: 200,
        sounds: [{ at: 0, sample: 'tone', level: level(1), loopUntil: 200 }],
      }),
      tone,
    );
    const source = tone.samples.get('tone')!.channels[0]!;
    // The loop repeats at the sample's rate 1 and fades only in its last 8 ms.
    for (let i = 100; i < 1000; i += 97) expect(pcm.channels[0]![i]).toBe(source[i]);
  });

  it('ends a sound that rings past a curve that ends at 0', async () => {
    const pcm = await mix(
      plan({
        durationMs: 600,
        sounds: [
          { at: 0, sample: 'tone', level: level(1, FADE_OUT_AT_2000_SHORT), loopUntil: 500 },
        ],
      }),
      tone,
    );
    expect(peak(pcm.channels[0]!, 0, 40)).toBeGreaterThan(0.5);
    expect(peak(pcm.channels[0]!, 100, 600)).toBe(0);
  });
});

const FADE_OUT_AT_2000_SHORT: GainCurve = [
  { at: 40, gain: 1 },
  { at: 80, gain: 0 },
];

describe('the music of a mix', () => {
  const cases = [
    { name: 'at rate 1', speed: { rate: 1, pitch: 1 }, hz: 440 },
    { name: 'with DT (pitch kept)', speed: { rate: 1.5, pitch: 1 }, hz: 440 },
    { name: 'with NC (pitch raised)', speed: { rate: 1.5, pitch: 1.5 }, hz: 660 },
    { name: 'with HT (pitch kept)', speed: { rate: 0.75, pitch: 1 }, hz: 440 },
  ];
  for (const { name, speed, hz } of cases) {
    it(`plays a 44.1 kHz song at the right pitch ${name}`, async () => {
      const mixed = plan({
        durationMs: 2000,
        music: [{ at: 0, duration: 2000, from: 1000, speed, level: level(1) }],
      });
      const pcm = await mix(mixed, { music: song(10), samples: new Map() });
      const counted = crossings(pcm.channels[0]!, 500, 1500);
      expect(Math.abs(counted - hz)).toBeLessThanOrEqual(2);
    });
  }
});

describe('the samples of a mix', () => {
  it('plays a mono sample on both channels, resampled to 48 kHz, at its gain', async () => {
    const sample = click(44_100);
    const mixed = plan({
      durationMs: 200,
      sounds: [{ at: 100, sample: 'hit', level: level(0.25) }],
    });
    const pcm = await mix(mixed, { music: null, samples: new Map([['hit', sample]]) });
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
    const mixed = plan({
      durationMs: 1000,
      sounds: [{ at: 100, sample: 'loop', level: level(1), loopUntil: 900 }],
    });
    const pcm = await mix(mixed, {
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

  it('plays a sample once at its rate: faster and higher, for its length over the rate', async () => {
    // A 0.3 s tone of 300 Hz at 1.5: 0.2 s of 450 Hz.
    const assets: MixAssets = { music: null, samples: ASSETS.samples };
    const pcm = await mix(
      plan({ durationMs: 600, sounds: [{ at: 100, sample: 'spin', level: level(1), rate: 1.5 }] }),
      assets,
    );
    const left = pcm.channels[0]!;
    expect(peak(left, 0, 100)).toBe(0);
    expect(crossings(left, 100, 300)).toBeGreaterThanOrEqual(89);
    expect(crossings(left, 100, 300)).toBeLessThanOrEqual(91);
    expect(rms(left, 110, 290)).toBeCloseTo(0.2 / Math.SQRT2, 2);
    expect(peak(left, 301, 600)).toBe(0);
  });

  it('starts a sample at a rate that a range cut into that many of its own ms in', async () => {
    const assets: MixAssets = { music: null, samples: ASSETS.samples };
    const render = (cue: object) =>
      new MixRenderer(plan({ durationMs: 400, sounds: [cue as never] }), assets).render(
        Math.round(0.4 * OUT),
      )[0];
    const whole = render({ at: 0, sample: 'spin', level: level(1), rate: 1.5 });
    // 60 ms of video at 1.5 is 90 ms of the sample.
    const cut = render({ at: 0, sample: 'spin', level: level(1), rate: 1.5, offset: 90 });
    const frames = Math.round((60 * OUT) / 1000);
    for (let i = 0; i < 4000; i += 97) expect(cut[i]).toBeCloseTo(whole[i + frames]!, 5);
    expect(peak(cut, 141, 400)).toBe(0);
  });

  it('plays a sample once below 1 for its length over the rate, read between its frames (cubic)', () => {
    // The 0.3 s tone at 0.75 lasts 0.4 s. A range cut 10.01 ms into it starts between two frames.
    const assets: MixAssets = { music: null, samples: ASSETS.samples };
    // The frames of 'spin', as in ASSETS.
    const tone = song(0.3, OUT, 300, 0.2).channels[0]!;
    const render = (cue: object) =>
      new MixRenderer(plan({ durationMs: 500, sounds: [cue as never] }), assets).render(
        Math.round(0.5 * OUT),
      )[0];
    const whole = render({ at: 0, sample: 'spin', level: level(1), rate: 0.75 });
    expect(peak(whole, 380, 400)).toBeGreaterThan(0.1);
    expect(peak(whole, 400, 500)).toBe(0);
    const cut = render({ at: 0, sample: 'spin', level: level(1), rate: 0.75, offset: 10.01 });
    const at = (k: number): number => (k >= 0 && k < tone.length ? tone[k]! : 0);
    const skip = (10.01 * OUT) / 1000;
    for (const frame of [1, 2, 3, 501, 1234]) {
      const x = skip + frame * 0.75;
      const i = Math.floor(x);
      const [p0, p1, p2, p3, t] = [at(i - 1), at(i), at(i + 1), at(i + 2), x - i];
      const cubic =
        p1 +
        0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
      expect(Math.abs(cut[frame]! - cubic)).toBeLessThan(1e-6);
    }
  });

  it('gives the same bits in blocks as in one go for a sample played at a rate', () => {
    const rated = plan({
      durationMs: 800,
      sounds: [
        { at: 33, sample: 'hit', level: level(1), rate: 1.5 },
        { at: 210, sample: 'spin', level: level(0.5), rate: 0.75, offset: 17 },
      ],
    });
    const [one] = blocks(rated, ASSETS, [Math.round(0.8 * OUT)]);
    const [many] = blocks(rated, ASSETS, [127, 1000, 33, 4096]);
    expect(sameBits(one, many)).toBe(true);
    expect(peak(one, 210, 400)).toBeGreaterThan(0.05);
  });

  it('plays nothing for a missing sample or a missing song', async () => {
    const mixed = busyPlan();
    const pcm = await mix(mixed, { music: null, samples: new Map() });
    expect(peak(pcm.channels[0]!, 0, mixed.durationMs)).toBe(0);
  });
});

describe('the sound of media in a mix', () => {
  /** A ramp: sample `i` is `i / 100000`, so that a sample tells where in the sound it is. */
  const ramp: Pcm = {
    sampleRate: OUT,
    channels: [Float32Array.from({ length: 48_000 }, (_, i) => i / 100_000)],
  };
  const media = (cue: Partial<MixPlan['media'][number]>): MixPlan =>
    plan({
      durationMs: 3000,
      media: [
        {
          at: 500,
          duration: 2000,
          sample: 'video',
          from: 250,
          speed: 1,
          keepPitch: true,
          level: level(0.5),
          ...cue,
        },
      ],
    });
  const frame = (ms: number): number => Math.round((ms * OUT) / 1000);

  it('plays from the file time, wrapping where the file loops, silent past its sound', async () => {
    const assets = { music: null, samples: new Map([['video', ramp]]) };
    const looping = (await mix(media({ period: 800 }), assets)).channels[0]!;
    expect(looping[frame(400)]).toBe(0);
    // At video 500 the file time is 250 ms: sample 12000, at half gain.
    expect(looping[frame(500)]).toBeCloseTo((frame(250) / 100_000) * 0.5, 6);
    // Video 1100 is file time 850, which wraps to 50.
    expect(looping[frame(1100)]).toBeCloseTo((frame(50) / 100_000) * 0.5, 6);
    expect(looping[frame(2600)]).toBe(0);
    const once = (await mix(media({}), assets)).channels[0]!;
    // File time 1250 at video 1500: past the 1 s sound, silent.
    expect(once[frame(1200)]).toBeCloseTo((frame(950) / 100_000) * 0.5, 6);
    expect(once[frame(1500)]).toBe(0);
  });

  it('follows the curves of its level', async () => {
    const assets = { music: null, samples: new Map([['video', ramp]]) };
    const fade: GainCurve = [
      { at: 500, gain: 0 },
      { at: 1500, gain: 1 },
    ];
    const pcm = (await mix(media({ level: level(0.5, fade) }), assets)).channels[0]!;
    // Half way up the fade, at half the constant.
    expect(pcm[frame(1000)]).toBeCloseTo((frame(750) / 100_000) * 0.5 * 0.5, 4);
  });

  it('gives the same bits in blocks of any size, and nothing for a sound not decoded', async () => {
    const assets = { music: null, samples: new Map([['video', ramp]]) };
    const whole = new MixRenderer(media({ period: 700 }), assets).render(
      Number.MAX_SAFE_INTEGER,
    )[0];
    const [left] = blocks(media({ period: 700 }), assets, [1013]);
    expect(sameBits(left, whole)).toBe(true);
    const silent = await mix(media({}), { music: null, samples: new Map() });
    expect(peak(silent.channels[0]!, 0, 3000)).toBe(0);
  });
});
