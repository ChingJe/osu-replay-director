/**
 * What `PreviewMix` hands the sound: the song and the samples reach the worker even when a
 * mixing is given up while they are decoded, and an edit near a loop's end keeps the loop.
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
  mixPlanOf: (input: { range: { start: number } | null }) => ({
    durationMs: 1000,
    music: [],
    sounds: [{ at: 0, sample: 'hit', level: { constant: 1, curves: [] } }],
    master: [],
    whooshes: [],
    media: [],
    start: input.range?.start ?? 0,
  }),
}));
vi.mock('../src/export/audio/media-sources.ts', () => ({
  mixMediaOf: async () => ({ files: new Map(), sounds: new Map(), gainOf: () => 1 }),
}));

const pcm = (): Pcm => ({ sampleRate: 48_000, channels: [new Float32Array(10)] });

function setUp() {
  const added: { music: Pcm | null | undefined; keys: string[] }[] = [];
  const begun: FeedStart[] = [];
  const sound = {
    addAssets: (music: Pcm | null | undefined, samples: readonly [string, Pcm][]) =>
      added.push({ music, keys: samples.map(([key]) => key) }),
    begin: (start: FeedStart) => begun.push(start),
    measure: () => {},
  };
  const project: MixProject = {
    timeline: newTimeline(defaultLayout()),
    facts: FACTS,
    layout: defaultLayout(),
    assets: [],
    frameMs: 1000 / 60,
    offline: new Set(),
    volume: { music: 100, effects: 100 },
    fades: { inMs: 0, outMs: 0 },
    solo: new Set(),
    normalize: null,
  };
  const mix = new PreviewMix(
    sound as never,
    {
      play: {} as never,
      events: [],
      look: { ignoreBeatmapHitsounds: false },
      songUrl: 'song',
    },
    () => project,
  );
  return { mix, added, begun };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('what the preview mix hands the sound', () => {
  it('hands over the song and samples a given-up mixing decoded, with the next mixing', async () => {
    decoding.waiting.clear();
    decoding.asked.length = 0;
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
    decoding.waiting.clear();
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
});
