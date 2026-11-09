/**
 * What the page does with the mix worker's answers to a loudness measure: only the answer to the
 * latest measure counts. The audio context, the worklet and the worker are fakes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MixPlan } from '../src/export/audio/mix-types.ts';
import type { LoudnessResult } from '../src/studio/preview/loudness-status.ts';

vi.mock('../src/studio/preview/preview-worklet.ts?worker&url', () => ({ default: 'worklet.js' }));

const workers: FakeWorker[] = [];

class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  readonly sent: { type: string; id?: number }[] = [];
  constructor() {
    workers.push(this);
  }
  postMessage(message: { type: string; id?: number }): void {
    this.sent.push(message);
  }
  terminate(): void {}
  /** The worker answering the page. */
  say(message: unknown): void {
    this.onmessage?.({ data: message });
  }
}

class FakeNode {
  readonly port = { postMessage: () => {}, onmessage: null as unknown };
  connect(): { connect: () => void } {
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
  createGain(): { gain: { value: number }; connect: () => void } {
    return { gain: { value: 1 }, connect: () => {} };
  }
  async resume(): Promise<void> {}
  async suspend(): Promise<void> {}
  async close(): Promise<void> {}
}

beforeEach(() => {
  workers.length = 0;
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('AudioWorkletNode', FakeNode);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const plan = {} as MixPlan;

describe('the preview sound’s loudness answers', () => {
  it('passes on the answer to the latest measure and drops the answer to an older one', async () => {
    const { PreviewAudio } = await import('../src/studio/preview/preview-audio.ts');
    const sound = await PreviewAudio.create();
    const heard: (LoudnessResult | null)[] = [];
    sound.onLoudness((result) => heard.push(result));
    sound.measure(plan, -14);
    sound.measure(plan, -16);
    const worker = workers[0]!;
    const ids = worker.sent.filter((message) => message.type === 'measure').map((m) => m.id!);
    expect(ids).toHaveLength(2);
    expect(ids[1]).not.toBe(ids[0]);
    // The older measure's answer arrives late: it says nothing of the project now.
    worker.say({ type: 'loudness', id: ids[0], result: { lufs: -30, gain: 4 } });
    expect(heard).toEqual([]);
    worker.say({ type: 'loudness', id: ids[1], result: { lufs: -20, gain: 2 } });
    expect(heard).toEqual([{ lufs: -20, gain: 2 }]);
    // A measure that failed answers null.
    sound.measure(plan, -14);
    const latest = worker.sent.filter((message) => message.type === 'measure').at(-1)!.id!;
    worker.say({ type: 'loudness', id: latest, result: null });
    expect(heard.at(-1)).toBeNull();
    sound.dispose();
  });

  it('does not take the worker’s peaks for an answer', async () => {
    const { PreviewAudio } = await import('../src/studio/preview/preview-audio.ts');
    const sound = await PreviewAudio.create();
    const heard: unknown[] = [];
    sound.onLoudness((result) => heard.push(result));
    workers[0]!.say({
      type: 'levels',
      gen: 1,
      video: 0,
      master: new Float32Array(1),
      tracks: {},
    });
    expect(heard).toEqual([]);
    sound.dispose();
  });
});
