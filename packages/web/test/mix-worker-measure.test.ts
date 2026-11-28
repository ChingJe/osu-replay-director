/**
 * The mix worker measures the loudness of a mix a stretch at a time, from the windows the page
 * gives it: what it finds is what the whole mix measures, and a newer measure takes its place.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Level } from '@ord/core/edit';
import { measureLoudness } from '../src/export/audio/loudness.ts';
import type { LoudnessMeasurement } from '../src/export/audio/loudness.ts';
import { neededWindows } from '../src/export/audio/media-sources.ts';
import type { MixPlan } from '../src/export/audio/mix-types.ts';
import { mix } from '../src/export/audio/mixer.ts';
import { SparsePcm, WINDOW_FRAMES } from '../src/render/media/sparse-pcm.ts';
import type { MeasureChunk, ToPage, ToWorker } from '../src/studio/preview/audio-protocol.ts';
import { quietFor, until } from '../../../test-support/timing.ts';

const RATE = 48_000;
const KEY = 'ord://asset/video';
const LEVEL: Level = { constant: 0.5, curves: [] };

/** What the worker posted to the page, in order. */
const posted: ToPage[] = [];
let send!: (message: ToWorker) => void;

beforeAll(async () => {
  // The worker's module talks to its global scope and starts a timer when it is loaded.
  vi.stubGlobal('self', {
    postMessage: (message: ToPage) => posted.push(message),
    onmessage: null,
  });
  const realInterval = globalThis.setInterval;
  vi.stubGlobal('setInterval', () => 0);
  await import('../src/studio/preview/mix-worker.ts');
  vi.stubGlobal('setInterval', realInterval);
  const scope = globalThis.self as unknown as { onmessage: (event: { data: ToWorker }) => void };
  send = (message) => scope.onmessage({ data: message });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

/** A 44 s mono sound at 48 kHz that is loud in places: four windows long. */
function videoSound(): { channels: Float32Array[]; frames: number } {
  const frames = 44 * RATE;
  const data = new Float32Array(frames);
  let state = 7;
  for (let i = 0; i < frames; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const second = Math.floor(i / RATE);
    const loud = second % 7 < 3 ? 0.6 : 0.05;
    data[i] =
      loud * ((state / 4294967296) * 2 - 1) + 0.1 * Math.sin((2 * Math.PI * 220 * i) / RATE);
  }
  return { channels: [data], frames };
}

function planOf(): MixPlan {
  return {
    durationMs: 40_500,
    music: [],
    sounds: [],
    media: [
      { at: 0, duration: 25_000, sample: KEY, from: 1000, speed: 1, keepPitch: true, level: LEVEL },
      {
        at: 20_000,
        duration: 20_500,
        sample: KEY,
        from: 3000,
        speed: 1,
        keepPitch: true,
        period: 30_000,
        level: LEVEL,
      },
    ],
  };
}

/** The sound with every window held: what the mix reads when nothing is let go of. */
function wholeSound(sound: { channels: Float32Array[]; frames: number }): SparsePcm {
  const sparse = new SparsePcm(RATE, sound.frames, 1);
  for (let w = 0; w * WINDOW_FRAMES < sound.frames; w++) {
    sparse.set(w, [sound.channels[0]!.subarray(w * WINDOW_FRAMES, (w + 1) * WINDOW_FRAMES)]);
  }
  return sparse;
}

/** The stretch from video `from` to `to` (ms): the windows it reads, copied as the page does. */
function chunkOf(
  plan: MixPlan,
  sound: { channels: Float32Array[]; frames: number },
  from: number,
  to: number,
  last: boolean,
): MeasureChunk {
  const whole = wholeSound(sound);
  const windows = [...neededWindows(plan, KEY, whole, from, to)].map(
    (w) => [w, whole.get(w)!.map((channel) => channel.slice())] as const,
  );
  return {
    until: last ? Number.POSITIVE_INFINITY : Math.round((to * RATE) / 1000),
    sounds: [{ key: KEY, sampleRate: RATE, frames: sound.frames, channelCount: 1, windows }],
  };
}

/** Waits until the worker has posted a `type` message for measure `id`, and returns it. */
async function posting<T extends ToPage['type']>(
  type: T,
  id: number,
): Promise<Extract<ToPage, { type: T }>> {
  const find = () =>
    posted.find((message) => message.type === type && 'id' in message && message.id === id);
  await until(() => find() !== undefined, {
    intervalMs: 1,
    timeoutMs: 20_000,
    what: `a ${type} message for measure ${id}`,
  });
  const found = find()!;
  posted.splice(posted.indexOf(found), 1);
  return found as Extract<ToPage, { type: T }>;
}

/**
 * `plan` with its first file at a level of its own: the worker measures a mix that is like one it
 * measured before from where it differs, and these are all different from the first block.
 */
function distinct(plan: MixPlan, n: number): MixPlan {
  const media = plan.media.map((cue, i) =>
    i === 0 ? { ...cue, level: { constant: 0.5 - n / 10_000, curves: [] } } : cue,
  );
  return { ...plan, media };
}

/**
 * Feeds measure `id` of `plan` in stretches of `seconds`, from where the worker says it begins,
 * and returns what it found.
 */
async function measuredInStretches(
  id: number,
  plan: MixPlan,
  sound: { channels: Float32Array[]; frames: number },
  seconds: number,
): Promise<{ result: LoudnessMeasurement | null; stretches: number; fromMs: number }> {
  send({ type: 'measure', id, plan, sources: [] });
  const { fromMs } = await posting('started', id);
  let stretches = 0;
  for (let from = fromMs; ; from += seconds * 1000) {
    const to = Math.min(plan.durationMs, from + seconds * 1000);
    const last = to >= plan.durationMs;
    send({ type: 'measureChunk', id, chunk: chunkOf(plan, sound, from, to, last) });
    stretches++;
    if (last) break;
    await posting('measured', id);
  }
  const answer = await posting('loudness', id);
  return { result: answer.result, stretches, fromMs };
}

describe('the worker measuring the loudness a stretch at a time', () => {
  const sound = videoSound();
  const plan = planOf();

  it('finds what the whole mix measures, whatever the stretches are', async () => {
    for (const seconds of [4, 10, 13, 100]) {
      const variant = distinct(plan, seconds);
      const whole = await mix(variant, {
        music: null,
        samples: new Map([[KEY, wholeSound(sound)]]),
      });
      const expected = measureLoudness(whole);
      expect(Number.isFinite(expected.integratedLufs)).toBe(true);
      const found = await measuredInStretches(seconds, variant, sound, seconds);
      expect(found.fromMs).toBe(0);
      expect(found.result).toEqual(expected);
      expect(found.stretches).toBe(Math.ceil(plan.durationMs / 1000 / seconds));
    }
  });

  it('tells how far it is as it goes, to the end', async () => {
    posted.length = 0;
    await measuredInStretches(50, distinct(plan, 50), sound, 10);
    const fractions = posted
      .filter((message) => message.type === 'progress')
      .map((message) => message.fraction);
    expect(fractions.length).toBeGreaterThan(30);
    expect(fractions.at(-1)).toBe(1);
  });

  it('says nothing of a measure that a newer one took the place of', async () => {
    posted.length = 0;
    send({ type: 'measure', id: 60, plan: distinct(plan, 60), sources: [] });
    send({ type: 'measureChunk', id: 60, chunk: chunkOf(plan, sound, 0, 10_000, false) });
    await posting('measured', 60);
    // A newer measure comes while the older one waits for its next stretch.
    const found = await measuredInStretches(61, distinct(plan, 61), sound, 20);
    expect(found.result).not.toBeNull();
    // The older one's next stretch is not mixed, and nothing of it is told.
    posted.length = 0;
    send({ type: 'measureChunk', id: 60, chunk: chunkOf(plan, sound, 10_000, 20_000, false) });
    // Nothing of the replaced measure may be said.
    await quietFor(50);
    expect(posted.filter((message) => 'id' in message && message.id === 60)).toEqual([]);
  });

  it('gives a measure up when it is told to measure nothing', async () => {
    posted.length = 0;
    send({ type: 'measure', id: 70, plan: distinct(plan, 70), sources: [] });
    send({ type: 'measureChunk', id: 70, chunk: chunkOf(plan, sound, 0, 10_000, false) });
    await posting('measured', 70);
    send({ type: 'measure', id: 71, plan: null, sources: [] });
    posted.length = 0;
    send({ type: 'measureChunk', id: 70, chunk: chunkOf(plan, sound, 10_000, 40_500, true) });
    // Nothing of the given-up measure may be said.
    await quietFor(50);
    expect(posted.filter((message) => 'id' in message && message.id === 70)).toEqual([]);
  });

  it('measures a mix like one it measured before from where it differs, and finds the same', async () => {
    const first = distinct(plan, 80);
    await measuredInStretches(80, first, sound, 100);
    // The second file is played from 4 s later: the mix is the same until 20 s.
    const media = first.media.map((cue, i) => (i === 1 ? { ...cue, from: cue.from + 4000 } : cue));
    const changed = { ...first, media };
    const found = await measuredInStretches(81, changed, sound, 7);
    const whole = await mix(changed, { music: null, samples: new Map([[KEY, wholeSound(sound)]]) });
    expect(found.result).toEqual(measureLoudness(whole));
    expect(found.fromMs).toBeGreaterThanOrEqual(15_000);
    expect(found.fromMs).toBeLessThanOrEqual(20_000);
  });
});
