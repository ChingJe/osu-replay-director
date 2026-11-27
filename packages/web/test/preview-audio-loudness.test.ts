/**
 * What the page does with the mix worker's answers to a loudness measure: only the answer to the
 * latest measure counts. The audio context, the worklet and the worker are fakes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MixPlan } from '../src/export/audio/mix-types.ts';
import type { LoudnessMeasurement } from '../src/export/audio/loudness.ts';

vi.mock('../src/studio/preview/preview-worklet.ts?worker&url', () => ({ default: 'worklet.js' }));

const workers: FakeWorker[] = [];

class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { error?: unknown; message?: string }) => void) | null = null;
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
    const sound = await PreviewAudio.create(1);
    const heard: (LoudnessMeasurement | null)[] = [];
    const heardIds: number[] = [];
    sound.onLoudness((result, id) => {
      heard.push(result);
      heardIds.push(id);
    });
    const returned = [sound.measure(plan, new Map()), sound.measure(plan, new Map())];
    const worker = workers[0]!;
    const ids = worker.sent.filter((message) => message.type === 'measure').map((m) => m.id!);
    // The id the page keeps for the request is the one its answer carries.
    expect(returned).toEqual(ids);
    expect(ids).toHaveLength(2);
    expect(ids[1]).not.toBe(ids[0]);
    // The older measure's answer arrives late: it says nothing of the project now.
    worker.say({ type: 'loudness', id: ids[0], result: { integratedLufs: -30, samplePeak: 0.4 } });
    expect(heard).toEqual([]);
    worker.say({ type: 'loudness', id: ids[1], result: { integratedLufs: -20, samplePeak: 0.2 } });
    expect(heard).toEqual([{ integratedLufs: -20, samplePeak: 0.2 }]);
    expect(heardIds).toEqual([ids[1]]);
    // A measure that failed answers null.
    sound.measure(plan, new Map());
    const latest = worker.sent.filter((message) => message.type === 'measure').at(-1)!.id!;
    worker.say({ type: 'loudness', id: latest, result: null });
    expect(heard.at(-1)).toBeNull();
    sound.dispose();
  });

  it('tells how far the latest measure is, and drops the progress of an older one', async () => {
    const { PreviewAudio } = await import('../src/studio/preview/preview-audio.ts');
    const sound = await PreviewAudio.create(1);
    const heard: number[] = [];
    sound.onProgress((fraction) => heard.push(fraction));
    sound.measure(plan, new Map());
    sound.measure(plan, new Map());
    const worker = workers[0]!;
    const ids = worker.sent.filter((message) => message.type === 'measure').map((m) => m.id!);
    worker.say({ type: 'progress', id: ids[0], fraction: 0.9 });
    worker.say({ type: 'progress', id: ids[1], fraction: 0.25 });
    expect(heard).toEqual([0.25]);
    sound.dispose();
  });

  it('tells where the latest measure begins, whether the worker said so before it was asked or after', async () => {
    const { PreviewAudio } = await import('../src/studio/preview/preview-audio.ts');
    const sound = await PreviewAudio.create(1);
    const worker = workers[0]!;
    // Asked first: the answer comes when the worker says.
    const first = sound.measure(plan, new Map([['song', 'a']]));
    expect(worker.sent.find((m) => m.type === 'measure')).toMatchObject({
      sources: [['song', 'a']],
    });
    const waiting = sound.measureStart(first);
    worker.say({ type: 'started', id: first, fromMs: 12_000 });
    expect(await waiting).toBe(12_000);
    // Asked again for the same measure, it is told again.
    expect(await sound.measureStart(first)).toBe(12_000);
    // Said first: it is kept for the one that asks.
    const second = sound.measure(plan, new Map());
    worker.say({ type: 'started', id: second, fromMs: 3000 });
    expect(await sound.measureStart(second)).toBe(3000);
    // The start of an older measure is not the latest's.
    expect(await sound.measureStart(first)).toBe(0);
    worker.say({ type: 'started', id: first, fromMs: 9 });
    expect(await sound.measureStart(second)).toBe(3000);
    sound.dispose();
  });

  it('lets go of the wait for a start when the measure is given up, answered or fails', async () => {
    const { PreviewAudio } = await import('../src/studio/preview/preview-audio.ts');
    const sound = await PreviewAudio.create(1);
    const worker = workers[0]!;
    const asked = sound.measure(plan, new Map());
    const waiting = sound.measureStart(asked);
    sound.measure(null, new Map());
    expect(await waiting).toBe(0);
    const answered = sound.measure(plan, new Map());
    const waitingAnswer = sound.measureStart(answered);
    worker.say({ type: 'loudness', id: answered, result: null });
    expect(await waitingAnswer).toBe(0);
    const failing = sound.measure(plan, new Map());
    const waitingFailure = sound.measureStart(failing);
    worker.onerror?.({ message: 'died' });
    expect(await waitingFailure).toBe(0);
    sound.dispose();
  });

  it('passes on the worker’s guess from the song, whichever measure is the latest', async () => {
    const { PreviewAudio } = await import('../src/studio/preview/preview-audio.ts');
    const sound = await PreviewAudio.create(1);
    const heard: LoudnessMeasurement[] = [];
    sound.onEstimate((estimate) => heard.push(estimate));
    workers[0]!.say({ type: 'estimate', measurement: { integratedLufs: -18, samplePeak: 0.7 } });
    expect(heard).toEqual([{ integratedLufs: -18, samplePeak: 0.7 }]);
    sound.dispose();
  });

  it('tells the worker the normalisation gain, which it passes on to the worklet', async () => {
    const { PreviewAudio } = await import('../src/studio/preview/preview-audio.ts');
    const sound = await PreviewAudio.create(1);
    sound.setNormalization(0.5, true, 4, true);
    expect(workers[0]!.sent.at(-1)).toEqual({
      type: 'gain',
      gain: 0.5,
      normalizing: true,
      mix: 4,
      measured: true,
    });
    sound.dispose();
  });

  it('does not take the worker’s peaks for an answer', async () => {
    const { PreviewAudio } = await import('../src/studio/preview/preview-audio.ts');
    const sound = await PreviewAudio.create(1);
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

  it('tells when the worker fails (it could not be loaded, or it died)', async () => {
    const { PreviewAudio } = await import('../src/studio/preview/preview-audio.ts');
    const sound = await PreviewAudio.create(1);
    const heard: unknown[] = [];
    sound.onFailure((error) => heard.push(error));
    const error = new Error('no worker');
    workers[0]!.onerror?.({ error });
    workers[0]!.onerror?.({ message: 'load failed' });
    expect(heard).toEqual([error, 'load failed']);
    sound.dispose();
  });
});
