import { afterEach, describe, expect, it, vi } from 'vitest';
import { MEDIA_INDEX_VERSION } from '../../core/src/media/index-file/format.ts';
import { mixKey, mixSources, sourceDigests } from '../src/export/audio/mix-key.ts';
import type { MixPlan } from '../src/export/audio/mix-types.ts';

function plan(overrides: Partial<MixPlan> = {}): MixPlan {
  return {
    durationMs: 10_000,
    music: [],
    sounds: [{ at: 100, sample: 'ord://hit', level: { base: 1, curves: [] } }] as never,
    media: [],
    ...overrides,
  } as MixPlan;
}

describe('the key of a mix', () => {
  it('is the same for the same plan, and a hex digest', async () => {
    const first = await mixKey(plan());
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(await mixKey(plan())).toBe(first);
  });

  it('changes with what sounds: a cue moved, a sample changed, the length', async () => {
    const base = await mixKey(plan());
    const moved = plan({
      sounds: [{ at: 101, sample: 'ord://hit', level: { base: 1, curves: [] } }] as never,
    });
    const other = plan({
      sounds: [{ at: 100, sample: 'ord://other', level: { base: 1, curves: [] } }] as never,
    });
    expect(await mixKey(moved)).not.toBe(base);
    expect(await mixKey(other)).not.toBe(base);
    expect(await mixKey(plan({ durationMs: 10_001 }))).not.toBe(base);
  });
});

describe('the version in the key of a mix', () => {
  /** The key the plan had when the mixing was of `version`; null for version 0.3.0, which said none. */
  const keyOf = async (version: number | null): Promise<string> => {
    const parts = version === null ? [plan(), []] : [plan(), [], version];
    const text = new TextEncoder().encode(JSON.stringify(parts));
    return Buffer.from(await crypto.subtle.digest('SHA-256', text)).toString('hex');
  };

  it('makes the key another one than before, as the same plan and files were mixed differently', async () => {
    // Version 0.3.0 played a sound with holes without them.
    expect(await mixKey(plan())).not.toBe(await keyOf(null));
    // Version 2 played the AAC and MP3 of Matroska files late by the encoder's delay.
    expect(await mixKey(plan())).not.toBe(await keyOf(2));
    // Version 3 played Vorbis from its silent first packet's time, and MP4 Opus in its pre-skip.
    expect(await mixKey(plan())).not.toBe(await keyOf(3));
  });

  it('goes up with the version of the index, which says where the sounds of media files lie', async () => {
    const mixing: Record<number, number> = { 3: 3, 4: 4 };
    expect(await mixKey(plan())).toBe(await keyOf(mixing[MEDIA_INDEX_VERSION]!));
  });
});

/** A file store: reading a URL gives its bytes, or fails when it has none. */
function files(entries: Record<string, string>) {
  const reads: string[] = [];
  return {
    reads,
    read: async (url: string): Promise<ArrayBuffer> => {
      reads.push(url);
      const text = entries[url];
      if (text === undefined) throw new Error('no such file');
      return new TextEncoder().encode(text).buffer as ArrayBuffer;
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the files a mix plays from', () => {
  it('give the key their bytes, so that a changed file under the same URL is another sound', async () => {
    const before = files({ 'ord://skin/hit.wav': 'one' });
    const after = files({ 'ord://skin/hit.wav': 'two' });
    const urls = ['ord://skin/hit.wav'];
    const a = await mixKey(plan(), await sourceDigests(urls, new Map(), before.read));
    const b = await mixKey(plan(), await sourceDigests(urls, new Map(), after.read));
    const again = await mixKey(plan(), await sourceDigests(urls, new Map(), before.read));
    expect(a).not.toBe(b);
    expect(again).toBe(a);
  });

  it('give a linked file the version the library knows of it, not its key, which a relink keeps', async () => {
    const link = `link-${'a'.repeat(32)}`;
    const url = `ord://asset/${link}`;
    const never = files({});
    const digest = async (version: string | null) =>
      mixKey(plan(), await sourceDigests([url], new Map(), never.read, () => version));
    const a = await digest('100:aaaa:bbbb');
    expect(await digest('100:aaaa:bbbb')).toBe(a);
    expect(await digest('100:cccc:bbbb')).not.toBe(a);
    // Nothing of it is read (it may be hours long), and a file named by its hash is not either.
    const hashed = await sourceDigests([`ord://asset/${'b'.repeat(64)}`], new Map(), never.read);
    expect(hashed.size).toBe(0);
    expect(never.reads).toEqual([]);
  });

  it('count a file that cannot be read as one thing, and read each file once for a cache', async () => {
    const store = files({ 'ord://skin/a.wav': 'a' });
    const cache = new Map<string, Promise<string>>();
    const first = await sourceDigests(
      ['ord://skin/a.wav', 'ord://skin/gone.wav'],
      cache,
      store.read,
    );
    expect(first.get('ord://skin/gone.wav')).toBe('unreadable');
    await sourceDigests(['ord://skin/a.wav', 'ord://skin/gone.wav'], cache, store.read);
    expect(store.reads.sort()).toEqual(['ord://skin/a.wav', 'ord://skin/gone.wav']);
  });

  it('are not read for a file of the library, which is named by the hash of its bytes', async () => {
    const store = files({});
    const digests = await sourceDigests([`ord://asset/${'a'.repeat(64)}`], new Map(), store.read);
    expect(store.reads).toEqual([]);
    expect(digests.size).toBe(0);
  });

  it('name the song as song, whatever its URL is, and the samples by their URL', async () => {
    const store = files({ 'ord://song/a': 'music', 'ord://hit': 'click' });
    const sample = plan({
      sounds: [{ at: 0, sample: 'ord://hit', level: { base: 1, curves: [] } }] as never,
    });
    const first = await mixSources(sample, 'ord://song/a', new Map(), store.read);
    const other = files({ 'ord://song/b': 'music', 'ord://hit': 'click' });
    const second = await mixSources(sample, 'ord://song/b', new Map(), other.read);
    expect([...first.keys()].sort()).toEqual(['ord://hit', 'song']);
    expect(await mixKey(sample, first)).toBe(await mixKey(sample, second));
    // The same URL with other music in it is another sound.
    const changed = files({ 'ord://song/a': 'other music', 'ord://hit': 'click' });
    const third = await mixSources(sample, 'ord://song/a', new Map(), changed.read);
    expect(await mixKey(sample, third)).not.toBe(await mixKey(sample, first));
  });

  it('count a file whose digest cannot be made as unreadable, not as a failure', async () => {
    const store = files({ 'ord://skin/a.wav': 'a' });
    const failing = vi.spyOn(crypto.subtle, 'digest').mockRejectedValue(new Error('no digest'));
    const digests = await sourceDigests(['ord://skin/a.wav'], new Map(), store.read);
    expect(digests.get('ord://skin/a.wav')).toBe('unreadable');
    failing.mockRestore();
  });
});
