import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pcm } from '../src/export/audio/mix-types.ts';
import { AudioRecorder, recordAudioHash } from '../src/export/test-hook.ts';
import { audioBlocks } from './audio-blocks.ts';

interface Snapshot {
  audio: Record<string, { hash: string; sampleRate: number; channels: number; frames: number }>;
  audioPcm?: Record<string, { sampleRate: number; channels: Float32Array[] }>;
}

let snapshot: Snapshot;

beforeEach(() => {
  snapshot = { audio: {} };
  vi.stubGlobal('__ORD_TEST_HOOKS__', true);
  vi.stubGlobal('window', { __ordTestExports: { exports: { job: snapshot } } });
  const storage = new Map<string, string>([['ordTestKeepAudio', '1']]);
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function noise(frames: number): Pcm {
  const channels = [new Float32Array(frames), new Float32Array(frames)];
  for (let i = 0; i < frames; i++) {
    channels[0]![i] = Math.sin(i * 0.37) * 0.5;
    channels[1]![i] = Math.cos(i * 0.11) * 0.25;
  }
  return { sampleRate: 48_000, channels };
}

describe('AudioRecorder', () => {
  it('fingerprints blocks as it does the whole sound, and keeps the same samples', () => {
    const pcm = noise(100_003);
    recordAudioHash('job', 'whole', pcm);
    for (const size of [48_000, 1, 4801, 99_999]) {
      const recorder = new AudioRecorder('job', `blocks ${size}`, 48_000, 2);
      for (const block of audioBlocks(pcm, size)) recorder.add(block);
      recorder.finish();
      expect(snapshot.audio[`blocks ${size}`]).toEqual(snapshot.audio.whole);
      expect(snapshot.audioPcm![`blocks ${size}`]).toEqual(snapshot.audioPcm!.whole);
    }
    expect(snapshot.audio.whole).toMatchObject({
      sampleRate: 48_000,
      channels: 2,
      frames: 100_003,
    });
    expect(snapshot.audioPcm!.whole!.channels[1]).toEqual(pcm.channels[1]);
  });

  it('reports a sound of no frames as two empty channels', () => {
    const recorder = new AudioRecorder('job', 'mix', 48_000, 2);
    recorder.finish();
    recordAudioHash('job', 'empty', {
      sampleRate: 48_000,
      channels: [new Float32Array(0), new Float32Array(0)],
    });
    expect(snapshot.audio.mix).toEqual(snapshot.audio.empty);
    expect(snapshot.audio.mix!.frames).toBe(0);
  });

  it('keeps no samples unless the test asked for them', () => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    recordAudioHash('job', 'mix', noise(1000));
    expect(snapshot.audio.mix).toBeDefined();
    expect(snapshot.audioPcm).toBeUndefined();
  });
});
