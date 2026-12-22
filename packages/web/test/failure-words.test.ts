/** What a person reads when a play cannot be opened or a video cannot be finished. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { gpuFailure } from '../src/export/gpu-failure.ts';
import { skinFailure } from '../src/export/skin-failure.ts';
import { loadErrorMessage } from '../src/play/load-error.ts';
import { showLoadFailure } from '../src/play/playback-chrome.ts';
import type { PlaybackChrome } from '../src/play/playback-chrome.ts';
import { loadPlayData } from '../src/playback/load.ts';
import { loadReplay } from '../src/playback/replay-source.ts';
import { ReplayParseError } from '@ord/core';
import { installFakeDom } from './fake-dom.ts';

const fake = vi.hoisted(() => ({
  files: {} as Record<string, string>,
  text: null as string | null,
  logged: [] as string[],
  details: [] as unknown[],
}));
vi.mock('../src/ipc.ts', async (original) => ({
  ...(await original<typeof import('../src/ipc.ts')>()),
  call: async () => ({ id: 'imported:set', files: fake.files }),
}));
vi.mock('../src/page-log.ts', () => ({
  logToApp: (_level: string, message: string, detail?: unknown) => {
    fake.logged.push(message);
    fake.details.push(detail);
  },
}));
vi.mock('../src/fetch.ts', async (original) => {
  const read = async (): Promise<string> => {
    if (fake.text === null) throw new Error('404 ord://files/set/map.osu');
    return fake.text;
  };
  return {
    ...(await original<typeof import('../src/fetch.ts')>()),
    fetchText: read,
    fetchBytes: async () => new TextEncoder().encode(await read()).buffer,
  };
});

const open = (setId: string) =>
  loadPlayData(
    { setId, filename: 'map.osu', skinId: 'builtin:flat' } as never,
    { client: 'stable', mods: [] },
    {} as never,
  );

beforeEach(() => {
  fake.files = { 'map.osu': 'map.osu' };
  fake.text = 'not a beatmap';
  fake.logged = [];
  fake.details = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('a play that cannot be opened', () => {
  it.each([
    ['imported:a', 'Import the beatmap again.'],
    ['stable:a', 'Download the beatmap again in osu!.'],
  ])('says for a set of %s how to get a damaged or missing file back', async (setId, again) => {
    await expect(open(setId)).rejects.toThrow(
      `This beatmap file is damaged and cannot be read. ${again}`,
    );
    fake.files = {};
    await expect(open(setId)).rejects.toThrow(
      `The file of this difficulty is missing from the beatmap. ${again}`,
    );
  });

  it('asks to look at the drive when the file cannot be read', async () => {
    fake.text = null;
    await expect(open('imported:a')).rejects.toThrow(
      'The beatmap file could not be read. Check that its drive is connected, then try again.',
    );
  });

  it('keeps what the parser says of a replay out of the message', async () => {
    await expect(loadReplay({ id: 'imported:r' })).rejects.toThrow(
      /^This replay file is damaged and cannot be read\.$/,
    );
  });

  it('leaves what is behind the message in the log', async () => {
    installFakeDom();
    const failure = await loadReplay({ id: 'imported:r' }).catch((error: unknown) => error);
    expect((failure as Error).cause).toBeInstanceOf(ReplayParseError);
    const chrome = { screen: document.createElement('div'), status: document.createElement('div') };
    showLoadFailure(chrome as unknown as PlaybackChrome, true, failure);
    expect(fake.logged).toEqual(['A play could not be opened.']);
    expect(fake.details).toEqual([failure]);
    vi.unstubAllGlobals();
  });

  it('points to the logs for a failure nobody foresaw, and never shows it', () => {
    expect(loadErrorMessage(new TypeError('x is undefined'))).toBe(
      'Something went wrong while opening this play. Try again. If it keeps happening, the logs folder (Settings → General) says more.',
    );
  });
});

describe('a video that cannot be finished', () => {
  it('names the skin as the library does, never by its id', () => {
    const names = new Map([['imported:abc', 'Blue circles']]);
    expect(skinFailure(names, 'imported:abc', null).message).toBe(
      'The skin “Blue circles” could not be loaded, so the video was not made. Choose another skin for its clips, then export again.',
    );
    expect(skinFailure(names, 'imported:gone', null).message).toMatch(
      /^A skin of this video could not/,
    );
  });

  it('says one thing of the graphics card, and what it reported to the log', () => {
    expect(gpuFailure('it was lost').message).toBe(
      'The graphics card stopped responding, so the video was not finished. Export it again; if it happens again, close other programs that use the graphics card.',
    );
    expect(fake.logged).toEqual(['The graphics card failed: it was lost']);
  });
});
