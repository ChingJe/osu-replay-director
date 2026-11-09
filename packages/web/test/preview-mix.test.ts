/**
 * What `PreviewMix` hands the sound: the song and the samples reach the worker even when a
 * mixing is given up while they are decoded, each of them once even when two mixings decode them
 * together, an edit near a loop's end keeps the loop, and the loudness reading follows the
 * measures (also without the video playing).
 */
import { describe, expect, it, vi } from 'vitest';
import type { Pcm } from '../src/export/audio/mix-types.ts';
import type { FeedStart } from '../src/studio/preview/mix-feeder.ts';
import { PreviewMix } from '../src/studio/preview/preview-mix.ts';
import type { MixProject } from '../src/studio/preview/preview-mix.ts';
import { LoudnessStatus } from '../src/studio/preview/loudness-status.ts';
import type { LoudnessResult } from '../src/studio/preview/loudness-status.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';
import { defaultLayout } from '@ord/core';
import { sleep } from '../../../test-support/timing.ts';

const decoding = vi.hoisted(() => ({
  waiting: new Map<string, (pcm: Pcm | null) => void>(),
  asked: [] as string[],
  /** The samples the plans of a range and of the whole video use. */
  plans: { range: ['hit'], whole: ['hit'] },
  /** Whether the plan of the whole video cannot be made. */
  failWhole: false,
  /** How many times the sound files of the clips were asked for. */
  mediaCalls: 0,
  /** What each call of the media decoder waits for, in turn (none: it answers at once). */
  mediaWaits: [] as Promise<void>[],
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
  mixPlanOf: (input: { range: { start: number } | null; timeline: unknown }) => {
    if (input.range === null && decoding.failWhole) throw new Error('no plan');
    return {
      timeline: input.timeline,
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
  mixMediaOf: async () => {
    decoding.mediaCalls++;
    await decoding.mediaWaits.shift();
    return { files: new Map(), sounds: new Map(), gainOf: () => 1 };
  },
}));

/** A promise that is settled from outside. */
function deferred(): {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
} {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const pcm = (): Pcm => ({ sampleRate: 48_000, channels: [new Float32Array(10)] });

function setUp(options: { normalize?: number | null } = {}) {
  const added: { music: Pcm | null | undefined; keys: string[] }[] = [];
  const begun: FeedStart[] = [];
  const measured: unknown[] = [];
  const heard: { report: (result: LoudnessResult | null) => void } = { report: () => {} };
  const sound = {
    onLoudness: (listener: (result: LoudnessResult | null) => void) => {
      heard.report = listener;
    },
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
    solo: new Set<string>(),
    normalize: options.normalize ?? null,
  } satisfies MixProject;
  const current = { project: project as MixProject };
  const status = new LoudnessStatus();
  const mix = new PreviewMix(
    sound as never,
    {
      play: {} as never,
      events: [],
      look: { ignoreBeatmapHitsounds: false },
      songUrl: 'song',
    },
    () => current.project,
    status,
  );
  return { mix, added, begun, measured, current, project, status, heard };
}

function reset(): void {
  decoding.waiting.clear();
  decoding.asked.length = 0;
  decoding.plans.range = ['hit'];
  decoding.plans.whole = ['hit'];
  decoding.failWhole = false;
  decoding.mediaCalls = 0;
  decoding.mediaWaits.length = 0;
}

const settle = (): Promise<void> => sleep(0);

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

describe('the loudness reading', () => {
  it('measures without a mixing, shows Measuring until the worker answers, then the result', async () => {
    reset();
    const { mix, measured, status, heard } = setUp({ normalize: -14 });
    expect(status.reading).toEqual({ state: 'none' });
    const refreshed = mix.refreshLoudness();
    await settle();
    decoding.waiting.get('song')!(pcm());
    decoding.waiting.get('hit')!(pcm());
    await refreshed;
    await settle();
    expect(measured).toHaveLength(1);
    expect(status.reading).toEqual({ state: 'measuring' });
    heard.report({ lufs: -17.3, gain: 10 ** (3.3 / 20) });
    const reading = status.reading;
    expect(reading.state).toBe('measured');
    if (reading.state === 'measured') {
      expect(reading.lufs).toBe(-17.3);
      expect(reading.gainDb).toBeCloseTo(3.3, 10);
    }
  });

  it('measures the same project again on request, and reads Measuring until the answer', async () => {
    reset();
    const { mix, measured, status, heard } = setUp({ normalize: -14 });
    const first = mix.refreshLoudness();
    await settle();
    decoding.waiting.get('song')!(pcm());
    decoding.waiting.get('hit')!(pcm());
    await first;
    await settle();
    heard.report({ lufs: -20, gain: 2 });
    // The project did not change: nothing is measured again unless it is asked for.
    await mix.refreshLoudness();
    await settle();
    expect(measured).toHaveLength(1);
    expect(status.reading.state).toBe('measured');
    await mix.analyze();
    await settle();
    expect(measured).toHaveLength(2);
    expect(status.reading).toEqual({ state: 'measuring' });
  });

  it('shows nothing while the mix is not normalised, and a failure as a failure', async () => {
    reset();
    const { mix, measured, status, heard } = setUp({ normalize: null });
    await mix.refreshLoudness();
    await settle();
    expect(status.reading).toEqual({ state: 'none' });
    expect(measured).toEqual([null]);
    heard.report(null);
    expect(status.reading).toEqual({ state: 'failed' });
  });

  it('reads Failed when the whole mix cannot be planned', async () => {
    reset();
    const { mix, status } = setUp({ normalize: -14 });
    decoding.failWhole = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(mix.refreshLoudness()).rejects.toThrow('no plan');
    expect(status.reading).toEqual({ state: 'failed' });
    vi.restoreAllMocks();
  });

  it('does not decode the sound files of the clips while the mix is not normalised', async () => {
    reset();
    const { mix, measured, current, project } = setUp({ normalize: null });
    await mix.refreshLoudness();
    // An edit (another time line) and a request to measure again.
    current.project = { ...project, timeline: newTimeline(defaultLayout()) };
    await mix.refreshLoudness();
    await mix.analyze();
    expect(decoding.mediaCalls).toBe(0);
    expect(decoding.asked).toEqual([]);
    // The worker is told, once per project, that nothing is measured.
    expect(measured).toEqual([null, null, null]);
  });

  it('measures the newer project when an older refresh is still decoding the clips’ sounds', async () => {
    reset();
    const { mix, measured, current, project } = setUp({ normalize: -14 });
    const slow = deferred();
    decoding.mediaWaits.push(slow.promise);
    const older = mix.refreshLoudness();
    await settle();
    // An edit: another time line, whose refresh is quick and finishes first.
    const newer = { ...project, timeline: newTimeline(defaultLayout()) };
    current.project = newer;
    const newerRefresh = mix.refreshLoudness();
    await settle();
    decoding.waiting.get('song')!(pcm());
    decoding.waiting.get('hit')!(pcm());
    await newerRefresh;
    await settle();
    expect(measured).toHaveLength(1);
    // The older one is done decoding now: it has nothing to say any more.
    slow.resolve();
    await older;
    await settle();
    expect(measured).toHaveLength(1);
    expect((measured[0] as { timeline: unknown }).timeline).toBe(newer.timeline);
  });

  it('leaves the reading alone once the mix is given up, whatever it still has under way', async () => {
    reset();
    const { mix, status, heard, measured } = setUp({ normalize: -14 });
    const slow = deferred();
    decoding.mediaWaits.push(slow.promise);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const refresh = mix.refreshLoudness();
    await settle();
    expect(status.reading).toEqual({ state: 'measuring' });
    // The host is replaced: the new one starts from nothing.
    mix.dispose();
    status.set({ state: 'none' });
    slow.reject(new Error('the file is gone'));
    await expect(refresh).rejects.toThrow('the file is gone');
    expect(status.reading).toEqual({ state: 'none' });
    // What the worker finds later, and a refresh asked for now, do not touch it either.
    heard.report({ lufs: -20, gain: 2 });
    await mix.refreshLoudness();
    await mix.analyze();
    expect(status.reading).toEqual({ state: 'none' });
    expect(measured).toEqual([]);
    vi.restoreAllMocks();
  });

  it('reads Failed when the sound files of the clips cannot be decoded, so that Analyze now can be pressed again', async () => {
    reset();
    const { mix, status } = setUp({ normalize: -14 });
    decoding.mediaWaits.push(Promise.reject(new Error('no sound')));
    await expect(mix.analyze()).rejects.toThrow('no sound');
    expect(status.reading).toEqual({ state: 'failed' });
  });

  it('sends nothing to the worker once the mix is given up, whatever it was decoding', async () => {
    reset();
    // Still decoding the clips' sounds.
    const slow = deferred();
    decoding.mediaWaits.push(slow.promise);
    const first = setUp({ normalize: -14 });
    const refresh = first.mix.refreshLoudness();
    await settle();
    first.mix.dispose();
    slow.resolve();
    await settle();
    // It asked for nothing more: the worker it would have measured with is gone.
    expect(decoding.asked).toEqual([]);
    await refresh;
    expect(first.measured).toEqual([]);
    expect(first.added).toEqual([]);

    // Still decoding the song and the samples of the whole mix.
    const second = setUp({ normalize: -14 });
    const analysis = second.mix.analyze();
    await settle();
    second.mix.dispose();
    decoding.waiting.get('song')!(pcm());
    decoding.waiting.get('hit')!(pcm());
    await Promise.race([analysis, sleep(200)]);
    await settle();
    expect(second.measured).toEqual([]);
    expect(second.added).toEqual([]);

    // A mixing that was decoding when the host went.
    reset();
    const third = setUp({ normalize: -14 });
    const mixing = third.mix.begin(0, 'seek', null);
    await settle();
    third.mix.dispose();
    decoding.waiting.get('song')!(pcm());
    decoding.waiting.get('hit')!(pcm());
    await Promise.race([mixing, sleep(200)]);
    await settle();
    expect(third.begun).toEqual([]);
    expect(third.measured).toEqual([]);
    expect(third.added).toEqual([]);
  });

  it('plans no mixing once the mix is given up while the clips’ sounds were decoding', async () => {
    reset();
    const slow = deferred();
    decoding.mediaWaits.push(slow.promise);
    const { mix, begun, added } = setUp({ normalize: -14 });
    const mixing = mix.begin(0, 'seek', null);
    await settle();
    mix.dispose();
    slow.resolve();
    await settle();
    expect(decoding.asked).toEqual([]);
    await mixing;
    expect(begun).toEqual([]);
    expect(added).toEqual([]);
  });
});
