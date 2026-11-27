/**
 * The mix worker passes the loudness normalisation's gain on to the worklet with the mixing it
 * has begun, so that a gain that follows an edit is applied where the edited sound is heard.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MixPlan } from '../src/export/audio/mix-types.ts';
import type { ToStream, ToWorker } from '../src/studio/preview/audio-protocol.ts';

const sentToStream: ToStream[] = [];
let send!: (message: ToWorker) => void;

beforeAll(async () => {
  // The worker's module talks to its global scope and starts a timer when it is loaded.
  vi.stubGlobal('self', { postMessage: () => {}, onmessage: null });
  const realInterval = globalThis.setInterval;
  vi.stubGlobal('setInterval', () => 0);
  await import('../src/studio/preview/mix-worker.ts');
  vi.stubGlobal('setInterval', realInterval);
  const scope = globalThis.self as unknown as { onmessage: (event: { data: ToWorker }) => void };
  send = (message) => scope.onmessage({ data: message });
  const port = { postMessage: (message: ToStream) => sentToStream.push(message), onmessage: null };
  send({ type: 'link', port: port as unknown as MessagePort });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

const EMPTY: MixPlan = { durationMs: 1000, music: [], sounds: [], media: [] };

describe('the mix worker’s gain for the worklet', () => {
  it('passes the gain on with the project it was measured for, whichever mixing it is on', () => {
    send({ type: 'gain', gain: 2, normalizing: true, mix: null, measured: true });
    expect(sentToStream.at(-1)).toEqual({
      type: 'gain',
      gain: 2,
      normalizing: true,
      mix: null,
      measured: true,
    });
    send({
      type: 'begin',
      start: { gen: 8, mix: 3, mode: 'splice', first: { plan: EMPTY, fromFrame: 0 }, loop: null },
    });
    send({ type: 'gain', gain: 0.5, normalizing: true, mix: 2, measured: false });
    expect(sentToStream.at(-1)).toEqual({
      type: 'gain',
      gain: 0.5,
      normalizing: true,
      mix: 2,
      measured: false,
    });
  });
});
