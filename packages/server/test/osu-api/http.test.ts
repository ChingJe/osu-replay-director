/**
 * The limits of one exchange with the website: an answer whose body stops coming fails within
 * the request's time and lets go of what it held (a picture's download slot, a question being
 * answered), and a body larger than allowed is given up at the limit, whether or not it says
 * how large it is.
 */
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { solidPng } from '../../../../test-support/images.ts';
import { AvatarStore } from '../../src/osu-api/avatars.ts';
import { ApiCache } from '../../src/osu-api/cache.ts';
import { REQUEST_TIMEOUT_MS, sendRequest } from '../../src/osu-api/http.ts';
import { makeTempRoot, removeTempRoot } from '../helpers.ts';
import { FakeWebsite, fixture, setupClient } from './fake-website.ts';

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(async () => {
  vi.useRealTimers();
  await removeTempRoot(root);
});

/** A body that sends one chunk and then nothing, ever; `cancelled` tells whether it was let go. */
function stalledBody(): { stream: ReadableStream<Uint8Array>; cancelled: () => boolean } {
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    },
    cancel() {
      cancelled = true;
    },
  });
  return { stream, cancelled: () => cancelled };
}

/** Where a body "without end" ends after all, so that a broken limit fails the test, not the machine. */
const FAKE_BODY_CAP = 64 * 1024 * 1024;

/**
 * A body without end as far as the reader can tell, 64 KB a chunk; `read` counts the bytes taken
 * from it. Past {@link FAKE_BODY_CAP} it errors instead of growing further.
 */
function endlessBody(): { stream: ReadableStream<Uint8Array>; read: () => number } {
  let read = 0;
  const chunk = new Uint8Array(65_536);
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (read >= FAKE_BODY_CAP) {
        controller.error(new Error('The fake body reached its cap: the limit was not kept.'));
        return;
      }
      read += chunk.byteLength;
      controller.enqueue(chunk);
    },
  });
  return { stream, read: () => read };
}

/** Fake timers for the time limits only: the file system and `setImmediate` keep running. */
function fakeTimers(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
}

/** Waits (on the real event loop) until `done`. */
async function until(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 10_000 && !done(); turn++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  if (!done()) throw new Error('never came');
}

/** Settles `promise` into what it gave or threw. */
function settle<T>(promise: Promise<T>): Promise<{ value?: T; error?: unknown }> {
  return promise.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
}

describe('sendRequest', () => {
  it('fails in time when the body stops coming, and lets it go', async () => {
    fakeTimers();
    const website = new FakeWebsite();
    const body = stalledBody();
    website.on('GET https://a.example/slow', { stream: body.stream });
    const logs: string[] = [];
    const result = settle(
      sendRequest(
        website.fetch,
        'https://a.example/slow',
        { method: 'GET', headers: {} },
        'GET x',
        (m) => logs.push(m),
      ),
    );
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
    let done = false;
    void result.then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await result).error).toMatchObject({ code: 'API_UNREACHABLE' });
    expect(body.cancelled()).toBe(true);
    expect(logs).toEqual(['osu! API: GET x timed out.']);
  });

  it('gives up a body without a length at the limit', async () => {
    const website = new FakeWebsite();
    const body = endlessBody();
    website.on('GET https://a.example/huge', { stream: body.stream });
    const limits = { maxBytes: 1_000_000, tooLarge: 'Too large.', timeoutMs: 60_000 };
    const result = await settle(
      sendRequest(
        website.fetch,
        'https://a.example/huge',
        { method: 'GET', headers: {} },
        'GET x',
        () => {},
        limits,
      ),
    );
    expect(result.error).toMatchObject({ code: 'API_ERROR', message: 'Too large.' });
    // Read up to the limit and a chunk or two of what was asked ahead; never the rest.
    expect(body.read()).toBeLessThan(limits.maxBytes + 4 * 65_536);
  });

  it('refuses a body that says it is too large without reading it', async () => {
    const website = new FakeWebsite();
    const body = endlessBody();
    website.on('GET https://a.example/said', {
      stream: body.stream,
      headers: { 'Content-Length': String(3_000_000) },
    });
    const limits = { maxBytes: 1_000_000, tooLarge: 'Too large.', timeoutMs: 60_000 };
    const result = await settle(
      sendRequest(
        website.fetch,
        'https://a.example/said',
        { method: 'GET', headers: {} },
        'GET x',
        () => {},
        limits,
      ),
    );
    expect(result.error).toMatchObject({ code: 'API_ERROR' });
    expect(body.read()).toBeLessThanOrEqual(2 * 65_536);
  });
});

describe('a stalled answer', () => {
  it('fails a picture’s download in time and frees its slot for the others', async () => {
    fakeTimers();
    const website = new FakeWebsite();
    const stalled = Array.from({ length: 4 }, (_, index) => `https://a.ppy.sh/${index}.png`);
    for (const url of stalled) website.on(`GET ${url}`, { stream: stalledBody().stream });
    const fine = 'https://a.ppy.sh/fine.png';
    website.on(`GET ${fine}`, { bytes: solidPng(2, 2, [1, 2, 3, 255]) });
    const store = new AvatarStore({
      folder: path.join(root, 'avatars'),
      cache: new ApiCache({ folder: root }),
      fetch: website.fetch,
    });
    // Four stalled downloads take every slot; the fifth, asked after them, waits for one.
    const first = settle(store.download(stalled));
    await until(() => website.sent.length === 4);
    const second = settle(store.download([fine]));
    for (let turn = 0; turn < 50; turn++) await new Promise((resolve) => setImmediate(resolve));
    // In any order: the checks of the kept pictures before each download finish in any order.
    expect(website.sent.map((sent) => sent.url.href).sort()).toEqual([...stalled].sort());
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 1);
    vi.useRealTimers();
    expect((await first).value).toEqual([null, null, null, null]);
    expect((await second).value).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)]);
    // Not held as under way: asked again, it is downloaded again.
    website.on(`GET ${stalled[0]}`, { bytes: solidPng(2, 2, [9, 9, 9, 255]) });
    expect(await store.download([stalled[0]!])).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)]);
  });

  it('fails a question of the API in time, and it is asked again after', async () => {
    fakeTimers();
    const { client, website } = setupClient(root);
    website.on('GET /beatmaps/lookup', { stream: stalledBody().stream });
    const md5 = '0123456789abcdef0123456789abcdef';
    const result = settle(client.beatmap(md5));
    await until(() => website.apiRequests().length === 1);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 1);
    expect((await result).error).toMatchObject({ code: 'API_UNREACHABLE' });
    vi.useRealTimers();
    website.on('GET /beatmaps/lookup', { json: fixture('beatmap-lookup') });
    expect(await client.beatmap(md5)).toMatchObject({ beatmapId: 9000001 });
  });
});
