/**
 * A media sound played at a speed other than 1 goes through the player's music renderer: the
 * tone's pitch stays when asked to (and follows the speed when not), the cue lasts the length of
 * its clip, and the sound is the same whether the file is whole or read by windows, and whether
 * the mix is rendered in one go or in blocks.
 */
import { describe, expect, it } from 'vitest';
import type { MediaCue, MixPlan, Pcm } from '../src/export/audio/mix-types.ts';
import { neededWindows } from '../src/export/audio/media-sources.ts';
import { MusicRenderer } from '../src/audio/music-render.ts';
import { MixRenderer } from '../src/export/audio/mix-render.ts';
import { mix } from '../src/export/audio/mixer.ts';
import { SparsePcm, WINDOW_FRAMES } from '../src/render/media/sparse-pcm.ts';

const OUT = 48_000;

function tone(seconds: number, frequency: number): Pcm {
  const data = Float32Array.from(
    { length: Math.round(seconds * OUT) },
    (_, i) => 0.5 * Math.sin((2 * Math.PI * frequency * i) / OUT),
  );
  return { sampleRate: OUT, channels: [data, data.slice()] };
}

/** A varied signal that tells where in it a sound is (a deterministic pseudo-random walk). */
function noise(seconds: number): Pcm {
  const data = new Float32Array(Math.round(seconds * OUT));
  let state = 7;
  let level = 0;
  for (let i = 0; i < data.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    level = level * 0.95 + ((state / 4294967296) * 2 - 1) * 0.1;
    data[i] = level;
  }
  return { sampleRate: OUT, channels: [data, data.slice()] };
}

function cue(extra: Partial<MediaCue>): MediaCue {
  return {
    at: 0,
    duration: 1000,
    sample: 'file',
    from: 0,
    speed: 1,
    keepPitch: true,
    level: { constant: 1, curves: [] },
    ...extra,
  };
}

const plan = (durationMs: number, media: MediaCue[]): MixPlan => ({
  durationMs,
  music: [],
  sounds: [],
  master: [],
  media,
});

/** The frequency in `low`–`high` Hz with the most energy in video ms `from`–`to`, by a Goertzel scan. */
function dominant(
  channel: Float32Array,
  from: number,
  to: number,
  low: number,
  high: number,
): number {
  const a = Math.round((from * OUT) / 1000);
  const b = Math.round((to * OUT) / 1000);
  let best = 0;
  let bestPower = -1;
  for (let f = low; f <= high; f += 1) {
    const w = (2 * Math.PI * f) / OUT;
    const coeff = 2 * Math.cos(w);
    let s1 = 0;
    let s2 = 0;
    for (let i = a; i < b; i++) {
      const s0 = channel[i]! + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    const power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
    if (power > bestPower) {
      bestPower = power;
      best = f;
    }
  }
  return best;
}

function rms(channel: Float32Array, from: number, to: number): number {
  const a = Math.round((from * OUT) / 1000);
  const b = Math.round((to * OUT) / 1000);
  let sum = 0;
  for (let i = a; i < b; i++) sum += channel[i]! ** 2;
  return Math.sqrt(sum / (b - a));
}

describe('a media sound at a speed', () => {
  const file = tone(10, 440);
  const assets = { music: null, samples: new Map([['file', file]]) };

  it.each([
    [1.5, 440, 660],
    [2, 440, 880],
    [0.75, 440, 330],
    [0.5, 440, 220],
  ])(
    'speed %s: the pitch is %s Hz with keepPitch and %s Hz without',
    async (speed, kept, shifted) => {
      // The clip lasts 3 s of video: it plays 3 × speed s of the file.
      const durationMs = 3000;
      for (const [keepPitch, expected] of [
        [true, kept],
        [false, shifted],
      ] as const) {
        const out = (
          await mix(plan(4000, [cue({ duration: durationMs, speed, keepPitch })]), assets)
        ).channels[0]!;
        expect(
          Math.abs(dominant(out, 500, 2500, 150, 1200) - expected),
          `${speed} ${keepPitch}`,
        ).toBeLessThanOrEqual(2);
        // It sounds to the end of the clip (past its 40 ms fade) and not after it.
        expect(rms(out, 2800, 2950)).toBeGreaterThan(0.2);
        expect(rms(out, 3100, 3900)).toBe(0);
      }
    },
  );

  it('plays the file from `from` at the speed: the length of the file it uses follows the speed', async () => {
    // 0.5 s of video at speed 4 plays 2 s of a ramp-like noise: the output is the file sped up
    // without keepPitch, so frame i of the output is the file at 4 i (cubic resampling).
    const walk = noise(6);
    const out = (
      await mix(plan(1000, [cue({ duration: 500, from: 1000, speed: 4, keepPitch: false })]), {
        music: null,
        samples: new Map([['file', walk]]),
      })
    ).channels[0]!;
    const i = Math.round(0.25 * OUT);
    expect(out[i]!).toBeCloseTo(walk.channels[0]![OUT + 4 * i]!, 1);
  });

  it('is the same from windows as from the whole file, holding only the windows it needs', async () => {
    const long = noise(40);
    const frames = long.channels[0]!.length;
    const media = [cue({ at: 500, duration: 3000, from: 12_000, speed: 1.5, keepPitch: true })];
    const plain = plan(4000, media);
    const whole = await mix(plain, { music: null, samples: new Map([['file', long]]) });
    const sound = new SparsePcm(OUT, frames, 2);
    for (const w of neededWindows(plain, 'file', sound, 0, 4000)) {
      sound.set(
        w,
        long.channels.map((c) => c.slice(w * WINDOW_FRAMES, (w + 1) * WINDOW_FRAMES)),
      );
    }
    expect(sound.held().length).toBeLessThan(Math.ceil(frames / WINDOW_FRAMES));
    const windows = await mix(plain, { music: null, samples: new Map([['file', sound]]) });
    expect(windows.channels[0]).toEqual(whole.channels[0]);
    expect(rms(whole.channels[0]!, 600, 3400)).toBeGreaterThan(0.01);
  });

  it('renders the same bits in one go and in blocks of any size, with a loop', async () => {
    const walk = noise(3);
    const media = [
      cue({ at: 200, duration: 5000, from: 500, speed: 1.3, keepPitch: true, period: 3000 }),
      cue({ at: 100, duration: 4000, from: 0, speed: 0.6, keepPitch: false }),
    ];
    const samples = new Map([['file', walk]]);
    const total = new MixRenderer(plan(5500, media), { music: null, samples }).render(
      Math.round(5.5 * OUT),
    );
    const blocks = new MixRenderer(plan(5500, media), { music: null, samples });
    const left = new Float32Array(total[0].length);
    let at = 0;
    for (const size of [1, 777, 5000, 123_457, 48_000]) {
      for (let k = 0; k < 40 && at < left.length; k++) {
        const block = blocks.render(size);
        left.set(block[0], at);
        at += block[0].length;
      }
    }
    expect(at).toBe(left.length);
    expect(left).toEqual(total[0]);
    // The loop keeps sounding past the file's 3 s.
    expect(rms(total[0], 4000, 5000)).toBeGreaterThan(0.01);
  });

  it.each([
    [1.5, true],
    [0.75, true],
    [1.5, false],
    [0.6, false],
  ])(
    'speed %s, keepPitch %s: crosses the 8 s slab seams as one renderer over the whole file would',
    async (speed, keepPitch) => {
      // A tone with a slow wobble, so that an alignment jump at a seam would show.
      const wobble = Float32Array.from(
        { length: 24 * OUT },
        (_, i) =>
          0.5 *
          Math.sin((2 * Math.PI * 440 * i) / OUT + 3 * Math.sin((2 * Math.PI * 0.7 * i) / OUT)),
      );
      const source = { channels: [wobble, wobble.slice()], sampleRate: OUT };
      const durationMs = 14_000;
      const frames = Math.round((durationMs / 1000) * OUT);
      const mixer = new MixRenderer(
        plan(durationMs, [cue({ duration: durationMs, speed, keepPitch })]),
        {
          music: null,
          samples: new Map([['file', source]]),
        },
      );
      const mixed = mixer.render(frames)[0];
      const reference = new MusicRenderer(source, {
        rate: speed,
        pitch: keepPitch ? 1 : speed,
      }).render(frames)[0]!;
      expect(mixed.length).toBe(frames);
      // The file's time passes two seams (8 s and 16 s) at these speeds, or one (0.75).
      let worst = 0;
      for (let i = 0; i < frames; i++) worst = Math.max(worst, Math.abs(mixed[i]! - reference[i]!));
      expect(worst).toBeLessThan(1e-6);
    },
  );
});
