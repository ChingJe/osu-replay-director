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
async function whole(
  plan: MixPlan,
  assets: MixAssets = ASSETS,
): Promise<ReturnType<typeof measureLoudness>> {
  return measureLoudness(await mix(plan, assets));
}

/** `plan` measured from what the memory has; the measure that was run. */
async function measured(
  plan: MixPlan,
  memory: MeasureMemory,
  assets: MixAssets = ASSETS,
  sources: ReadonlyMap<string, string> = new Map(),
): Promise<IncrementalMeasure> {
  const run = new IncrementalMeasure(plan, assets, sources, memory);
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

  it('keeps no more mixes than it is told to, and a mix once however often it is measured', () => {
    const memory = new MeasureMemory(2);
    const record = (cue: string) => ({
      signature: { cues: [cue], members: [[0]], rest: ['1|x'] },
      checkpoints: [{ state: new Float64Array(1), blocks: 0, peak: 0 }],
      blockPeaks: new Float64Array(1),
      powers: new Float64Array(0),
    });
    const a = record('a');
    const b = record('b');
    const c = record('c');
    memory.keep(a);
    memory.keep(b);
    memory.touch(a);
    memory.keep(c);
    expect(memory.records).toEqual([a, c]);
    expect(memory.records[0]).toBe(a);
    // The same mix measured again replaces its record: it does not push another mix out.
    const again = record('c');
    memory.keep(again);
    expect(memory.records).toHaveLength(2);
    expect(memory.records[0]).toBe(a);
    expect(memory.records[1]).toBe(again);
  });

  it('keeps three distinct mixes across an undo and a redo', async () => {
    const memory = new MeasureMemory(3);
    const one = basePlan(random(41), true);
    const two = {
      ...one,
      sounds: one.sounds.map((x, i) => (i === 5 ? { ...x, at: x.at + 400 } : x)),
    };
    const three = {
      ...one,
      sounds: one.sounds.map((x, i) => (i === 9 ? { ...x, at: x.at + 400 } : x)),
    };
    for (const plan of [one, two, three, two, one, three, one, two]) await measured(plan, memory);
    expect(memory.records).toHaveLength(3);
    // Going back to a mix that was measured is found among the three, not measured from nothing.
    const back = await measured(one, memory);
    expect(back.measuredFrom).toBe(
      (back.length / BLOCK_FRAMES > 0 ? Math.ceil(back.length / BLOCK_FRAMES) - 1 : 0) *
        BLOCK_FRAMES,
    );
    expect(back.result).toEqual(await whole(one));
  }, 120_000);
});

/** The plan the deterministic cases start from: a quiet mix that is not a song's whole length. */
function plain(): MixPlan {
  return {
    durationMs: 20_000,
    music: [
      { at: 0, duration: 9000, from: 0, speed: { rate: 1, pitch: 1 }, level: level(0.5) },
      { at: 9000, duration: 9000, from: 12_000, speed: { rate: 1, pitch: 1 }, level: level(0.4) },
    ],
    sounds: [3000, 7000, 12_000, 16_000].map((at) => ({ at, sample: 'hit', level: level(0.7) })),
    master: [
      { at: 0, gain: 0 },
      { at: 500, gain: 1 },
      { at: 10_000, gain: 1 },
      { at: 10_500, gain: 0.5 },
      { at: 19_000, gain: 0.5 },
      { at: 20_000, gain: 0 },
    ],
    media: [],
  };
}

/**
 * `before` measured, then `after` from what is kept of it: both equal the whole mix exactly.
 * Returns the second measure.
 */
async function edit(
  before: MixPlan,
  after: MixPlan,
  options: {
    assets?: MixAssets;
    beforeSources?: ReadonlyMap<string, string>;
    afterSources?: ReadonlyMap<string, string>;
  } = {},
): Promise<IncrementalMeasure> {
  const assets = options.assets ?? ASSETS;
  const memory = new MeasureMemory(3);
  const first = await measured(before, memory, assets, options.beforeSources);
  expect(first.result).toEqual(await whole(before, assets));
  const second = await measured(
    after,
    memory,
    assets,
    options.afterSources ?? options.beforeSources,
  );
  expect(second.result).toEqual(await whole(after, assets));
  return second;
}

const block = (n: number): number => n * BLOCK_FRAMES;

describe('IncrementalMeasure, case by case', () => {
  it('measures a master curve point edited in the middle of the mix from the blocks it changes', async () => {
    const before = plain();
    const moved = before.master.map((point) =>
      point.at === 10_500 ? { ...point, gain: 0.8 } : point,
    );
    // The segment before the point is moved too: the block that ends where the segment before begins is not.
    const first = await edit(before, { ...before, master: moved });
    expect(first.measuredFrom).toBeGreaterThanOrEqual(block(9));
    expect(first.measuredFrom).toBeLessThanOrEqual(block(10));
    // A point that only a later segment ends at changes the blocks inside the segment as well.
    const ends = before.master.map((point) =>
      point.at === 19_000 ? { ...point, gain: 0.9 } : point,
    );
    const second = await edit(before, { ...before, master: ends });
    expect(second.measuredFrom).toBe(block(10));
  });

  it('measures after a music cue that winds down, whether the edit is late or inside it', async () => {
    const wound: MixPlan = {
      ...plain(),
      music: [
        { at: 0, duration: 12_000, from: 0, speed: { rate: 1, pitch: 1 }, level: level(0.5) },
        {
          at: 12_000,
          duration: 3000,
          from: 6000,
          speed: { rate: 1.5, pitch: 1 },
          windDown: { elapsed: 0, total: 3000 },
          level: level(0.5),
        },
      ],
    };
    const late = {
      ...wound,
      sounds: wound.sounds.map((x) => (x.at === 16_000 ? { ...x, at: 17_000 } : x)),
    };
    const lateRun = await edit(wound, late);
    expect(lateRun.measuredFrom).toBe(block(16));
    const inside = {
      ...wound,
      music: wound.music.map((cue, i) => (i === 1 ? { ...cue, level: level(0.3) } : cue)),
    };
    const insideRun = await edit(wound, inside);
    expect(insideRun.measuredFrom).toBe(block(12));
    const during = {
      ...wound,
      sounds: wound.sounds.map((x) => (x.at === 12_000 ? { ...x, at: 13_500 } : x)),
    };
    // An edit inside the wind-down renders it from its start.
    const duringRun = await edit(wound, during);
    expect(duringRun.startFrame).toBeLessThanOrEqual(block(12));
  });

  it('measures edits of a music cue beyond its level: where it starts, how long, where in the song', async () => {
    const before = plain();
    const cases: MixPlan[] = [
      { ...before, music: before.music.map((c, i) => (i === 1 ? { ...c, from: 20_000 } : c)) },
      { ...before, music: before.music.map((c, i) => (i === 0 ? { ...c, duration: 7000 } : c)) },
      {
        ...before,
        music: before.music.map((c, i) => (i === 1 ? { ...c, at: 10_000, duration: 8000 } : c)),
      },
      {
        ...before,
        music: [
          ...before.music,
          {
            at: 14_000,
            duration: 2000,
            from: 1000,
            speed: { rate: 1, pitch: 1 },
            level: level(0.3),
          },
        ],
      },
      {
        ...before,
        music: before.music.map((c, i) =>
          i === 1 ? { ...c, speed: { rate: 1.25, pitch: 1.25 } } : c,
        ),
      },
    ];
    for (const after of cases) await edit(before, after);
  }, 60_000);

  it('measures edits of a loop and of how far into a sample a sound starts', async () => {
    const looped: MixPlan = {
      ...plain(),
      sounds: [
        { at: 2000, sample: 'slide', level: level(0.6), loopUntil: 5000, rate: 1 },
        {
          at: 8000,
          sample: 'slide',
          level: level(0.6),
          loopUntil: 11_000,
          rate: [
            { at: 8000, gain: 0.5 },
            { at: 11_000, gain: 1.5 },
          ],
        },
        { at: 14_000, sample: 'hit', level: level(0.7), offset: 100 },
      ],
    };
    const cases: MixPlan[] = [
      { ...looped, sounds: looped.sounds.map((x, i) => (i === 0 ? { ...x, loopUntil: 6000 } : x)) },
      { ...looped, sounds: looped.sounds.map((x, i) => (i === 0 ? { ...x, rate: 1.5 } : x)) },
      {
        ...looped,
        sounds: looped.sounds.map((x, i) =>
          i === 1
            ? {
                ...x,
                rate: [
                  { at: 8000, gain: 0.5 },
                  { at: 11_000, gain: 1.2 },
                ],
              }
            : x,
        ),
      },
      {
        ...looped,
        sounds: looped.sounds.map((x, i) => (i === 1 ? { ...x, loopUntil: 12_000 } : x)),
      },
      { ...looped, sounds: looped.sounds.map((x, i) => (i === 2 ? { ...x, offset: 150 } : x)) },
    ];
    for (const after of cases) await edit(looped, after);
  }, 60_000);

  it('measures a looped media file, and edits of its period', async () => {
    const media: MixPlan = {
      ...plain(),
      media: [
        {
          at: 4000,
          duration: 12_000,
          sample: 'video',
          from: 1000,
          period: 7000,
          speed: 1,
          keepPitch: true,
          level: level(0.6),
        },
      ],
    };
    const run = await edit(media, {
      ...media,
      media: media.media.map((c) => ({ ...c, period: 6000 })),
    });
    expect(run.measuredFrom).toBe(block(4));
    await edit(media, { ...media, media: media.media.map((c) => ({ ...c, from: 2500 })) });
  }, 60_000);

  it('measures a mix of a song at 44.1 kHz, which cannot be started in the middle', async () => {
    const frames = Math.round(40 * 44_100);
    const next = random(77);
    const data = [new Float32Array(frames), new Float32Array(frames)];
    for (let i = 0; i < frames; i++) {
      data[0]![i] = 0.2 * (next() * 2 - 1);
      data[1]![i] = 0.2 * (next() * 2 - 1);
    }
    const assets: MixAssets = {
      ...ASSETS,
      music: { sampleRate: 44_100, channels: data },
    };
    const before: MixPlan = {
      ...plain(),
      music: [plain().music[0]!].map((c) => ({ ...c, duration: 20_000 })),
    };
    const after = {
      ...before,
      sounds: before.sounds.map((x) => (x.at === 16_000 ? { ...x, at: 17_000 } : x)),
    };
    const run = await edit(before, after, { assets });
    // The song is resampled on its way in, so it is rendered from its start; only the metering is late.
    expect(run.startFrame).toBe(0);
    expect(run.measuredFrom).toBe(block(16));
  }, 60_000);

  it('does not take a measure made of another song or another media file', async () => {
    const before: MixPlan = {
      ...plain(),
      media: [
        {
          at: 6000,
          duration: 6000,
          sample: 'video',
          from: 0,
          speed: 1,
          keepPitch: true,
          level: level(0.6),
        },
      ],
    };
    const digests = (song: string, video: string) =>
      new Map([
        ['song', song],
        ['hit', 'h'],
        ['video', video],
      ]);
    const memory = new MeasureMemory(3);
    await measured(before, memory, ASSETS, digests('s1', 'v1'));
    const song = await measured(before, memory, ASSETS, digests('s2', 'v1'));
    expect(song.measuredFrom).toBeLessThan(block(2));
    const file = await measured(before, memory, ASSETS, digests('s2', 'v2'));
    // Only what plays the file is new: the blocks before it are the same sound.
    expect(file.measuredFrom).toBe(block(6));
    expect(file.result).toEqual(song.result);
  }, 60_000);

  it('stops measuring where the rest of the mix is the one measured before', async () => {
    const before = { ...plain(), music: [] };
    const after = {
      ...before,
      sounds: before.sounds.map((x) => (x.at === 7000 ? { ...x, level: level(0.4) } : x)),
    };
    const run = await edit(before, after);
    // The hit at 7 s rings out in a second: from the next block on, the mix and the meter are as they were.
    expect(run.measuredFrom).toBe(block(7));
    expect(run.position).toBeLessThan(run.length);
    expect(run.position).toBeLessThanOrEqual(block(10));
  });

  it('does not stop at a block where the meter is as it was but a later block differs', async () => {
    const before = { ...plain(), music: [] };
    const sounds = before.sounds.map((x) =>
      x.at === 7000
        ? { ...x, level: level(0.4) }
        : x.at === 12_000
          ? { ...x, level: level(0.3) }
          : x,
    );
    const run = await edit(before, { ...before, sounds });
    // The meter is back to the old state after 7 s, but the hit at 12 s is new: the end of the
    // difference is 12 s, and it is measured up to and through it.
    expect(run.measuredFrom).toBe(block(7));
    expect(run.position).toBeGreaterThan(block(12));
    expect(run.position).toBeLessThan(run.length);
  });

  it('does not stop early for a mix of another length', async () => {
    const before = { ...plain(), music: [] };
    const sounds = before.sounds.map((x) => (x.at === 7000 ? { ...x, level: level(0.4) } : x));
    const longer = await edit(before, { ...before, sounds, durationMs: 24_000 });
    expect(longer.position).toBe(longer.length);
    const shorter = await edit(before, { ...before, sounds, durationMs: 15_000 });
    expect(shorter.position).toBe(shorter.length);
  });
});
