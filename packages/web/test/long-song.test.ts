import { afterEach, describe, expect, it, vi } from 'vitest';
import { toneWav } from '../../../test-support/sounds.ts';
import { loadSong, longSongText } from '../src/audio/long-song.ts';
import { decodeSong } from '../src/export/export-audio.ts';
import { FakeContext } from './fake-audio.ts';

const HOUR = 3_600_000;

const stored = vi.hoisted(() => ({ bytes: new Uint8Array() as Uint8Array }));
vi.mock('../src/fetch.ts', () => ({
  fetchBytes: async (): Promise<ArrayBuffer> => stored.bytes.slice().buffer as ArrayBuffer,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const context = () => Object.assign(new FakeContext(), { sampleRate: 48_000 });

const stereo = (ms: number): Uint8Array<ArrayBuffer> =>
  new Uint8Array(toneWav(ms, { sampleRate: 1000, channels: 2 }));
const LONG = stereo(1.5 * HOUR);
const fetched = (bytes: Uint8Array<ArrayBuffer>) => async (): Promise<ArrayBuffer> =>
  bytes.slice().buffer;

describe('what is said of a song', () => {
  it('is its length and the memory of its samples when it is longer than 60 minutes', () => {
    const say = (ms: number, channels = 2) =>
      longSongText({ durationMs: ms, channels }, 48_000, 'while it is open');
    expect(say(HOUR)).toBeNull();
    expect(say(Number.NaN)).toBeNull();
    expect(say(92 * 60_000)).toBe(
      'This song is 1 h 32 min long and takes about 2.0 GB of memory while it is open.',
    );
    expect(say(HOUR + 1000)).toContain('is 1 h long and takes about 1.3 GB');
    expect(say(2 * HOUR - 1, 1)).toContain('is 2 h long and takes about 1.3 GB');
  });
});

describe('loading a song', () => {
  it('tells of a very long one once, before it is decoded', async () => {
    const audio = context();
    const decodedWhenTold: number[] = [];
    const notice = vi.fn(() => void decodedWhenTold.push(audio.decodeCalls));
    await loadSong(audio, 'ord://long', notice, fetched(LONG));
    await loadSong(audio, 'ord://long', notice, fetched(LONG));
    expect(audio.decodeCalls).toBe(2);
    expect(decodedWhenTold).toEqual([0]);
    expect(notice).toHaveBeenCalledWith(
      'This song is 1 h 30 min long and takes about 1.9 GB of memory while it is open.',
    );
    await loadSong(audio, 'ord://another', notice, fetched(LONG));
    expect(notice).toHaveBeenCalledTimes(2);
  });

  it('tells of one whose file does not say its length once it is decoded', async () => {
    const audio = context();
    audio.decodedDuration = 5400;
    const notice = vi.fn();
    const decoded = await loadSong(audio, 'ord://unknown', notice, async () => new ArrayBuffer(16));
    expect(decoded.duration).toBe(5400);
    expect(notice).toHaveBeenCalledTimes(1);
  });

  it('says nothing of an ordinary one', async () => {
    const notice = vi.fn();
    await loadSong(context(), 'ord://short', notice, fetched(stereo(HOUR)));
    expect(notice).not.toHaveBeenCalled();
  });
});

describe('the song of an export', () => {
  it('is only written of in the log when it is very long, and decoded all the same', async () => {
    const calls: unknown[] = [];
    vi.stubGlobal('window', {
      ord: {
        invoke: async (channel: string, request: unknown) => {
          calls.push([channel, request]);
          return { ok: true, value: null };
        },
      },
    });
    const decodeAudioData = vi.fn(async () => ({
      duration: 5400,
      sampleRate: 48_000,
      numberOfChannels: 1,
      getChannelData: () => new Float32Array(1),
    }));
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        decodeAudioData = decodeAudioData;
      },
    );
    stored.bytes = LONG;
    const problems: string[] = [];
    expect(await decodeSong('ord://long', problems)).not.toBeNull();
    expect(problems).toEqual([]);
    const message =
      'This song is 1 h 30 min long and takes about 1.9 GB of memory while the video is made.';
    expect(calls).toEqual([['app.log', { level: 'warn', message, detail: null }]]);
    stored.bytes = toneWav(1000);
    await decodeSong('ord://short');
    expect(calls).toHaveLength(1);
  });
});
