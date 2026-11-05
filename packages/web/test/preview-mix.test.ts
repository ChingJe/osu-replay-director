/**
 * What `PreviewMix` hands the sound: the song and the samples reach the worker even when a
 * mixing is given up while they are decoded, each of them once even when two mixings decode them
 * together, and an edit near a loop's end keeps the loop.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Pcm } from '../src/export/audio/mix-types.ts';
import type { FeedStart } from '../src/studio/preview/mix-feeder.ts';
import { PreviewMix } from '../src/studio/preview/preview-mix.ts';
import type { MixProject } from '../src/studio/preview/preview-mix.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';
import { defaultLayout } from '@ord/core';

const decoding = vi.hoisted(() => ({
  waiting: new Map<string, (pcm: Pcm | null) => void>(),
  asked: [] as string[],
  /** The samples the plans of a range and of the whole video use. */
  plans: { range: ['hit'], whole: ['hit'] },
  /** Whether the plan of the whole video cannot be made. */
  failWhole: false,
}));

vi.mock('../src/export/export-audio.ts', () => ({
  decode: (url: string) =>
    new Promise<Pcm | null>((resolve) => {
      decoding.asked.push(url);
      decoding.waiting.set(url, resolve);
    }),
  sampleUrls: (plans: { sounds: { sample: string }[] }[]) => [
    ...new Set(plans.flatMap((plan) => plan.sounds.map((sound) => sound.sample))),
  ],
}));
vi.mock('../src/export/audio/audio-plan.ts', () => ({
  playSounds: () => ({}),
  mixPlanOf: (input: { range: { start: number } | null }) => {
    if (input.range === null && decoding.failWhole) throw new Error('no plan');
    return {
      durationMs: 1000,
      music: [],
      sounds: (input.range === null ? decoding.plans.whole : decoding.plans.range).map(
        (sample) => ({ at: 0, sample, level: { constant: 1, curves: [] } }),
      ),
      master: [],
      whooshes: [],
      media: [],
      start: input.range?.start ?? 0,
    };
  },
}));
vi.mock('../src/export/audio/media-sources.ts', () => ({
  mixMediaOf: async () => ({ files: new Map(), sounds: new Map(), gainOf: () => 1 }),
}));

const pcm = (): Pcm => ({ sampleRate: 48_000, channels: [new Float32Array(10)] });

function setUp(options: { normalize?: number | null } = {}) {
  const added: { music: Pcm | null | undefined; keys: string[] }[] = [];
  const begun: FeedStart[] = [];
  const measured: unknown[] = [];
  const sound = {
    addAssets: (music: Pcm | null | undefined, samples: readonly [string, Pcm][]) => {
      // Handing over moves the buffers to the worker, as the page's does: a buffer moved twice throws.
      for (const sent of [music, ...samples.map(([, value]) => value)]) {
        if (sent) structuredClone(sent, { transfer: sent.channels.map((c) => c.buffer) });
      }
      added.push({ music, keys: samples.map(([key]) => key) });
    },
    begin: (start: FeedStart) => begun.push(start),
    measure: (plan: unknown) => measured.push(plan),
  };
  const project = {
    timeline: newTimeline(defaultLayout()),
    facts: FACTS,
    layout: defaultLayout(),
    assets: [],
    frameMs: 1000 / 60,
    offline: new Set<string>(),
    volume: { music: 100, effects: 100 },
    fades: { inMs: 0, outMs: 0 },
    solo: new Set<string>(),
    normalize: options.normalize ?? null,
  } satisfies MixProject;
  const current = { project: project as MixProject };
  const mix = new PreviewMix(
    sound as never,
    {
      play: {} as never,
      events: [],
      look: { ignoreBeatmapHitsounds: false },
      songUrl: 'song',
    },
    () => current.project,
  );
  return { mix, added, begun, measured, current, project };
}

function reset(): void {
  decoding.waiting.clear();
  decoding.asked.length = 0;
  decoding.plans.range = ['hit'];
  decoding.plans.whole = ['hit'];
  decoding.failWhole = false;
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('what the preview mix hands the sound', () => {
  it('hands over the song and samples a given-up mixing decoded, with the next mixing', async () => {
    reset();
    const { mix, added, begun } = setUp();
    const first = mix.begin(0, 'seek', null);
    await settle();
    // A second mixing starts while the files are decoded: the first is given up.
    const second = mix.begin(500, 'seek', null);
    await settle();
    decoding.waiting.get('song')!(pcm());
    decoding.waiting.get('hit')!(pcm());
    await Promise.all([first, second]);
    expect(added).toHaveLength(1);
    expect(added[0]!.music).not.toBeUndefined();
    expect(added[0]!.music).not.toBeNull();
    expect(added[0]!.keys).toEqual(['hit']);
    expect(begun).toHaveLength(1);
    // Each file was decoded once, concurrently with the other.
    expect(decoding.asked.sort()).toEqual(['hit', 'song']);
  });

  it('keeps the loop when an edit is mixed again from past its end', async () => {
    reset();
    const { mix, begun } = setUp();
    const first = mix.begin(0, 'seek', null);
    await settle();
    decoding.waiting.get('song')!(pcm());
    decoding.waiting.get('hit')!(pcm());
    await first;
    await mix.begin(4100, 'splice', { in: 2000, out: 4000 });
    const start = begun.at(-1)!;
    expect(start.loop).not.toBeNull();
    expect(start.first.fromFrame).toBeLessThan((4000 * 48_000) / 1000);
  });

  it('hands each file over once when a mixing and a measure decode it together', async () => {
    reset();
    const { mix, added } = setUp({ normalize: -14 });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    decoding.plans.whole = ['hit', 'late'];
    const first = mix.begin(100, 'seek', null);
    await settle();
    decoding.waiting.get('song')!(pcm());
    decoding.waiting.get('hit')!(pcm());
    await first;
    await settle();
    // The measure of the whole mix waits for 'late'; a mixing that needs it too starts meanwhile.
    expect(decoding.asked).toContain('late');
    decoding.plans.range = ['hit', 'late'];
    const second = mix.begin(200, 'seek', null);
    await settle();
    decoding.waiting.get('late')!(pcm());
    await second;
    await settle();
    const keys = added.flatMap((entry) => entry.keys);
    expect(keys.sort()).toEqual(['hit', 'late']);
    expect(added.filter((entry) => entry.music !== undefined)).toHaveLength(1);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});

describe('when the loudness is measured', () => {
  it('measures a project once however often it is mixed, and again when it changed', async () => {
    reset();
    const { mix, measured, current, project } = setUp({ normalize: -14 });
    const first = mix.begin(0, 'seek', null);
    await settle();
    decoding.waiting.get('song')!(pcm());
    decoding.waiting.get('hit')!(pcm());
    await first;
    await settle();
    expect(measured).toHaveLength(1);
    // The same time line and layout in a project made anew (as the page makes it each time).
    current.project = { ...project, offline: new Set(), solo: new Set(['track']) };
    await mix.begin(500, 'seek', null);
    await mix.begin(900, 'splice', null);
    await settle();
    expect(measured).toHaveLength(1);
    current.project = { ...project, timeline: newTimeline(defaultLayout()) };
    await mix.begin(900, 'splice', null);
    await settle();
    expect(measured).toHaveLength(2);
  });

  it('measures the project again after a measure that failed', async () => {
    reset();
    const { mix, measured } = setUp({ normalize: -14 });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    decoding.failWhole = true;
    const first = mix.begin(100, 'seek', null);
    await settle();
    decoding.waiting.get('song')!(pcm());
    decoding.waiting.get('hit')!(pcm());
    await first;
    await settle();
    expect(errors).toHaveBeenCalledTimes(1);
    expect(measured).toHaveLength(0);
    decoding.failWhole = false;
    await mix.begin(200, 'seek', null);
    await settle();
    expect(measured).toHaveLength(1);
    errors.mockRestore();
  });
});
