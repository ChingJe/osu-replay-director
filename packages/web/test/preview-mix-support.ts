/**
 * What the tests of the preview mix share: a `PreviewMix` on a fake sound worker (`setUp`), the
 * helpers that wait for what it does without timers, and the measure the worker answers with.
 * The replaced modules and their state are in `preview-mix-mocks.ts`.
 */
import { expect } from 'vitest';
import { PerPlay } from '@ord/core/edit';
import type { Pcm } from '../src/export/audio/mix-types.ts';
import type { MeasureChunk } from '../src/studio/preview/audio-protocol.ts';
import type { FeedStart } from '../src/studio/preview/mix-feeder.ts';
import type { LoudnessMeasurement } from '../src/export/audio/loudness.ts';
import { PreviewMix } from '../src/studio/preview/preview-mix.ts';
import type { LoudnessMemory } from '../src/studio/preview/loudness-memory.ts';
import type { MixPlays, MixProject } from '../src/studio/preview/preview-mix.ts';
import { LoudnessStatus } from '../src/studio/preview/loudness-status.ts';
import { bytes, decoding } from './preview-mix-mocks.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

/** A promise that is settled from outside. */
export function deferred(): {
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

export const pcm = (): Pcm => ({ sampleRate: 48_000, channels: [new Float32Array(10)] });

export function setUp(
  options: {
    normalize?: number | null;
    memory?: LoudnessMemory;
    onProblem?: (message: string) => void;
    plays?: MixPlays['plays'];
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
  /** The sounds the worker was told to forget. */
  const forgotten: string[] = [];
  const measured: unknown[] = [];
  const chunks: { id: number; chunk: MeasureChunk }[] = [];
  /** What the worker's answer to each stretch waits for, in turn (none: it answers at once). */
  const gates: Promise<boolean | undefined>[] = [];
  const gains: number[] = [];
  /** Each gain with the project it was told for and whether it was measured for it. */
  const told: { gain: number; mix: number | null; measured: boolean }[] = [];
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
    setNormalization: (
      gain: number,
      _normalizing: boolean,
      mix: number | null,
      measured: boolean,
    ) => {
      gains.push(gain);
      told.push({ gain, mix, measured });
    },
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
    forgetSound: (key: string) => forgotten.push(key),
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
    timeline: newTimeline(),
    facts: new PerPlay(FACTS),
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
      plays: options.plays ?? new PerPlay({ play: {} as never, events: [] }),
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
    forgotten,
    begun,
    measured,
    chunks,
    gates,
    current,
    project,
    status,
    heard,
    gains,
    told,
  };
}

/** The mixes the tests made: given up by the next `reset`, so that none goes on into another test. */
const made: PreviewMix[] = [];

export function reset(): void {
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
  decoding.readsBegun = 0;
  decoding.at = 0;
  decoding.closed = 0;
  decoding.problems = [];
  decoding.readFails = null;
  decoding.readGate = null;
  decoding.keyGate = null;
}

/** Lets everything the mix can do without being given a decoded file happen. */
export async function flush(): Promise<void> {
  for (let turn = 0; turn < 200; turn++) await Promise.resolve();
}

/** Waits, in microtasks (so also with faked timers), until `done` holds: what the mix does is asynchronous but not timed. */
export async function untilMicrotasks(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 2000 && !done(); turn++) await Promise.resolve();
  expect(done()).toBe(true);
}

/**
 * Waits for the mix to ask for the files `urls` (it works their key out first, which takes a
 * moment of its own), and gives it them decoded.
 */
export async function decoded(...urls: string[]): Promise<void> {
  await untilMicrotasks(() => urls.every((url) => decoding.waiting.has(url)));
  for (const url of urls) {
    decoding.waiting.get(url)!(pcm());
    decoding.waiting.delete(url);
  }
}

/** The measure the worker answers with: -20 LUFS, a peak far below the ceiling. */
export const MEASURE: LoudnessMeasurement = { integratedLufs: -20, samplePeak: 0.1 };

/** Mixes once from the start so that the song and the samples are decoded and the measure begins. */
export async function measureOnce(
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
