import { afterEach, describe, expect, it, vi } from 'vitest';
import { toneWav } from '../../../test-support/sounds.ts';
import { loadSong, longSongText, tellOfStudioSong } from '../src/audio/long-song.ts';
import { decodeSong } from '../src/export/export-audio.ts';
import { FakeBuffer, FakeContext } from './fake-audio.ts';

const HOUR = 3_600_000;

const stored = vi.hoisted(() => ({ bytes: new Uint8Array() as Uint8Array }));
vi.mock('../src/fetch.ts', () => ({
  fetchBytes: async (): Promise<ArrayBuffer> => stored.bytes.slice().buffer as ArrayBuffer,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const stereo = (ms: number): Uint8Array<ArrayBuffer> =>
  new Uint8Array(toneWav(ms, { sampleRate: 1000, channels: 2 }));
const LONG = stereo(1.5 * HOUR);
const fetched = (bytes: Uint8Array<ArrayBuffer>) => async (): Promise<ArrayBuffer> =>
  bytes.slice().buffer;

const ONE = 'This song is 1 h 30 min long and takes about 1.9 GB of memory while it is open.';
const TWO =
  'This song is 1 h 30 min long and takes about 3.9 GB of memory while the studio is open.';

describe('what is said of a song', () => {
  it('is its length and the memory of its copies when it is longer than 60 minutes', () => {
    const say = (ms: number, channels = 2, rates = [48_000]) =>
      longSongText({ durationMs: ms, channels }, rates, 'while it is open');
    expect(say(HOUR)).toBeNull();
    expect(say(Number.NaN)).toBeNull();
    expect(say(92 * 60_000)).toBe(
      'This song is 1 h 32 min long and takes about 2.0 GB of memory while it is open.',
    );
    expect(say(HOUR + 1000)).toContain('is 1 h long and takes about 1.3 GB');
    expect(say(2 * HOUR - 1, 1)).toContain('is 2 h long and takes about 1.3 GB');
    // The copies have the rates they are decoded at.
    expect(say(2 * HOUR, 2, [96_000, 48_000])).toContain('about 7.7 GB');
  });
});

describe('loading a song', () => {
  /** A context that gives a stereo sound of `seconds`, and what was told, with how many files were decoded by then. */
  function player(seconds: number) {
    const audio = Object.assign(new FakeContext(), {
      sampleRate: 48_000,
      decodeAudioData: vi.fn(async () => new FakeBuffer(2, seconds * 48_000, 48_000)),
    });
    const told: [string, number][] = [];
    const notice = (message: string): void => {
      told.push([message, audio.decodeAudioData.mock.calls.length]);
    };
    return { audio, told, notice };
  }

  it('tells of a very long one before it is decoded, once', async () => {
    const { audio, told, notice } = player(5400);
    await loadSong(audio, 'ord://long', false, notice, fetched(LONG));
    await loadSong(audio, 'ord://long', false, notice, fetched(LONG));
    expect(audio.decodeAudioData).toHaveBeenCalledTimes(2);
    expect(told).toEqual([[ONE, 0]]);
    await loadSong(audio, 'ord://another', false, notice, fetched(LONG));
    expect(told).toHaveLength(2);
  });

  it('tells of the second copy when the studio opens, once', async () => {
    const { audio, told, notice } = player(5400);
    tellOfStudioSong('ord://studio', notice);
    expect(told).toEqual([]);
    await loadSong(audio, 'ord://studio', false, notice, fetched(LONG));
    tellOfStudioSong('ord://studio', notice);
    tellOfStudioSong('ord://studio', notice);
    expect(told.map(([message]) => message)).toEqual([ONE, TWO]);
  });

  it('tells only of both copies when the studio opens with it', async () => {
    const { audio, told, notice } = player(5400);
    await loadSong(audio, 'ord://project', true, notice, fetched(LONG));
    tellOfStudioSong('ord://project', notice);
    expect(told).toEqual([[TWO, 0]]);
  });

  it('tells of one whose file does not say its length once it is decoded', async () => {
    const { audio, told, notice } = player(5400);
    await loadSong(audio, 'ord://unknown', false, notice, async () => new ArrayBuffer(16));
    expect(told).toEqual([[ONE, 1]]);
  });

  it('tells the right length after a wrong one, and does not say the wrong one again', async () => {
    const { audio, told, notice } = player(2 * 3600);
    await loadSong(audio, 'ord://wrong', false, notice, fetched(LONG));
    await loadSong(audio, 'ord://wrong', false, notice, fetched(LONG));
    tellOfStudioSong('ord://wrong', notice);
    expect(told.map(([message]) => message.slice(0, 25))).toEqual([
      'This song is 1 h 30 min l',
      'This song is 2 h long and',
      'This song is 2 h long and',
    ]);
  });

  it('says nothing of an ordinary one', async () => {
    const { audio, told, notice } = player(3600);
    await loadSong(audio, 'ord://short', false, notice, fetched(stereo(HOUR)));
    tellOfStudioSong('ord://short', notice);
    expect(told).toEqual([]);
  });
});

describe('the song of an export', () => {
  const MESSAGE =
    'This song is 1 h 30 min long and takes about 1.9 GB of memory while the video is made.';

  /** What the application is asked to do while a page decodes every file to `sound`. */
  function page(sound: { sampleRate: number; channels: readonly Float32Array[] }): unknown[] {
    const calls: unknown[] = [];
    vi.stubGlobal('window', {
      ord: {
        invoke: async (channel: string, request: unknown) => {
          calls.push([channel, request]);
          return { ok: true, value: null };
        },
      },
    });
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        decodeAudioData = async () => ({
          duration: 5400,
          sampleRate: sound.sampleRate,
          numberOfChannels: sound.channels.length,
          getChannelData: (channel: number) => sound.channels[channel],
        });
      },
    );
    return calls;
  }

  it('is only written of in the log when it is very long, and decoded all the same', async () => {
    const calls = page({ sampleRate: 48_000, channels: [new Float32Array(1)] });
    stored.bytes = LONG;
    const problems: string[] = [];
    expect(await decodeSong('ord://long', problems)).not.toBeNull();
    expect(problems).toEqual([]);
    expect(calls).toEqual([['app.log', { level: 'warn', message: MESSAGE, detail: null }]]);
    stored.bytes = toneWav(1000);
    await decodeSong('ord://short');
    expect(calls).toHaveLength(1);
  });

  it('is written of once it is decoded when the file does not say its length', async () => {
    const channel = new Float32Array(5400 * 100);
    const calls = page({ sampleRate: 100, channels: [channel, channel] });
    stored.bytes = new Uint8Array(4096).fill(1);
    expect(await decodeSong('ord://unknown-length')).not.toBeNull();
    expect(calls).toEqual([['app.log', { level: 'warn', message: MESSAGE, detail: null }]]);
  });

  it('is written of once when both the file and the decoded sound say it', async () => {
    const channel = new Float32Array(5400 * 100);
    const calls = page({ sampleRate: 100, channels: [channel, channel] });
    stored.bytes = LONG;
    await decodeSong('ord://long-twice');
    expect(calls).toHaveLength(1);
  });
});
