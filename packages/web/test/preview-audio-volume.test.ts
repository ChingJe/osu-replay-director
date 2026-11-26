/**
 * The listening volume of a new preview sound: it must be at its gain node before the sound can
 * reach the speakers, not after the page next calls `setVolume`. The audio context, the worklet
 * and the worker are fakes that record the gain when the graph is connected.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/studio/preview/preview-worklet.ts?worker&url', () => ({ default: 'worklet.js' }));

/** The value of the listening gain node when the graph was connected to it. */
const connectedAt: number[] = [];

class FakeWorker {
  onmessage: unknown = null;
  onerror: unknown = null;
  postMessage(): void {}
  terminate(): void {}
}

class FakeNode {
  readonly port = { postMessage: () => {}, onmessage: null as unknown };
  connect(target: { gain?: { value: number } }): { connect: () => void } {
    connectedAt.push(target.gain?.value ?? Number.NaN);
    return { connect: () => {} };
  }
  disconnect(): void {}
}

class FakeContext {
  state = 'running';
  currentTime = 0;
  baseLatency = 0;
  outputLatency = 0;
  destination = {};
  readonly audioWorklet = { addModule: async () => {} };
  createGain(): { gain: { value: number } } {
    // A gain node starts at 1, as a real one does.
    return { gain: { value: 1 } };
  }
  async close(): Promise<void> {}
}

beforeEach(() => {
  connectedAt.length = 0;
  vi.stubGlobal('__ORD_TEST_HOOKS__', false);
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('AudioWorkletNode', FakeNode);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a new preview sound', () => {
  it('has the listening volume on its gain node before the sound reaches it', async () => {
    const { PreviewAudio } = await import('../src/studio/preview/preview-audio.ts');
    await PreviewAudio.create(0.22);
    expect(connectedAt).toEqual([0.22]);
  });
});
