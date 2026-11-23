/**
 * What `PreviewMix` hands the sound: the song and the samples reach the worker even when a
 * mixing is given up while they are decoded, each of them once even when two mixings decode them
 * together, an edit near a loop's end keeps the loop, and the loudness reading follows the
 * measures (also without the video playing).
 */
import { describe, expect, it, vi } from 'vitest';
import type { Pcm } from '../src/export/audio/mix-types.ts';
import { SparsePcm } from '../src/render/media/sparse-pcm.ts';
import type { MeasureChunk } from '../src/studio/preview/audio-protocol.ts';
import type { FeedStart } from '../src/studio/preview/mix-feeder.ts';
import { normalizationGain } from '../src/export/audio/loudness.ts';
import type { LoudnessMeasurement } from '../src/export/audio/loudness.ts';
import { LoudnessCache } from '../src/studio/preview/loudness-cache.ts';
import { PreviewMix } from '../src/studio/preview/preview-mix.ts';
import type { LoudnessMemory } from '../src/studio/preview/loudness-memory.ts';
import type { MixProject } from '../src/studio/preview/preview-mix.ts';
import { LoudnessStatus } from '../src/studio/preview/loudness-status.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';
import { defaultLayout } from '@ord/core';

const decoding = vi.hoisted(() => ({
  waiting: new Map<string, (pcm: Pcm | null) => void>(),
  asked: [] as string[],
  /** The samples the plans of a range and of the whole video use. */
  plans: { range: ['hit'], whole: ['hit'] },
  /** What the mix sounds like (the plans differ when it does). */
  tag: 'a',
  /** Whether the plan of the whole video cannot be made. */
  failWhole: false,
  /** How many times the sound files of the clips were asked for. */
  mediaCalls: 0,
  /** What each call of the media decoder waits for, in turn (none: it answers at once). */
  mediaWaits: [] as Promise<void>[],
  /** A media sound read by windows, when the test wants one: the windows its `ready` says are needed, by number. */
  sparse: null as {
    key: string;
    needed: number[];
    /** The windows read between two video times, when they depend on them (a window a second, say). */
    at?: (from: number, to: number) => number[];
    /** The sound the media decoder made last: the windows the page holds of it. */
    sound?: SparsePcm;
    /** `ready` fails with a sound error after this many windows were said to be needed. */
    failAfter?: number;
    /** Windows `ready` says the page let go of, after those needed. */
    drops?: number[];
  } | null,
  /** The length of the plans, video ms. */
  durationMs: 1000,
  /** What `ready` was asked for: the plans (by the video time they start at), and whether it may let go of windows. */
  readyCalls: [] as { starts: number[]; froms: number[]; trim: boolean | undefined }[],
  /** Where the sound is, video ms. */
  at: 0,
  /** How many times the media files were let go of. */
  closed: 0,
  /** What the media decoder says keeps a file's sound from playing, and the error a window read fails with, if any. */
  problems: [] as string[],
  readFails: null as string | null,
  SoundError: class extends Error {},
}));

/** What the files under the URLs hold now (a file with no entry cannot be read). */
const bytes = vi.hoisted(() => ({ files: new Map<string, string>() }));
// The key of a mix is a hash computed on another thread; here it is the plan and the bytes
// themselves, worked out in microtasks, so that the tests wait for what the mix does and for nothing else.
// (The hash and the digests are tested on their own, in `mix-key.test.ts`.)
vi.mock('../src/export/audio/mix-key.ts', () => ({
  mixSources: async (plan: { sounds: { sample: string }[] }, songUrl: string | null) => {
    const sources = new Map<string, string>();
    if (songUrl !== null) sources.set('song', bytes.files.get(songUrl) ?? 'unreadable');
    for (const { sample } of plan.sounds)
      sources.set(sample, bytes.files.get(sample) ?? 'unreadable');
    return sources;
  },
  mixKey: async (plan: unknown, sources: ReadonlyMap<string, string> = new Map()) =>
    JSON.stringify([plan, [...sources]]),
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
      tag: decoding.tag,
      durationMs: decoding.durationMs,
      music: [],
      sounds: (input.range === null ? decoding.plans.whole : decoding.plans.range).map(
        (sample) => ({ at: 0, sample, level: { constant: 1, curves: [] } }),
      ),
      master: [],
      media: [],
      start: input.range?.start ?? 0,
    };
  },
}));
vi.mock('../src/export/audio/media-sources.ts', () => ({
  mixMediaOf: async () => {
    decoding.mediaCalls++;
    await decoding.mediaWaits.shift();
    const sparse = decoding.sparse;
    const sound = new SparsePcm(48_000, 1_000_000, 1);
    if (sparse !== null) sparse.sound = sound;
    return {
      files: new Map(),
      sounds: sparse === null ? new Map() : new Map([[sparse.key, sound]]),
      gainOf: () => 1,
      problems: decoding.problems,
      ready: async (
        needs: { plan: { start: number }; from: number; to: number }[],
        listener?: {
          needed?: (key: string, window: number, channels: readonly Float32Array[]) => void;
          dropped?: (key: string, window: number) => void;
        },
        trim?: boolean,
      ) => {
        if (decoding.readFails !== null) throw new decoding.SoundError(decoding.readFails);
        decoding.readyCalls.push({
          starts: needs.map((need) => need.plan.start),
          froms: needs.map((need) => need.from),
          trim,
        });
        const windows = sparse?.at
          ? [...new Set(needs.flatMap((need) => sparse.at!(need.from, need.to)))]
          : (sparse?.needed ?? []);
        let told = 0;
        for (const window of windows) {
          if (sparse?.failAfter !== undefined && told++ >= sparse.failAfter) {
            throw new decoding.SoundError('window unreadable');
          }
          if (!sound.has(window)) sound.set(window, [new Float32Array(4).fill(window + 1)]);
          listener?.needed?.(sparse!.key, window, sound.get(window)!);
        }
        for (const window of sparse?.drops ?? []) listener?.dropped?.(sparse!.key, window);
      },
      windowsNeeded: (_plan: unknown, from: number, to: number) =>
        sparse?.at?.(from, to).length ?? sparse?.needed.length ?? 0,
    };
  },
  closeMedia: () => {
    decoding.closed++;
  },
  MediaSoundError: decoding.SoundError,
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

function setUp(
  options: {
    normalize?: number | null;
    memory?: LoudnessMemory;
    onProblem?: (message: string) => void;
  } = {},
) {
  const added: { music: Pcm | null | undefined; keys: string[] }[] = [];
  const windows: {
    key: string;
    frames: number;
    added: number[];
    drop: number[];
    data: [number, Float32Array[]][];
  }[] = [];
  const begun: FeedStart[] = [];
  const measured: unknown[] = [];
  const chunks: { id: number; chunk: MeasureChunk }[] = [];
  /** What the worker's answer to each stretch waits for, in turn (none: it answers at once). */
  const gates: Promise<boolean | undefined>[] = [];
  const gains: number[] = [];
  /** The id of the measure the sound was last asked for, which its answer carries. */
  const asked = { id: 0 };
  let answer = (_result: LoudnessMeasurement | null, _id: number): void => {};
  const heard = {
    /** The worker's answer to the measure `id` (by default the last one asked for). */
    report: (result: LoudnessMeasurement | null, id: number = asked.id) => answer(result, id),
    asked,
    /** Where the worker has the measure begin (video ms). */
    startMs: 0,
    progress: (_fraction: number) => {},
    estimate: (_estimate: LoudnessMeasurement) => {},
    /** The worker failing. */
    fail: (_error: unknown) => {},
  };
  const sound = {
    onLoudness: (listener: (result: LoudnessMeasurement | null, id: number) => void) => {
      answer = listener;
    },
    onProgress: (listener: (fraction: number) => void) => {
      heard.progress = listener;
    },
    onEstimate: (listener: (estimate: LoudnessMeasurement) => void) => {
      heard.estimate = listener;
    },
    onFailure: (listener: (error: unknown) => void) => {
      heard.fail = listener;
    },
    setNormalization: (gain: number) => gains.push(gain),
    addWindows: (
      key: string,
      info: { frames: number },
      add: readonly (readonly [number, readonly Float32Array[]])[],
      drop: readonly number[],
    ) => {
      windows.push({
        key,
        frames: info.frames,
        added: add.map(([window]) => window),
        drop: [...drop],
        data: add.map(([window, channels]) => [window, [...channels]]),
      });
    },
    addAssets: (music: Pcm | null | undefined, samples: readonly [string, Pcm][]) => {
      // Handing over moves the buffers to the worker, as the page's does: a buffer moved twice throws.
      for (const sent of [music, ...samples.map(([, value]) => value)]) {
        if (sent) structuredClone(sent, { transfer: sent.channels.map((c) => c.buffer) });
      }
      added.push({ music, keys: samples.map(([key]) => key) });
    },
    begin: (start: FeedStart) => begun.push(start),
    videoMs: () => decoding.at,
    measure: (plan: unknown) => {
      measured.push(plan);
      return ++asked.id;
    },
    // Where the worker says the measure begins: the start of the mix, unless a test says otherwise.
    measureStart: async () => heard.startMs,
    // The worker mixes each stretch it is given; the last one is answered by `heard.report`.
    measureChunk: async (id: number, chunk: MeasureChunk) => {
      chunks.push({ id, chunk });
      const verdict = await gates.shift();
      return verdict ?? chunk.until !== Number.POSITIVE_INFINITY;
    },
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
    options.memory,
    options.onProblem,
  );
  made.push(mix);
  return {
    mix,
    added,
    windows,
    begun,
    measured,
    chunks,
    gates,
    current,
    project,
    status,
    heard,
    gains,
  };
}

/** The mixes the tests made: given up by the next `reset`, so that none goes on into another test. */
const made: PreviewMix[] = [];

function reset(): void {
  for (const mix of made.splice(0)) mix.dispose();
  decoding.waiting.clear();
  decoding.asked.length = 0;
  decoding.plans.range = ['hit'];
  decoding.plans.whole = ['hit'];
  decoding.failWhole = false;
  decoding.tag = 'a';
  bytes.files.clear();
  decoding.mediaCalls = 0;
  decoding.mediaWaits.length = 0;
  decoding.sparse = null;
  decoding.durationMs = 1000;
  decoding.readyCalls.length = 0;
  decoding.at = 0;
  decoding.closed = 0;
  decoding.problems = [];
  decoding.readFails = null;
}

/** Lets everything the mix can do without being given a decoded file happen. */
async function flush(): Promise<void> {
  for (let turn = 0; turn < 200; turn++) await Promise.resolve();
}

/** Waits, in microtasks, until `done` holds: what the mix does is asynchronous but not timed. */
async function until(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 2000 && !done(); turn++) await Promise.resolve();
  expect(done()).toBe(true);
}

/**
 * Waits for the mix to ask for the files `urls` (it works their key out first, which takes a
 * moment of its own), and gives it them decoded.
 */
async function decoded(...urls: string[]): Promise<void> {
  await until(() => urls.every((url) => decoding.waiting.has(url)));
  for (const url of urls) {
    decoding.waiting.get(url)!(pcm());
    decoding.waiting.delete(url);
  }
}

describe('what the preview mix hands the sound', () => {
  it('hands over the song and samples a given-up mixing decoded, with the next mixing', async () => {
    reset();
    const { mix, added, begun } = setUp();
    const first = mix.begin(0, 'seek', null);
    await flush();
    // A second mixing starts while the files are decoded: the first is given up.
    const second = mix.begin(500, 'seek', null);
    await decoded('song', 'hit');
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
    await decoded('song', 'hit');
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
    await decoded('song', 'hit');
    await first;
    await flush();
    // The measure of the whole mix waits for 'late'; a mixing that needs it too starts meanwhile.
    await until(() => decoding.asked.includes('late'));
    decoding.plans.range = ['hit', 'late'];
    const second = mix.begin(200, 'seek', null);
    await flush();
    decoding.waiting.get('late')!(pcm());
    await second;
    await flush();
    const keys = added.flatMap((entry) => entry.keys);
    expect(keys.sort()).toEqual(['hit', 'late']);
    expect(added.filter((entry) => entry.music !== undefined)).toHaveLength(1);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});

describe('the windows of media sounds', () => {
  it('reach the worker once each, as copies, and are told of before they are sent', async () => {
    reset();
    const { mix, windows, begun } = setUp();
    decoding.sparse = { key: 'ord://asset/x', needed: [0, 1] };
    const first = mix.begin(100, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    // The worker is told of the sound (empty), then given the windows needed.
    expect(windows[0]).toMatchObject({
      key: 'ord://asset/x',
      frames: 1_000_000,
      added: [],
      drop: [],
    });
    expect(windows.flatMap((entry) => entry.added)).toEqual([0, 1]);
    expect(begun).toHaveLength(1);
    // A mixing again needs the same windows: the worker has them.
    const count = windows.length;
    const second = mix.begin(300, 'seek', null);
    await flush();
    await second;
    expect(windows.slice(count).flatMap((entry) => entry.added)).toEqual([]);
  });
});

describe('a sound of a media file that cannot be played', () => {
  it('is told to the user once, and the rest of the preview plays', async () => {
    reset();
    const told: string[] = [];
    const { mix, begun } = setUp({ onProblem: (message) => told.push(message) });
    decoding.sparse = { key: 'ord://asset/x', needed: [0] };
    // The decoder says a file's sound cannot be played, and a window of another is read wrong.
    decoding.problems = ['This computer cannot decode the sound.'];
    decoding.readFails = 'The sound decodes to 1 channels at 24000 Hz, not 2 at 48000 Hz.';
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    expect(told).toEqual([
      'This computer cannot decode the sound.',
      'The sound decodes to 1 channels at 24000 Hz, not 2 at 48000 Hz.',
    ]);
    // The mixing still began, and a second one does not tell the same again.
    expect(begun).toHaveLength(1);
    const second = mix.begin(500, 'seek', null);
    await flush();
    await second;
    expect(told).toHaveLength(2);
  });
});

describe('the media files of the mix', () => {
  it('are let go of when the mix is given up', () => {
    reset();
    const { mix } = setUp();
    mix.dispose();
    expect(decoding.closed).toBe(1);
  });
});

describe('the windows the worker holds of a long media sound', () => {
  /** What the worker holds of a sound once it has applied the messages it was sent, window by its first sample. */
  function worker(windows: { key: string; added: number[]; drop: number[] }[]): Set<number> {
    const held = new Set<number>();
    for (const message of windows) {
      for (const window of message.added) held.add(window);
      for (const window of message.drop) held.delete(window);
    }
    return held;
  }

  it('are as many as the page decides, and the ones a seek back needs are among them', async () => {
    reset();
    const { mix, windows } = setUp();
    const wanted = Array.from({ length: 60 }, (_, window) => window);
    decoding.sparse = { key: 'ord://asset/x', needed: wanted.slice(0, 50) };
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    // The worker keeps what it is told to: the page names what goes, so that both agree.
    expect(worker(windows).size).toBeLessThanOrEqual(40);
    // Back at the start: the windows played from there are sent again if the worker let them go.
    decoding.sparse.needed = [0, 1, 2];
    const second = mix.begin(0, 'seek', null);
    await flush();
    await second;
    await flush();
    const held = worker(windows);
    expect([0, 1, 2].filter((window) => !held.has(window))).toEqual([]);
    expect(held.size).toBeLessThanOrEqual(40);
  });

  it('hold the same samples after a seek back as after a fresh play of the same stretch', async () => {
    /** The worker's sound after the messages: what it would mix from. */
    const model = (
      windows: { added: number[]; drop: number[]; data: [number, Float32Array[]][] }[],
    ): SparsePcm => {
      const sound = new SparsePcm(48_000, 1_000_000, 1);
      for (const message of windows) {
        for (const [window, channels] of message.data) sound.set(window, channels);
        for (const window of message.drop) sound.delete(window);
      }
      return sound;
    };
    const play = async (steps: number[][]): Promise<SparsePcm> => {
      reset();
      const { mix, windows } = setUp();
      decoding.sparse = { key: 'ord://asset/x', needed: steps[0]! };
      const first = mix.begin(0, 'seek', null);
      await decoded('song', 'hit');
      await first;
      await flush();
      for (const step of steps.slice(1)) {
        decoding.sparse.needed = step;
        const next = mix.begin(0, 'seek', null);
        await flush();
        await next;
        await flush();
      }
      return model(windows);
    };
    const seekBack = await play([Array.from({ length: 50 }, (_, window) => window), [0, 1, 2]]);
    const fresh = await play([[0, 1, 2]]);
    for (const window of [0, 1, 2]) {
      expect(seekBack.get(window)).toEqual(fresh.get(window));
      expect(fresh.get(window)?.[0]?.[0]).toBe(window + 1);
    }
  });

  it('are not sent when added and let go of by the cap in the same fill', async () => {
    reset();
    const { mix, windows } = setUp();
    decoding.sparse = { key: 'ord://asset/x', needed: Array.from({ length: 45 }, (_, i) => i) };
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    const sent = windows.flatMap((entry) => entry.added);
    expect(sent).toEqual(Array.from({ length: 40 }, (_, i) => i + 5));
    expect(windows.flatMap((entry) => entry.drop)).toEqual([]);
  });

  it('let go of the least recently needed first, not the oldest sent', async () => {
    reset();
    const { mix, windows } = setUp();
    decoding.sparse = { key: 'ord://asset/x', needed: Array.from({ length: 40 }, (_, i) => i) };
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    // Window 0 is needed again, then five new ones come: 1 to 5 go, not 0.
    decoding.sparse.needed = [0, 40, 41, 42, 43, 44];
    const second = mix.begin(0, 'seek', null);
    await flush();
    await second;
    await flush();
    expect(windows.flatMap((entry) => entry.drop).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
  });

  it('are let go of as the page lets them go, and sent again when needed', async () => {
    reset();
    const { mix, windows } = setUp();
    decoding.sparse = { key: 'ord://asset/x', needed: [0, 1, 2], drops: [1] };
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    expect(windows.flatMap((entry) => entry.drop)).toEqual([1]);
    decoding.sparse.drops = [];
    const second = mix.begin(0, 'seek', null);
    await flush();
    await second;
    await flush();
    // The worker was told to let 1 go, so the page sends it again.
    expect(windows.flatMap((entry) => entry.added)).toEqual([0, 1, 2, 1]);
  });

  it('are told of as far as the reading got when a window cannot be read', async () => {
    reset();
    const { mix, windows } = setUp({ onProblem: () => {} });
    decoding.sparse = { key: 'ord://asset/x', needed: [0, 1, 2, 3], failAfter: 2 };
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    expect(windows.flatMap((entry) => entry.added)).toEqual([0, 1]);
    // The next try reads again from the start: what was sent is not sent twice, the rest follows.
    delete decoding.sparse.failAfter;
    const second = mix.begin(0, 'seek', null);
    await flush();
    await second;
    await flush();
    expect(windows.flatMap((entry) => entry.added)).toEqual([0, 1, 2, 3]);
  });
});

describe('the windows of media sounds while the sound plays', () => {
  it('are topped up for the lap a loop turns back to, and for the plan being played, together', async () => {
    reset();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const { mix } = setUp();
      decoding.sparse = { key: 'ord://asset/x', needed: [0] };
      // Playing from 4 s inside a loop from 1 s to 6 s.
      const begun = mix.begin(4000, 'seek', { in: 1000, out: 6000 });
      await decoded('song', 'hit');
      await begun;
      await flush();
      // The first fill asks for the plan played first and the lap, from their starts, in one request.
      expect(decoding.readyCalls[0]).toMatchObject({ starts: [4000, 1000], froms: [0, 0] });
      decoding.readyCalls.length = 0;
      // After the loop turned, the sound is at 2 s: the first plan is behind it, the lap is the one played.
      decoding.at = 2000;
      vi.advanceTimersByTime(1000);
      await flush();
      expect(decoding.readyCalls).toHaveLength(1);
      const call = decoding.readyCalls[0]!;
      expect(call.starts).toEqual([4000, 1000, 1000]);
      // The plan played first at -2 s, the lap at 1 s, and the lap's start (what the next turn needs).
      expect(call.froms).toEqual([-2000, 1000, 0]);
      expect(call.trim).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('are let go of by the playing sound as ever while the whole mix is measured, which reads windows of its own', async () => {
    reset();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const { mix, heard, chunks } = setUp({ normalize: -14 });
      decoding.sparse = { key: 'ord://asset/x', needed: [0, 1, 2, 3, 4, 5, 6, 7] };
      const begun = mix.begin(0, 'seek', null);
      await decoded('song', 'hit');
      await begun;
      await until(() => chunks.length > 0);
      // The measure reads with its own request, which lets nothing go (the stretch does).
      expect(decoding.readyCalls.filter((call) => call.trim === false)).toHaveLength(1);
      decoding.readyCalls.length = 0;
      vi.advanceTimersByTime(1000);
      await flush();
      expect(decoding.readyCalls.map((call) => call.trim)).toEqual([true]);
      heard.report({ integratedLufs: -20, samplePeak: 0.1 });
      await flush();
      decoding.readyCalls.length = 0;
      vi.advanceTimersByTime(1000);
      await flush();
      expect(decoding.readyCalls.map((call) => call.trim)).toEqual([true]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the measure of a mix that reads many windows', () => {
  /** A media sound with a window a second of the video. */
  const windowPerSecond = (from: number, to: number): number[] =>
    Array.from(
      { length: Math.max(0, Math.ceil(to / 1000) - Math.floor(from / 1000)) },
      (_, k) => Math.floor(from / 1000) + k,
    );

  async function started(seconds: number) {
    reset();
    decoding.durationMs = seconds * 1000;
    decoding.sparse = { key: 'ord://asset/x', needed: [], at: windowPerSecond };
    const set = setUp({ normalize: -14 });
    const refreshed = measureOnce(set.mix);
    await refreshed;
    return set;
  }

  /** The numbers of the windows a stretch brings. */
  const windowsOf = (chunk: MeasureChunk): number[] =>
    chunk.sounds.flatMap((sound) => sound.windows.map(([window]) => window));

  it('measures it a stretch of about six windows at a time, each held until the worker has it', async () => {
    const gate = deferred();
    reset();
    decoding.durationMs = 20_000;
    decoding.sparse = { key: 'ord://asset/x', needed: [], at: windowPerSecond };
    const { mix, chunks, gates, measured } = setUp({ normalize: -14 });
    gates.push(gate.promise.then(() => undefined));
    await measureOnce(mix);
    await flush();
    // One measure, whose first stretch is under way: the next is not given before it is mixed.
    expect(measured).toHaveLength(1);
    expect(chunks).toHaveLength(1);
    expect(windowsOf(chunks[0]!.chunk)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(chunks[0]!.chunk.until).toBe(6 * 48_000);
    // The worker has its copies of the first stretch's windows, so the page lets them go; it holds
    // those of the next stretch, which it read while the worker mixes this one.
    expect(decoding.sparse.sound!.held()).toEqual([6, 7, 8, 9, 10, 11]);
    gate.resolve();
    await until(() => chunks.length === 4);
    expect(chunks.map((entry) => windowsOf(entry.chunk))).toEqual([
      [0, 1, 2, 3, 4, 5],
      [6, 7, 8, 9, 10, 11],
      [12, 13, 14, 15, 16, 17],
      [18, 19],
    ]);
    expect(chunks.map((entry) => entry.chunk.until)).toEqual([
      6 * 48_000,
      12 * 48_000,
      18 * 48_000,
      Number.POSITIVE_INFINITY,
    ]);
    expect(new Set(chunks.map((entry) => entry.id))).toEqual(new Set([1]));
    // Nothing but the last stretch is held when the worker has all: and that is let go of.
    await flush();
    expect(decoding.sparse.sound!.held()).toEqual([]);
  });

  it('reads the next stretch while the worker measures the one before', async () => {
    const gate = deferred();
    reset();
    decoding.durationMs = 20_000;
    decoding.sparse = { key: 'ord://asset/x', needed: [], at: windowPerSecond };
    const { mix, chunks, gates } = setUp({ normalize: -14 });
    gates.push(gate.promise.then(() => undefined));
    await measureOnce(mix);
    await flush();
    // The worker is on the first stretch, and the windows of the second are read already.
    expect(chunks).toHaveLength(1);
    expect(decoding.readyCalls.map((call) => call.froms[0])).toEqual([0, 6000]);
    // Not the third: one stretch ahead at most.
    await flush();
    expect(decoding.readyCalls).toHaveLength(2);
    gate.resolve();
    await until(() => chunks.length === 4);
  });

  it('begins the measure at the video time the worker says, and measures no windows before it', async () => {
    reset();
    decoding.durationMs = 20_000;
    decoding.sparse = { key: 'ord://asset/x', needed: [], at: windowPerSecond };
    const set = setUp({ normalize: -14 });
    set.heard.startMs = 8000;
    await measureOnce(set.mix);
    await flush();
    expect(windowsOf(set.chunks[0]!.chunk)).toEqual([8, 9, 10, 11, 12, 13]);
    expect(decoding.readyCalls[0]!.froms[0]).toBe(8000);
  });

  it('lets go of the windows of the stretch before when it gives the next, keeping those the two share', async () => {
    const gate = deferred();
    reset();
    decoding.durationMs = 10_000;
    // Each second reads the window of the second before it too: stretches share a window.
    decoding.sparse = {
      key: 'ord://asset/x',
      needed: [],
      at: (from, to) => windowPerSecond(Math.max(0, from - 1000), to),
    };
    const { mix, chunks, gates } = setUp({ normalize: -14 });
    gates.push(
      Promise.resolve(undefined),
      gate.promise.then(() => undefined),
    );
    await measureOnce(mix);
    await until(() => chunks.length === 2);
    const second = windowsOf(chunks[1]!.chunk);
    // The page holds just what the stretch under way reads.
    expect(decoding.sparse.sound!.held().sort((a, b) => a - b)).toEqual(
      [...second].sort((a, b) => a - b),
    );
    expect(second.length).toBeGreaterThan(0);
    gate.resolve();
  });

  it('gives every sound that is read by windows with each stretch, even one that reads none in it', async () => {
    const { chunks } = await (async () => {
      reset();
      decoding.durationMs = 20_000;
      decoding.sparse = {
        key: 'ord://asset/x',
        needed: [],
        at: (from) => (from < 10_000 ? [0] : []),
      };
      const set = setUp({ normalize: -14 });
      await measureOnce(set.mix);
      return set;
    })();
    await flush();
    expect(chunks.length).toBeGreaterThan(0);
    for (const { chunk } of chunks) {
      expect(chunk.sounds.map((sound) => sound.key)).toEqual(['ord://asset/x']);
      expect(chunk.sounds[0]).toMatchObject({
        sampleRate: 48_000,
        frames: 1_000_000,
        channelCount: 1,
      });
    }
  });

  it('stops giving stretches when the worker does not go on with the measure', async () => {
    reset();
    decoding.durationMs = 30_000;
    decoding.sparse = { key: 'ord://asset/x', needed: [], at: windowPerSecond };
    const { mix, chunks, gates } = setUp({ normalize: -14 });
    // The measure was given up for a newer one: the worker says it does not go on.
    gates.push(Promise.resolve(false));
    await measureOnce(mix);
    await flush();
    expect(chunks).toHaveLength(1);
    // The windows of the stretch it did not go on with are let go of.
    expect(decoding.sparse.sound!.held()).toEqual([]);
  });

  it('gives a mix of many windows over a long video as many stretches, none of them over the limit', async () => {
    const set = await started(600);
    await flush();
    for (let turn = 0; turn < 200 && set.chunks.length < 100; turn++) await flush();
    await until(() => set.chunks.length === 100);
    expect(
      Math.max(...set.chunks.map((entry) => windowsOf(entry.chunk).length)),
    ).toBeLessThanOrEqual(6);
  });

  it('fails the measure when a window cannot be read, and measures again with the next mixing', async () => {
    reset();
    decoding.durationMs = 20_000;
    decoding.sparse = { key: 'ord://asset/x', needed: [], at: windowPerSecond };
    const gate = deferred();
    const { mix, chunks, measured, status, gates } = setUp({ normalize: -14 });
    gates.push(gate.promise.then(() => true));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await measureOnce(mix);
      await until(() => chunks.length === 1);
      // The next stretch cannot be read.
      decoding.readFails = 'A window could not be read.';
      gate.resolve();
      await until(() => status.reading.state === 'failed');
      // The worker is told to give the measure up, and the page asks again the next time.
      expect(measured.at(-1)).toBeNull();
      decoding.readFails = null;
      await measureOnce(mix);
      expect(measured.filter((plan) => plan !== null)).toHaveLength(2);
    } finally {
      error.mockRestore();
    }
  });
});

/** The measure the worker answers with: -20 LUFS, a peak far below the ceiling. */
const MEASURE: LoudnessMeasurement = { integratedLufs: -20, samplePeak: 0.1 };

/** Mixes once from the start so that the song and the samples are decoded and the measure begins. */
async function measureOnce(
  mix: PreviewMix,
  answer: LoudnessMeasurement | null = MEASURE,
  heard?: { report: (result: LoudnessMeasurement | null) => void },
): Promise<void> {
  let done = false;
  const refreshed = mix.refreshLoudness().finally(() => {
    done = true;
  });
  // The files are asked for once the key is worked out; a mix that has them already asks for none.
  const driver = (async () => {
    while (!done) {
      for (const [url, resolve] of [...decoding.waiting]) {
        resolve(pcm());
        decoding.waiting.delete(url);
      }
      await flush();
    }
  })();
  await refreshed;
  await driver;
  await flush();
  if (heard !== undefined) {
    heard.report(answer);
    await flush();
  }
}

describe('when the loudness is measured', () => {
  it('measures a project once however often it is mixed, and again when what it sounds like changed', async () => {
    reset();
    const { mix, measured, current, project } = setUp({ normalize: -14 });
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    expect(measured).toHaveLength(1);
    // The same time line and layout in a project made anew (as the page makes it each time).
    current.project = { ...project, offline: new Set(), solo: new Set(['track']) };
    await mix.begin(500, 'seek', null);
    await mix.begin(900, 'splice', null);
    await flush();
    expect(measured).toHaveLength(1);
    // Another time line that sounds different.
    decoding.tag = 'b';
    current.project = { ...project, timeline: newTimeline(defaultLayout()) };
    await mix.begin(900, 'splice', null);
    await flush();
    expect(measured).toHaveLength(2);
  });

  it('does not measure again for an edit that leaves what the mix sounds like alone', async () => {
    reset();
    const { mix, measured, current, project, heard } = setUp({ normalize: -14 });
    await measureOnce(mix, MEASURE, heard);
    expect(measured).toHaveLength(1);
    // A picture moved: another time line, the same sound.
    current.project = { ...project, timeline: newTimeline(defaultLayout()) };
    await mix.refreshLoudness();
    await flush();
    expect(measured).toHaveLength(1);
  });

  it('measures again when a file the mix plays from changed under the same URL', async () => {
    reset();
    bytes.files.set('song', 'music');
    bytes.files.set('hit', 'click');
    // What is measured is kept across the preview hosts of a project, as the project file keeps it.
    const memory: LoudnessMemory = {
      cache: new LoudnessCache(),
      provisional: null,
      keep: () => {},
    };
    const first = setUp({ normalize: -14, memory });
    await measureOnce(first.mix, MEASURE, first.heard);
    expect(first.measured).toHaveLength(1);
    // The project is opened again with the files as they were: the same plan, the same sound.
    const same = setUp({ normalize: -14, memory });
    await measureOnce(same.mix);
    expect(same.measured).toEqual([]);
    // The file under 'hit' changed: the plan is the same, the sound is not.
    bytes.files.set('hit', 'a louder click');
    const changed = setUp({ normalize: -14, memory });
    await measureOnce(changed.mix);
    expect(changed.measured).toHaveLength(1);
  });

  it('keeps saying what it measured while an edit of the picture is looked at, not Measuring…', async () => {
    reset();
    const { mix, current, project, heard, status } = setUp({ normalize: -14 });
    await measureOnce(mix, MEASURE, heard);
    const seen: string[] = [];
    status.subscribe(() => seen.push(status.reading.state));
    current.project = { ...project, timeline: newTimeline(defaultLayout()) };
    await mix.refreshLoudness();
    await flush();
    expect(seen).not.toContain('measuring');
    expect(status.reading.state).toBe('measured');
  });

  it('does not measure a sound again when the mix goes back to it (undo), and keeps the gain of each', async () => {
    reset();
    const { mix, measured, current, project, heard, gains } = setUp({ normalize: -14 });
    await measureOnce(mix, MEASURE, heard);
    decoding.tag = 'b';
    current.project = { ...project, timeline: newTimeline(defaultLayout()) };
    await measureOnce(mix, { integratedLufs: -26, samplePeak: 0.1 }, heard);
    expect(measured).toHaveLength(2);
    expect(gains.at(-1)).toBeCloseTo(
      normalizationGain({ integratedLufs: -26, samplePeak: 0.1 }, -14),
    );
    // Back to the first sound: its measure is still kept.
    decoding.tag = 'a';
    current.project = { ...project, timeline: newTimeline(defaultLayout()) };
    await mix.refreshLoudness();
    await flush();
    expect(measured).toHaveLength(2);
    expect(gains.at(-1)).toBeCloseTo(normalizationGain(MEASURE, -14));
  });

  it('holds eight sounds, so that a ninth makes the first be measured again', async () => {
    reset();
    const { mix, measured, current, project, heard } = setUp({ normalize: -14 });
    for (const tag of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']) {
      decoding.tag = tag;
      current.project = { ...project, timeline: newTimeline(defaultLayout()) };
      await measureOnce(mix, MEASURE, heard);
    }
    expect(measured).toHaveLength(9);
    decoding.tag = 'b';
    current.project = { ...project, timeline: newTimeline(defaultLayout()) };
    await mix.refreshLoudness();
    await flush();
    expect(measured).toHaveLength(9);
    decoding.tag = 'a';
    current.project = { ...project, timeline: newTimeline(defaultLayout()) };
    await measureOnce(mix);
    expect(measured).toHaveLength(10);
  });

  it('lets the measure under way go on when an edit leaves what the mix sounds like alone', async () => {
    reset();
    const { mix, measured, current, project, status, heard } = setUp({ normalize: -14 });
    await measureOnce(mix);
    expect(measured).toHaveLength(1);
    heard.progress(0.5);
    // A picture moved while the mix is being measured: another time line, the same sound.
    current.project = { ...project, timeline: newTimeline(defaultLayout()) };
    await mix.refreshLoudness();
    await flush();
    expect(measured).toHaveLength(1);
    expect(status.reading).toEqual({ state: 'measuring', progress: 0.5 });
    heard.report(MEASURE);
    expect(status.reading).toMatchObject({ state: 'measured', lufs: -20 });
  });

  it('sends the measure once when an edit that leaves the sound alone comes while its files are decoded', async () => {
    reset();
    const { mix, measured, current, project, heard, status } = setUp({ normalize: -14 });
    // The whole mix has a sample no mixing has handed over: its measure waits for it to be decoded.
    decoding.plans.whole = ['hit', 'late'];
    const first = mix.refreshLoudness();
    await until(() => decoding.waiting.has('late'));
    // An edit of the picture: another time line, the same sound; its refresh finds the same key.
    current.project = { ...project, timeline: newTimeline(defaultLayout()) };
    const second = mix.refreshLoudness();
    await flush();
    await decoded('song', 'hit', 'late');
    await Promise.all([first, second]);
    await flush();
    expect(measured).toHaveLength(1);
    expect(status.reading).toEqual({ state: 'measuring', progress: null });
    heard.report(MEASURE);
    expect(status.reading).toMatchObject({ state: 'measured', lufs: -20 });
    // "Analyze now" is not held up by a measure that was never sent.
    await mix.analyze();
    await flush();
    expect(measured).toHaveLength(2);
  });

  it('keeps the answer for the mix it measured, not for the one that came while it was under way', async () => {
    reset();
    const kept: { key: string; measure: LoudnessMeasurement }[] = [];
    const memory: LoudnessMemory = {
      cache: new LoudnessCache(),
      provisional: null,
      keep: (key, measure) => kept.push({ key, measure }),
    };
    const { mix, measured, current, project, heard, status, gains } = setUp({
      normalize: -14,
      memory,
    });
    await measureOnce(mix);
    expect(measured).toHaveLength(1);
    const firstAsked = heard.asked.id;
    // The sound changes (another sample too, which has to be decoded before its measure is sent).
    decoding.tag = 'b';
    decoding.plans.whole = ['hit', 'late'];
    current.project = { ...project, timeline: newTimeline(defaultLayout()) };
    const second = mix.refreshLoudness();
    await until(() => decoding.waiting.has('late'));
    // The answer for the first mix arrives now.
    heard.report({ integratedLufs: -30, samplePeak: 0.1 }, firstAsked);
    expect(kept).toEqual([]);
    expect(gains.at(-1)).not.toBeCloseTo(10 ** (16 / 20));
    await decoded('late');
    await second;
    await flush();
    expect(measured).toHaveLength(2);
    // The answer for the second is the one that is kept, under the key of the second mix.
    heard.report(MEASURE);
    expect(kept).toHaveLength(1);
    expect(kept[0]!.measure).toEqual(MEASURE);
    expect(status.reading).toMatchObject({ state: 'measured', lufs: -20 });
    // Going back to the first mix finds its own measure in the cache, not the other's.
    decoding.tag = 'a';
    decoding.plans.whole = ['hit'];
    current.project = { ...project, timeline: newTimeline(defaultLayout()) };
    await mix.refreshLoudness();
    await flush();
    expect(status.reading).toMatchObject({ state: 'measured', lufs: -30 });
  });

  it('works the gain out again at once for a new target, without a measure', async () => {
    reset();
    const { mix, measured, current, project, heard, gains, status } = setUp({ normalize: -14 });
    await measureOnce(mix, MEASURE, heard);
    expect(gains.at(-1)).toBeCloseTo(10 ** (6 / 20));
    current.project = { ...project, normalize: -23 };
    mix.targetChanged();
    expect(gains.at(-1)).toBeCloseTo(10 ** (-3 / 20));
    expect(status.reading).toMatchObject({ state: 'measured', lufs: -20 });
    expect(measured).toHaveLength(1);
    // The slow path after the project rests has nothing more to do.
    await mix.refreshLoudness();
    await flush();
    expect(measured).toHaveLength(1);
  });

  it('needs no measure to switch the normalisation off and on again', async () => {
    reset();
    const { mix, measured, current, project, heard, gains, status } = setUp({ normalize: -14 });
    await measureOnce(mix, MEASURE, heard);
    current.project = { ...project, normalize: null };
    await mix.refreshLoudness();
    expect(gains.at(-1)).toBe(1);
    expect(status.reading).toEqual({ state: 'none' });
    current.project = { ...project, normalize: -14 };
    mix.targetChanged();
    expect(gains.at(-1)).toBeCloseTo(10 ** (6 / 20));
    await mix.refreshLoudness();
    await flush();
    expect(measured).toHaveLength(1);
  });

  it('brings the sound to the target from the song’s guess until the whole mix is measured', async () => {
    reset();
    const { mix, current, project, heard, gains, status } = setUp({ normalize: -14 });
    const refreshed = mix.refreshLoudness();
    // The mix is being measured once it asks for its files.
    await until(() => decoding.waiting.size > 0);
    // The worker has the song and tells what it sounds like on its own.
    heard.estimate({ integratedLufs: -18, samplePeak: 0.1 });
    expect(gains.at(-1)).toBeCloseTo(10 ** (4 / 20));
    expect(status.reading).toEqual({ state: 'measuring', progress: null });
    await decoded('song', 'hit');
    await refreshed;
    await flush();
    // The whole mix is quieter: the gain is corrected when it is known.
    heard.report({ integratedLufs: -22, samplePeak: 0.1 });
    expect(gains.at(-1)).toBeCloseTo(10 ** (8 / 20));
    expect(status.reading).toMatchObject({ state: 'measured', lufs: -22 });
    void current;
    void project;
  });

  it('tells how far the measure is, to the percent', async () => {
    reset();
    const { mix, status, heard } = setUp({ normalize: -14 });
    await measureOnce(mix);
    heard.progress(0.4);
    expect(status.reading).toEqual({ state: 'measuring', progress: 0.4 });
    const seen: unknown[] = [];
    status.subscribe(() => seen.push(status.reading));
    heard.progress(0.404);
    expect(seen).toEqual([]);
    heard.progress(0.5);
    expect(status.reading).toEqual({ state: 'measuring', progress: 0.5 });
  });

  it('keeps each measure for the project file, and does not measure a mix the file holds a measure of', async () => {
    reset();
    const kept: { key: string; measure: LoudnessMeasurement }[] = [];
    const memory: LoudnessMemory = {
      cache: new LoudnessCache(),
      provisional: null,
      keep: (key, measure) => kept.push({ key, measure }),
    };
    const first = setUp({ normalize: -14, memory });
    await measureOnce(first.mix, MEASURE, first.heard);
    expect(kept).toHaveLength(1);
    expect(kept[0]!.measure).toEqual(MEASURE);
    expect(typeof kept[0]!.key).toBe('string');
    // The project is opened again: its file's measure is in a new cache, and applies at once.
    reset();
    const reopened = setUp({
      normalize: -14,
      memory: {
        cache: Object.assign(new LoudnessCache(), {}),
        provisional: MEASURE,
        keep: () => {},
      },
    });
    reopened.mix.targetChanged();
    expect(reopened.gains.at(-1)).toBeCloseTo(10 ** (6 / 20));
    // The cache holds it by the key, so that the mix as it is needs no measure.
    const again = new LoudnessCache();
    again.set(kept[0]!.key, MEASURE);
    const third = setUp({
      normalize: -14,
      memory: { cache: again, provisional: MEASURE, keep: () => {} },
    });
    await measureOnce(third.mix);
    expect(third.measured).toEqual([]);
    expect(third.status.reading).toMatchObject({ state: 'measured', lufs: -20 });
  });

  it('measures the project again after a measure that failed', async () => {
    reset();
    const { mix, measured } = setUp({ normalize: -14 });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    decoding.failWhole = true;
    const first = mix.begin(100, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    expect(errors).toHaveBeenCalledTimes(1);
    expect(measured).toHaveLength(0);
    decoding.failWhole = false;
    await mix.begin(200, 'seek', null);
    await flush();
    expect(measured).toHaveLength(1);
    errors.mockRestore();
  });
});

/** The project of `setUp` with a clip of a media file on its first audio track (`muted`, `disabled`: how it is). */
function withMediaClip(
  current: { project: MixProject },
  how: { muted?: boolean; disabled?: boolean } = {},
): void {
  const { timeline } = current.project;
  const [first, ...rest] = timeline.audio;
  const clip = { id: 'media-1', kind: 'media', disabled: how.disabled === true } as never;
  current.project = {
    ...current.project,
    timeline: {
      ...timeline,
      audio: [{ ...first!, muted: how.muted === true, clips: [clip] }, ...rest],
    },
  };
}

describe('when play can start: the gain is known', () => {
  const GUESS: LoudnessMeasurement = { integratedLufs: -18, samplePeak: 0.1 };

  it('is when the song’s guess is there, for a mix of the song and the play’s sounds', async () => {
    reset();
    const { mix, heard } = setUp({ normalize: -14 });
    expect(mix.gainKnown).toBe(false);
    const refreshed = mix.refreshLoudness();
    await until(() => decoding.waiting.size > 0);
    expect(mix.gainKnown).toBe(false);
    heard.estimate(GUESS);
    expect(mix.gainKnown).toBe(true);
    await decoded('song', 'hit');
    await refreshed;
  });

  it('is when the mix is not normalised', () => {
    reset();
    expect(setUp({ normalize: null }).mix.gainKnown).toBe(true);
  });

  it('is when the mix worker fails, and stays so for the next project', async () => {
    reset();
    const { mix, heard, current, project } = setUp({ normalize: -14 });
    expect(mix.gainKnown).toBe(false);
    heard.fail(new Error('the worker died'));
    expect(mix.gainKnown).toBe(true);
    current.project = { ...project, timeline: newTimeline(defaultLayout()) };
    expect(mix.gainKnown).toBe(true);
  });

  it('is only once the mix is measured as it is, when a media file sounds in it: not for the guess', async () => {
    reset();
    const { mix, heard, current } = setUp({ normalize: -14 });
    withMediaClip(current);
    const refreshed = mix.refreshLoudness();
    await until(() => decoding.waiting.size > 0);
    heard.estimate(GUESS);
    expect(mix.gainKnown).toBe(false);
    await decoded('song', 'hit');
    await refreshed;
    await flush();
    expect(mix.gainKnown).toBe(false);
    heard.report({ integratedLufs: -22, samplePeak: 0.1 });
    expect(mix.gainKnown).toBe(true);
    // An edit is another project until its claim is keyed: nothing is known for it yet.
    current.project = { ...current.project, timeline: { ...current.project.timeline } };
    expect(mix.gainKnown).toBe(false);
  });

  it('does not count a media clip that is not heard: on a muted track, or switched off', async () => {
    for (const how of [{ muted: true }, { disabled: true }]) {
      reset();
      const { mix, heard, current } = setUp({ normalize: -14 });
      withMediaClip(current, how);
      const refreshed = mix.refreshLoudness();
      await until(() => decoding.waiting.size > 0);
      heard.estimate(GUESS);
      expect(mix.gainKnown).toBe(true);
      await decoded('song', 'hit');
      await refreshed;
    }
  });
});

describe('the loudness reading', () => {
  it('measures without a mixing, shows Measuring until the worker answers, then the result', async () => {
    reset();
    const { mix, measured, status, heard } = setUp({ normalize: -14 });
    expect(status.reading).toEqual({ state: 'none' });
    const refreshed = mix.refreshLoudness();
    await decoded('song', 'hit');
    await refreshed;
    await flush();
    expect(measured).toHaveLength(1);
    expect(status.reading).toEqual({ state: 'measuring', progress: null });
    heard.report({ integratedLufs: -17.3, samplePeak: 0.1 });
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
    await decoded('song', 'hit');
    await first;
    await flush();
    heard.report({ integratedLufs: -20, samplePeak: 0.1 });
    // The project did not change: nothing is measured again unless it is asked for.
    await mix.refreshLoudness();
    await flush();
    expect(measured).toHaveLength(1);
    expect(status.reading.state).toBe('measured');
    await mix.analyze();
    await flush();
    expect(measured).toHaveLength(2);
    expect(status.reading).toEqual({ state: 'measuring', progress: null });
  });

  it('shows nothing, and measures nothing, while the mix is not normalised', async () => {
    reset();
    const { mix, measured, status, gains } = setUp({ normalize: null });
    await mix.refreshLoudness();
    await flush();
    expect(status.reading).toEqual({ state: 'none' });
    expect(measured).toEqual([]);
    expect(gains.at(-1) ?? 1).toBe(1);
  });

  it('reads a measure the worker could not make as a failure', async () => {
    reset();
    const { mix, status, heard } = setUp({ normalize: -14 });
    await measureOnce(mix);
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
    // Nothing is measured, and the worker has nothing to give up.
    expect(measured).toEqual([]);
  });

  it('measures the newer project when an older refresh is still decoding the clips’ sounds', async () => {
    reset();
    const { mix, measured, current, project } = setUp({ normalize: -14 });
    const slow = deferred();
    decoding.mediaWaits.push(slow.promise);
    const older = mix.refreshLoudness();
    await flush();
    // An edit: another time line, whose refresh is quick and finishes first.
    const newer = { ...project, timeline: newTimeline(defaultLayout()) };
    current.project = newer;
    const newerRefresh = mix.refreshLoudness();
    await decoded('song', 'hit');
    await newerRefresh;
    await flush();
    expect(measured).toHaveLength(1);
    // The older one is done decoding now: it has nothing to say any more.
    slow.resolve();
    await older;
    await flush();
    expect(measured).toHaveLength(1);
  });

  it('leaves the reading alone once the mix is given up, whatever it still has under way', async () => {
    reset();
    const { mix, status, heard, measured } = setUp({ normalize: -14 });
    const slow = deferred();
    decoding.mediaWaits.push(slow.promise);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const refresh = mix.refreshLoudness();
    await flush();
    expect(status.reading).toEqual({ state: 'measuring', progress: null });
    // The host is replaced: the new one starts from nothing.
    mix.dispose();
    status.set({ state: 'none' });
    slow.reject(new Error('the file is gone'));
    await expect(refresh).rejects.toThrow('the file is gone');
    expect(status.reading).toEqual({ state: 'none' });
    // What the worker finds later, and a refresh asked for now, do not touch it either.
    heard.report({ integratedLufs: -20, samplePeak: 0.1 });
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
    await flush();
    first.mix.dispose();
    slow.resolve();
    await flush();
    // It asked for nothing more: the worker it would have measured with is gone.
    expect(decoding.asked).toEqual([]);
    await refresh;
    expect(first.measured).toEqual([]);
    expect(first.added).toEqual([]);

    // Still decoding the song and the samples of the whole mix.
    const second = setUp({ normalize: -14 });
    const analysis = second.mix.analyze();
    await until(() => decoding.waiting.size > 0);
    second.mix.dispose();
    decoding.waiting.get('song')!(pcm());
    decoding.waiting.get('hit')!(pcm());
    await Promise.race([analysis, flush()]);
    await flush();
    expect(second.measured).toEqual([]);
    expect(second.added).toEqual([]);

    // A mixing that was decoding when the host went.
    reset();
    const third = setUp({ normalize: -14 });
    const mixing = third.mix.begin(0, 'seek', null);
    await flush();
    third.mix.dispose();
    decoding.waiting.get('song')!(pcm());
    decoding.waiting.get('hit')!(pcm());
    await Promise.race([mixing, flush()]);
    await flush();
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
    await flush();
    mix.dispose();
    slow.resolve();
    await flush();
    expect(decoding.asked).toEqual([]);
    await mixing;
    expect(begun).toEqual([]);
    expect(added).toEqual([]);
  });
});
