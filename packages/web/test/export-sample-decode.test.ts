/**
 * A sample file the export cannot decode is left out of the video and reported by name; one that
 * is silent on purpose (a WAV without sound frames, as beatmaps use to mute a sound) is left out
 * without a report.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decode, decodeSamples, isSilentFile } from '../src/export/export-audio.ts';
import type { MixPlan } from '../src/export/audio/mix-types.ts';

const stored = vi.hoisted(() => ({ files: new Map<string, Uint8Array>() }));
vi.mock('../src/fetch.ts', () => ({
  fetchBytes: async (url: string): Promise<ArrayBuffer> => {
    const bytes = stored.files.get(url);
    if (bytes === undefined) throw new Error('no such file');
    return bytes.slice().buffer as ArrayBuffer;
  },
}));

/** A 16-bit stereo WAV with `frames` frames of silence (header only when 0). */
function wav(frames: number): Uint8Array {
  const data = frames * 4;
  const out = new Uint8Array(44 + data);
  const view = new DataView(out.buffer);
  out.set(
    [...'RIFF'].map((c) => c.charCodeAt(0)),
    0,
  );
  view.setUint32(4, 36 + data, true);
  out.set(
    [...'WAVEfmt '].map((c) => c.charCodeAt(0)),
    8,
  );
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, 44100, true);
  view.setUint32(28, 44100 * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  out.set(
    [...'data'].map((c) => c.charCodeAt(0)),
    36,
  );
  view.setUint32(40, data, true);
  return out;
}

const BROKEN = 'ord://imported/songs/set-0/broken.wav';
const MUTE = 'ord://imported/songs/set-0/soft-sliderslide.wav';

beforeEach(() => {
  stored.files.clear();
  // The decoder is the browser's: it rejects what is not audio, and an empty WAV.
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      decodeAudioData(): Promise<never> {
        return Promise.reject(new Error('Unable to decode audio data'));
      }
    },
  );
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('isSilentFile', () => {
  it('is true for no bytes and for a WAV whose data chunk is empty', () => {
    expect(isSilentFile(new ArrayBuffer(0))).toBe(true);
    expect(isSilentFile(wav(0).buffer as ArrayBuffer)).toBe(true);
  });

  it('is false for a WAV with frames and for bytes that are not a WAV', () => {
    expect(isSilentFile(wav(10).buffer as ArrayBuffer)).toBe(false);
    expect(isSilentFile(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]).buffer)).toBe(
      false,
    );
  });
});

describe('decoding the samples of a mix', () => {
  const plan = {
    sounds: [{ sample: BROKEN }, { sample: MUTE }, { sample: 'ord://imported/gone.wav' }],
  } as unknown as MixPlan;

  it('reports a file it cannot decode or fetch, by name, and not one that is silent on purpose', async () => {
    stored.files.set(BROKEN, wav(10));
    stored.files.set(MUTE, wav(0));
    const problems: string[] = [];
    const samples = await decodeSamples(plan, problems);
    expect(samples.size).toBe(0);
    expect(problems).toHaveLength(2);
    expect(problems.some((line) => line.startsWith('broken.wav'))).toBe(true);
    expect(problems.some((line) => line.startsWith('gone.wav'))).toBe(true);
    expect(problems.join()).not.toContain('soft-sliderslide');
  });

  it('leaves a silent file out without a console warning', async () => {
    stored.files.set(MUTE, wav(0));
    const problems: string[] = [];
    expect(await decode(MUTE, problems)).toBeNull();
    expect(problems).toEqual([]);
    expect(console.warn).not.toHaveBeenCalled();
  });
});
