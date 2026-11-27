/**
 * The mix worker holds exactly the windows of a media sound the page sends and has not told it to
 * let go of, and forgets a whole sound when told to: what it mixes from shows it.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Level } from '@ord/core/edit';
import type { MixPlan } from '../src/export/audio/mix-types.ts';
import { WINDOW_FRAMES } from '../src/render/media/sparse-pcm.ts';
import type { ToPage, ToStream, ToWorker } from '../src/studio/preview/audio-protocol.ts';

const KEY = 'ord://asset/video';
const LEVEL: Level = { constant: 1, curves: [] };
/** Window 0 and 1 of the sound hold these constant samples. */
const FRAMES = 3 * WINDOW_FRAMES;

const chunks: Float32Array[] = [];
let send!: (message: ToWorker) => void;

beforeAll(async () => {
  vi.stubGlobal('self', { postMessage: (_message: ToPage) => {}, onmessage: null });
  const realInterval = globalThis.setInterval;
  vi.stubGlobal('setInterval', () => 0);
  await import('../src/studio/preview/mix-worker.ts');
  vi.stubGlobal('setInterval', realInterval);
  const scope = globalThis.self as unknown as { onmessage: (event: { data: ToWorker }) => void };
  send = (message) => scope.onmessage({ data: message });
  // The port the worker sends the mixed sound over: what it mixes is kept.
  const port = {
    postMessage: (message: ToStream) => {
      if (message.type === 'chunk') chunks.push(message.left);
    },
    onmessage: null,
  };
  send({ type: 'link', port: port as unknown as MessagePort });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

/** A plan that plays the sound from its start for one second, at the level it is. */
const PLAN: MixPlan = {
  durationMs: 1000,
  music: [],
  sounds: [],
  media: [{ at: 0, duration: 1000, sample: KEY, from: 0, speed: 1, keepPitch: true, level: LEVEL }],
};

/** Tells the worker of windows `add` (each filled with 0.5) and `drop`, as the page does. */
function windows(add: number[], drop: number[] = []): void {
  send({
    type: 'windows',
    key: KEY,
    sampleRate: 48_000,
    frames: FRAMES,
    channelCount: 1,
    add: add.map((window) => [window, [new Float32Array(WINDOW_FRAMES).fill(0.5)]] as const),
    drop,
  });
}

/** What the worker mixes of the start of the sound: the peak of its first half second. */
function peak(): number {
  chunks.length = 0;
  send({
    type: 'begin',
    start: { gen: 1, mix: 1, mode: 'seek', first: { plan: PLAN, fromFrame: 0 }, loop: null },
  });
  const heard = chunks.reduce((most, chunk) => Math.max(most, ...chunk.map(Math.abs)), 0);
  return heard;
}

describe('what the mix worker holds of a media sound', () => {
  it('mixes the windows it was sent, and is silent over one it was told to let go of', () => {
    windows([0, 1]);
    expect(peak()).toBeGreaterThan(0.1);
    windows([], [0]);
    // The start of the sound is in the window let go of.
    expect(peak()).toBe(0);
    windows([0]);
    expect(peak()).toBeGreaterThan(0.1);
  });

  it('forgets the whole sound when told to, so that announcing it again finds no window', () => {
    windows([0, 1]);
    expect(peak()).toBeGreaterThan(0.1);
    send({ type: 'forget', key: KEY });
    // The page tells of the sound again (a window-less announcement): what it held is gone.
    windows([]);
    expect(peak()).toBe(0);
  });
});
