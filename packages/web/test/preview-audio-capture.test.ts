/**
 * The preview sound in a test build (the flag on): it taps what reaches the speakers for the
 * audio capture, and the capture can never keep the sound from being made. The audio context,
 * the worklet and the worker are fakes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/studio/preview/preview-worklet.ts?worker&url', () => ({ default: 'worklet.js' }));
vi.mock('../src/audio/capture/tap-worklet.ts?worker&url', () => ({ default: 'tap.js' }));

/** What was asked of the fakes. */
const log = vi.hoisted(() => ({
  modules: [] as string[],
  nodes: [] as { name: string; port: { onmessage: ((event: { data: unknown }) => void) | null } }[],
  /** The module that fails to load, if any. */
  failing: null as string | null,
}));

class FakeWorker {
  onmessage: unknown = null;
  onerror: unknown = null;
  postMessage(): void {}
  terminate(): void {}
}

class FakeNode {
  readonly port: {
    postMessage: () => void;
    onmessage: ((event: { data: unknown }) => void) | null;
  };
  constructor(_context: unknown, name: string) {
    this.port = { postMessage: () => {}, onmessage: null };
    log.nodes.push({ name, port: this.port });
  }
  connect<T>(target: T): T {
    return target;
  }
  disconnect(): void {}
}

class FakeContext {
  state = 'running';
  sampleRate = 48_000;
  currentTime = 0;
  baseLatency = 0;
  outputLatency = 0;
  destination = {};
  readonly audioWorklet = {
    addModule: async (url: string) => {
      log.modules.push(url);
      if (url === log.failing) throw new Error('no such module');
    },
  };
  createGain(): { gain: { value: number }; context: unknown; connect<T>(target: T): T } {
    return { gain: { value: 1 }, context: this, connect: (target) => target };
  }
  async close(): Promise<void> {}
}

beforeEach(() => {
  vi.resetModules();
  log.modules.length = 0;
  log.nodes.length = 0;
  log.failing = null;
  vi.stubGlobal('__ORD_TEST_HOOKS__', true);
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('AudioWorkletNode', FakeNode);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a preview sound made in a test build', () => {
  it('loads the tap worklet and gives the capture what reaches the speakers', async () => {
    const { PreviewAudio } = await import('../src/studio/preview/preview-audio.ts');
    const { audioCapture } = await import('../src/audio/capture/audio-capture.ts');
    await PreviewAudio.create(0.5);
    expect(log.modules).toEqual(['worklet.js', 'tap.js']);
    const tap = log.nodes.find((node) => node.name === 'output-tap')!;
    tap.port.onmessage!({
      data: { frame: 0, left: new Float32Array(128).fill(0.25), right: new Float32Array(128) },
    });
    const names = audioCapture!.files().map((file) => file.name);
    expect(names).toContain('preview-listening.wav');
    const events = JSON.parse(
      new TextDecoder().decode(audioCapture!.files().find((f) => f.name === 'events.json')!.data),
    ) as { events: { label: string }[]; taps: Record<string, { context: string }> };
    expect(events.taps['preview-listening']!.context).toBe('preview');
    expect(events.events.map((event) => event.label)).toContain(
      'sound made, listening volume 0.5000',
    );
  });

  it('is made all the same when the tap cannot be set up', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    log.failing = 'tap.js';
    const { PreviewAudio } = await import('../src/studio/preview/preview-audio.ts');
    const sound = await PreviewAudio.create(0.5);
    expect(sound).toBeInstanceOf(PreviewAudio);
    expect(warn).toHaveBeenCalled();
  });
});
