/**
 * A mix measured again after an edit, from the first block the edit changed, measures exactly what
 * a measure of the whole mix does: the loudness and the peak are the same numbers, whatever the
 * edits were (randomised sequences over every kind of cue, the stretched and wound-down ones that
 * cannot be started in the middle among them), and a mix that only changes late is measured from
 * late.
 */
import { describe, expect, it } from 'vitest';
import type { GainCurve } from '@ord/core';
import type { Level } from '@ord/core/edit';
import { IncrementalMeasure, MeasureMemory } from '../src/export/audio/incremental-measure.ts';
import { measureLoudness } from '../src/export/audio/loudness.ts';
import type { MixPlan, Pcm } from '../src/export/audio/mix-types.ts';
import { BLOCK_FRAMES, mix } from '../src/export/audio/mixer.ts';
import type { MixAssets } from '../src/export/audio/mixer.ts';

const OUT = 48_000;

/** A small deterministic generator of numbers in [0, 1). */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Noise with a slow swell, so that the blocks of the song are not alike. */
function song(seconds: number, seed: number): Pcm {
  const next = random(seed);
  const frames = Math.round(seconds * OUT);
  const channels = [new Float32Array(frames), new Float32Array(frames)];
  for (let i = 0; i < frames; i++) {
    const swell = 0.15 + 0.1 * Math.sin((2 * Math.PI * i) / (OUT * 5.3));
    channels[0]![i] = swell * (next() * 2 - 1);
    channels[1]![i] = swell * (next() * 2 - 1);
  }
  return { sampleRate: OUT, channels };
}

function tone(seconds: number, hz: number, amplitude: number): Pcm {
  const frames = Math.round(seconds * OUT);
  const data = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    data[i] = amplitude * Math.exp(-i / (0.2 * OUT)) * Math.sin((2 * Math.PI * hz * i) / OUT);
  }
  return { sampleRate: OUT, channels: [data] };
}

const ASSETS: MixAssets = {
  music: song(40, 1),
  samples: new Map([
    ['hit', tone(0.3, 1500, 0.8)],
    ['slide', tone(0.4, 300, 0.5)],
    ['video', song(30, 2)],
  ]),
};

const level = (constant: number, ...curves: GainCurve[]): Level => ({ constant, curves });

/** The plan the edits start from: a song, hits, a loop of each kind, files at two speeds. */
function basePlan(next: () => number, steady: boolean): MixPlan {
  const hits = Array.from({ length: 30 }, (_, i) => ({
    at: 200 + i * 700 + Math.round(next() * 300),
    sample: 'hit',
    level: level(0.3 + next() * 0.5),
  }));
  return {
    durationMs: 24_000,
    music: [
      {
        at: 0,
        duration: 24_000,
        from: 0,
        // A stretched song cannot be started in the middle: it is rendered from its start.
        speed: steady ? { rate: 1, pitch: 1 } : { rate: 1.5, pitch: 1.5 },
        level: level(0.6),
      },
    ],
    sounds: [
      ...hits,
      { at: 3000, sample: 'slide', level: level(0.6), loopUntil: 5000 },
      {
        at: 9000,
        sample: 'slide',
        level: level(0.6),
        loopUntil: 12_000,
        rate: [
          { at: 9000, gain: 0.6 },
          { at: 12_000, gain: 1.6 },
        ],
      },
    ],
    master: [
      { at: 0, gain: 0 },
      { at: 800, gain: 1 },
      { at: 23_000, gain: 1 },
      { at: 24_000, gain: 0 },
    ],
    media: [
      {
        at: 6000,
        duration: 5000,
        sample: 'video',
        from: 1000,
        speed: 1,
        keepPitch: true,
        level: level(0.7),
      },
      {
        at: 14_000,
        duration: 4000,
        sample: 'video',
        from: 2000,
        speed: 1.25,
        keepPitch: false,
        level: level(0.7),
      },
    ],
  };
}

/** The plan after a random edit of one kind of thing. */
function edited(plan: MixPlan, next: () => number): { plan: MixPlan; what: string } {
  const pick = <T>(items: readonly T[]): number => Math.floor(next() * items.length);
  const sounds = [...plan.sounds];
  const media = [...plan.media];
  const kind = pick([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  switch (kind) {
    case 0: {
      const i = pick(sounds);
      sounds[i] = {
        ...sounds[i]!,
        at: Math.max(0, sounds[i]!.at + Math.round((next() - 0.5) * 3000)),
      };
      return { plan: { ...plan, sounds }, what: 'moved a sound' };
    }
    case 1:
      sounds.splice(pick(sounds), 1);
      return { plan: { ...plan, sounds }, what: 'removed a sound' };
    case 2:
      sounds.push({
        at: Math.round(next() * plan.durationMs),
        sample: 'hit',
        level: level(0.2 + next() * 0.6),
      });
      return { plan: { ...plan, sounds }, what: 'added a sound' };
    case 3: {
      const i = pick(sounds);
      sounds[i] = { ...sounds[i]!, level: level(0.1 + next() * 0.9) };
      return { plan: { ...plan, sounds }, what: 'changed a sound level' };
    }
    case 4: {
      const i = pick(media);
      media[i] = {
        ...media[i]!,
        at: Math.max(0, media[i]!.at + Math.round((next() - 0.5) * 6000)),
      };
      return { plan: { ...plan, media }, what: 'moved a file' };
    }
    case 5: {
      const i = pick(media);
      media[i] = {
        ...media[i]!,
        duration: Math.max(500, media[i]!.duration + Math.round((next() - 0.5) * 4000)),
      };
      return { plan: { ...plan, media }, what: 'trimmed a file' };
    }
    case 6: {
      const end = Math.round(15_000 + next() * 9000);
      const master = [
        { at: 0, gain: 0 },
        { at: 800, gain: 1 },
        { at: end - 1000, gain: 1 },
        { at: end, gain: 0 },
      ];
      return { plan: { ...plan, durationMs: end, master }, what: 'trimmed the end' };
    }
    case 7: {
      const music = plan.music.map((cue) => ({ ...cue, level: level(0.3 + next() * 0.5) }));
      return { plan: { ...plan, music }, what: 'changed the song level' };
    }
    default: {
      const i = pick(media);
      media[i] = { ...media[i]!, speed: media[i]!.speed === 1 ? 0.9 : 1 };
      return { plan: { ...plan, media }, what: 'changed a file speed' };
    }
  }
}

/** What the whole mix measures (the reference). */
async function whole(plan: MixPlan): Promise<ReturnType<typeof measureLoudness>> {
  return measureLoudness(await mix(plan, ASSETS));
}

/** `plan` measured from what the memory has; the measure that was run. */
async function measured(plan: MixPlan, memory: MeasureMemory): Promise<IncrementalMeasure> {
  const run = new IncrementalMeasure(plan, ASSETS, new Map(), memory);
  await run.run();
  return run;
}

describe('IncrementalMeasure', () => {
  for (const [steady, seed] of [
    [true, 11],
    [true, 21],
    [true, 31],
    [false, 12],
    [false, 22],
  ] as const) {
    it(`measures what the whole mix measures after random edits (${steady ? 'song played as it is' : 'song stretched'}, seed ${seed})`, async () => {
      const next = random(seed);
      const memory = new MeasureMemory(3);
      let plan = basePlan(next, steady);
      let skipped = 0;
      let what = 'nothing';
      for (let step = 0; step < 12; step++) {
        const run = await measured(plan, memory);
        const expected = await whole(plan);
        expect(run.result, `step ${step} after ${what}`).toEqual(expected);
        if (run.measuredFrom > 0) skipped++;
        const change = edited(plan, next);
        plan = change.plan;
        what = change.what;
      }
      // At least some of the measures began from after the start of the mix.
      expect(skipped).toBeGreaterThan(3);
    }, 120_000);
  }

  it('measures from the first block an edit changes, and not past where the mix is the same again', async () => {
    const memory = new MeasureMemory(3);
    const plan = basePlan(random(5), true);
    const first = await measured(plan, memory);
    expect(first.startFrame).toBe(0);
    // A sound at 15.2 s made louder: blocks from 15 on are not the same.
    const sounds = plan.sounds.map((sound, i) =>
      i === 20 ? { ...sound, at: 15_200, level: level(0.9) } : sound,
    );
    const changed = { ...plan, sounds };
    const second = await measured(changed, memory);
    expect(second.result).toEqual(await whole(changed));
    expect(second.startFrame).toBeGreaterThanOrEqual(10 * BLOCK_FRAMES);
    // Changing it back finds the first mix again, and measures from the same block.
    const third = await measured(plan, memory);
    expect(third.result).toEqual(first.result);
    expect(third.startFrame).toBeGreaterThanOrEqual(10 * BLOCK_FRAMES);
  }, 60_000);

  it('does not start a stretched song in the middle', async () => {
    const memory = new MeasureMemory(3);
    const plan = basePlan(random(6), false);
    await measured(plan, memory);
    const sounds = plan.sounds.map((sound, i) => (i === 25 ? { ...sound, at: 19_000 } : sound));
    const second = await measured({ ...plan, sounds }, memory);
    // The song, stretched, sounds over the whole mix: the render starts at its beginning.
    expect(second.startFrame).toBe(0);
    // Only what changed is measured, though.
    expect(second.measuredFrom).toBeGreaterThanOrEqual(15 * BLOCK_FRAMES);
    expect(second.result).toEqual(await whole({ ...plan, sounds }));
  }, 60_000);

  it('does not take the measure of a mix made of other files', async () => {
    const memory = new MeasureMemory(3);
    const plan = basePlan(random(9), true);
    const sources = (hit: string) =>
      new Map([
        ['hit', hit],
        ['song', 'a'],
      ]);
    const first = new IncrementalMeasure(plan, ASSETS, sources('one'), memory);
    await first.run();
    // The same plan over the same files is measured from its end…
    const same = new IncrementalMeasure(plan, ASSETS, sources('one'), memory);
    await same.run();
    expect(same.measuredFrom).toBeGreaterThan(0);
    expect(same.result).toEqual(first.result);
    // …but a file with other bytes under the same name makes every block that plays it new.
    const other = new IncrementalMeasure(plan, ASSETS, sources('two'), memory);
    await other.run();
    expect(other.measuredFrom).toBeLessThan(2 * BLOCK_FRAMES);
  }, 60_000);

  it('measures a mix that is a part of one measured before, and one that is longer', async () => {
    const memory = new MeasureMemory(3);
    const plan = basePlan(random(7), true);
    await measured(plan, memory);
    const shorter = { ...plan, durationMs: 18_000 };
    expect((await measured(shorter, memory)).result).toEqual(await whole(shorter));
    const longer = { ...plan, durationMs: 30_000 };
    expect((await measured(longer, memory)).result).toEqual(await whole(longer));
  }, 60_000);

  it('can be run a stretch at a time', async () => {
    const memory = new MeasureMemory(3);
    const plan = basePlan(random(8), true);
    await measured(plan, memory);
    const sounds = plan.sounds.map((sound, i) => (i === 3 ? { ...sound, at: 6200 } : sound));
    const changed = { ...plan, sounds };
    const run = new IncrementalMeasure(changed, ASSETS, new Map(), memory);
    for (let until = 4 * BLOCK_FRAMES; run.result === null; until += 4 * BLOCK_FRAMES) {
      await run.run({ until });
    }
    expect(run.result).toEqual(await whole(changed));
  }, 60_000);

  it('keeps no more mixes than it is told to', () => {
    const memory = new MeasureMemory(2);
    const record = {
      signature: { cues: [], members: [], rest: [] },
      checkpoints: [],
      blockPeaks: new Float64Array(0),
      powers: new Float64Array(0),
    };
    const a = { ...record };
    const b = { ...record };
    const c = { ...record };
    memory.keep(a);
    memory.keep(b);
    memory.touch(a);
    memory.keep(c);
    expect(memory.records).toEqual([a, c]);
    expect(memory.records[0]).toBe(a);
  });
});
