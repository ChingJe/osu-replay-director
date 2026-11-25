/**
 * A sample file the export cannot decode is left out of the video and reported by name; one that
 * is silent on purpose (a WAV without sound frames, as beatmaps use to mute a sound) is left out
 * without a report.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SampleBank } from '../src/audio/sample-bank.ts';
import { isSilentFile } from '../src/audio/silent-file.ts';
import { decode, decodeSamples } from '../src/export/export-audio.ts';
import { FakeContext, buffer } from './fake-audio.ts';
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

/** A WAV file made of the given chunks (tag, size as written, body), after the RIFF header. */
function chunks(parts: { tag: string; size?: number; body?: number[] }[]): ArrayBuffer {
  const bytes: number[] = [...'RIFF'].map((c) => c.charCodeAt(0), 0, 0, 0, 0);
  bytes.push(0, 0, 0, 0, ...[...'WAVE'].map((c) => c.charCodeAt(0)));
  for (const { tag, body = [], size = body.length } of parts) {
    bytes.push(...[...tag].map((c) => c.charCodeAt(0)));
    bytes.push(size & 255, (size >> 8) & 255, (size >> 16) & 255, (size >>> 24) & 255);
    bytes.push(...body);
  }
  return new Uint8Array(bytes).buffer;
}

const FMT = { tag: 'fmt ', body: new Array<number>(16).fill(0) };

describe('isSilentFile', () => {
  it('is true for no bytes and for a WAV whose data chunk is empty and last', () => {
    expect(isSilentFile(new ArrayBuffer(0))).toBe(true);
    expect(isSilentFile(wav(0).buffer as ArrayBuffer)).toBe(true);
  });

  it('is false for a WAV with frames and for bytes that are not a WAV', () => {
    expect(isSilentFile(wav(10).buffer as ArrayBuffer)).toBe(false);
    expect(isSilentFile(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]).buffer)).toBe(
      false,
    );
    expect(isSilentFile(new Uint8Array([82, 73]).buffer)).toBe(false);
  });

  it('walks past a chunk of odd size, with its pad byte, to the empty data chunk', () => {
    const odd = { tag: 'LIST', body: [1, 2, 3, 0] };
    // Size 3 written, 4 bytes present (the pad).
    const padded = { tag: 'LIST', size: 3, body: [1, 2, 3, 0] };
    expect(isSilentFile(chunks([FMT, odd, { tag: 'data' }]))).toBe(true);
    expect(isSilentFile(chunks([FMT, padded, { tag: 'data' }]))).toBe(true);
  });

  it('is false for a file cut short before its data chunk', () => {
    expect(isSilentFile(chunks([FMT]))).toBe(false);
    expect(isSilentFile(chunks([{ tag: 'fmt ', size: 16, body: [0, 0, 0, 0] }]))).toBe(false);
    expect(isSilentFile(chunks([FMT, { tag: 'LIST', size: 40, body: [1, 2] }]))).toBe(false);
  });

  it('is false when a chunk claims a size far beyond the file', () => {
    expect(
      isSilentFile(chunks([{ tag: 'LIST', size: 0xffffffff, body: [] }, { tag: 'data' }])),
    ).toBe(false);
  });

  it('is false for a data size of 0 that has bytes after it', () => {
    expect(isSilentFile(chunks([FMT, { tag: 'data', size: 0, body: [1, 2, 3, 4] }]))).toBe(false);
  });
});

describe('what the player does with the same files', () => {
  it('does not decode a file that is silent on purpose, and keeps it silent', async () => {
    const decodeAudioData = vi.fn();
    const context = new FakeContext();
    context.decodeAudioData = decodeAudioData;
    const bank = new SampleBank(context, {
      fetchData: () => Promise.resolve(wav(0).buffer as ArrayBuffer),
    });
    expect(await bank.load(MUTE)).toBeNull();
    expect(decodeAudioData).not.toHaveBeenCalled();
    expect(bank.isLoaded(MUTE)).toBe(true);
  });

  it('decodes a file that only looks cut short, and treats a too-short result as silent', async () => {
    const context = new FakeContext();
    context.decodeAudioData = () => Promise.resolve(buffer(0.0001));
    const bank = new SampleBank(context, {
      fetchData: () => Promise.resolve(chunks([FMT]).slice(0)),
    });
    expect(await bank.load(BROKEN)).toBeNull();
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

  it('leaves a decoded sound too short to hear out without a report, as the player does', async () => {
    stored.files.set(BROKEN, wav(10));
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        decodeAudioData(): Promise<unknown> {
          return Promise.resolve({
            duration: 0.0001,
            sampleRate: 48000,
            numberOfChannels: 1,
            getChannelData: () => new Float32Array(5),
          });
        }
      },
    );
    const problems: string[] = [];
    expect(await decode(BROKEN, problems)).toBeNull();
    expect(problems).toEqual([]);
  });
});
