import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OsuApiStatus } from '@ord/core';
import { OrdError } from '../../src/errors.ts';
import { readJson } from '../../src/osu-api/http.ts';
import { makeTempRoot, removeTempRoot } from '../helpers.ts';
import { CLIENT_ID, SECRET, TOKEN, fixture, setupClient } from './fake-website.ts';
import { flush } from './fake-clock.ts';

const MD5 = '0123456789abcdef0123456789abcdef';
const md5 = (n: number) => n.toString(16).padStart(32, '0');

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(async () => {
  vi.useRealTimers();
  await removeTempRoot(root);
});

function connected() {
  const setup = setupClient(root);
  setup.website.on('GET /beatmaps/lookup', { json: fixture('beatmap-lookup') });
  return setup;
}

describe('status and setup', () => {
  it('starts without credentials', async () => {
    const { client } = setupClient(root, { stored: null });
    expect(await client.status()).toEqual({
      state: 'notConfigured',
      clientId: null,
      requestsLastMinute: 0,
      requestsPerMinute: 30,
      keychain: 'Test Keychain',
      checkedAt: null,
    });
  });

  it('counts stored credentials as connected until the website says otherwise', async () => {
    const { client, website } = setupClient(root);
    expect(await client.status()).toMatchObject({ state: 'connected', clientId: CLIENT_ID });
    expect(website.sent).toEqual([]);
  });

  it('cannot be set up without a keychain', async () => {
    const { client, website, store } = setupClient(root, { stored: null, available: false });
    expect((await client.status()).state).toBe('keychainUnavailable');
    await expect(
      client.connect({ clientId: CLIENT_ID, clientSecret: SECRET }),
    ).rejects.toMatchObject({
      code: 'KEYCHAIN_UNAVAILABLE',
    });
    await expect(client.beatmap(MD5)).rejects.toMatchObject({ code: 'API_NOT_CONFIGURED' });
    await expect(client.cachedLeaderboard(1, [], 50)).rejects.toMatchObject({
      code: 'API_NOT_CONFIGURED',
    });
    expect(website.sent).toEqual([]);
    expect(store.stored).toBeNull();
  });

  it('leaves the credentials of a newer version alone, without asking the website', async () => {
    const { client, website, store } = setupClient(root);
    const newer = new OrdError('NEWER_VERSION', 'Update the app.');
    store.load = () => Promise.reject(newer);
    store.clear = () => Promise.reject(newer);
    expect(await client.status()).toMatchObject({ state: 'newerFile', clientId: null });
    for (const act of [
      () => client.connect({ clientId: CLIENT_ID, clientSecret: SECRET }),
      () => client.disconnect(),
    ]) {
      await expect(act()).rejects.toMatchObject({ code: 'NEWER_VERSION' });
    }
    await expect(client.beatmap(MD5)).rejects.toMatchObject({ code: 'API_NOT_CONFIGURED' });
    expect(website.sent).toEqual([]);
  });

  it('does not follow a redirect of the token request, which carries the secret', async () => {
    const { client, website, store } = setupClient(root, { stored: null });
    const redirects: (string | undefined)[] = [];
    website.on('POST /oauth/token', (_url, init) => {
      redirects.push(init.redirect);
      return { status: 307, headers: { Location: 'https://elsewhere.example/token' } };
    });
    await expect(
      client.connect({ clientId: CLIENT_ID, clientSecret: SECRET }),
    ).rejects.toMatchObject({ code: 'API_ERROR' });
    expect(redirects).toEqual(['manual']);
    expect(website.sent.every((sent) => sent.url.hostname === 'osu.test')).toBe(true);
    expect(store.stored).toBeNull();
  });

  it('connects: asks for a token with the client-credentials grant, then stores', async () => {
    const { client, website, store, clock } = setupClient(root, { stored: null });
    const events: OsuApiStatus[] = [];
    client.onStatus((status) => events.push(status));
    const status = await client.connect({ clientId: CLIENT_ID, clientSecret: SECRET });
    expect(status).toMatchObject({
      state: 'connected',
      clientId: CLIENT_ID,
      checkedAt: clock.time,
      requestsLastMinute: 1,
    });
    expect(store.stored).toEqual({ clientId: CLIENT_ID, clientSecret: SECRET });
    expect(events).toEqual([status]);
    const [request] = website.sent;
    expect(request?.method).toBe('POST');
    expect(request?.url.href).toBe('https://osu.test/oauth/token');
    expect(JSON.parse(request?.body ?? '')).toEqual({
      client_id: CLIENT_ID,
      client_secret: SECRET,
      grant_type: 'client_credentials',
      scope: 'public',
    });
    // The token is used at once: no second token request.
    website.on('GET /beatmaps/lookup', { json: fixture('beatmap-lookup') });
    await client.beatmap(MD5);
    expect(website.tokens).toBe(1);
  });

  it('stores nothing when the website refuses the credentials', async () => {
    const { client, store } = setupClient(root, { stored: null });
    const events: OsuApiStatus[] = [];
    client.onStatus((status) => events.push(status));
    const refused = client.connect({ clientId: CLIENT_ID, clientSecret: 'wrong-secret' });
    await expect(refused).rejects.toMatchObject({ code: 'API_UNAUTHORIZED' });
    expect(store.stored).toBeNull();
    expect((await client.status()).state).toBe('notConfigured');
    expect(events).toEqual([]);
  });

  it('keeps the stored credentials when new ones fail', async () => {
    const { client, website, store } = setupClient(root);
    website.offline = new TypeError('fetch failed');
    await expect(client.connect({ clientId: 99, clientSecret: 'other' })).rejects.toMatchObject({
      code: 'API_UNREACHABLE',
    });
    expect(store.stored?.clientId).toBe(CLIENT_ID);
    expect((await client.status()).clientId).toBe(CLIENT_ID);
  });

  it('disconnects: forgets the credentials and the token, keeps the cache', async () => {
    const { client, website, store, cache } = connected();
    await client.beatmap(MD5);
    const events: OsuApiStatus[] = [];
    client.onStatus((status) => events.push(status));
    expect(await client.disconnect()).toMatchObject({ state: 'notConfigured', clientId: null });
    expect(store.stored).toBeNull();
    expect(events.map((event) => event.state)).toEqual(['notConfigured']);
    // Cached answers stay on disk, but nothing is answered without the API.
    expect(await cache.get('beatmap', `md5:${MD5}`)).not.toBeNull();
    await expect(client.beatmap(MD5)).rejects.toMatchObject({ code: 'API_NOT_CONFIGURED' });
    expect(website.apiRequests()).toHaveLength(1);
  });

  it('can be disconnected again, and connected again with a new token', async () => {
    const { client, website, store } = connected();
    await client.beatmap(MD5);
    expect(website.tokens).toBe(1);
    await client.disconnect();
    expect(await client.disconnect()).toMatchObject({ state: 'notConfigured', clientId: null });
    expect(store.stored).toBeNull();
    await client.connect({ clientId: CLIENT_ID, clientSecret: SECRET });
    // Connecting again works: it asks for a token and the next request carries that one.
    expect(website.tokens).toBe(2);
    // A beatmap not in the cache, so that the website is asked.
    expect((await client.beatmap(md5(7))).value).not.toBeNull();
    expect(website.sent.at(-1)?.headers.Authorization).toBe(`Bearer ${TOKEN}-2`);
  });
});

describe('tokens', () => {
  it('keeps a token until a minute before it expires', async () => {
    const { client, website, clock } = connected();
    await client.beatmap(md5(1));
    expect(website.tokens).toBe(1);
    clock.time += (86_400 - 60) * 1000 - 1;
    await client.beatmap(md5(2));
    expect(website.tokens).toBe(1);
    clock.time += 1;
    await client.beatmap(md5(3));
    expect(website.tokens).toBe(2);
    const auth = website.sent
      .filter((request) => request.url.pathname !== '/oauth/token')
      .map((request) => request.headers.Authorization);
    expect(auth).toEqual([`Bearer ${TOKEN}-1`, `Bearer ${TOKEN}-1`, `Bearer ${TOKEN}-2`]);
  });

  it('asks once for a token however many requests wait for it', async () => {
    const { client, website } = connected();
    await Promise.all([1, 2, 3, 4].map((n) => client.beatmap(md5(n))));
    expect(website.tokens).toBe(1);
  });

  it('sends the API version and asks for JSON', async () => {
    const { client, website } = connected();
    await client.beatmap(MD5);
    const request = website.sent.find((sent) => sent.url.pathname.startsWith('/api/v2/'));
    expect(request?.headers).toMatchObject({
      Accept: 'application/json',
      'x-api-version': '20240529',
    });
    expect(request?.url.href).toBe(`https://osu.test/api/v2/beatmaps/lookup?checksum=${MD5}`);
  });

  it('gets a new token after a 401', async () => {
    const { client, website } = connected();
    await client.beatmap(md5(1));
    let refusals = 1;
    website.on('GET /beatmaps/lookup', () =>
      refusals-- > 0 ? { status: 401 } : { json: fixture('beatmap-lookup') },
    );
    expect((await client.beatmap(md5(2))).value).not.toBeNull();
    expect(website.tokens).toBe(2);
    expect((await client.status()).state).toBe('connected');
  });

  it('blames the endpoint, not the credentials, for a 401 with a fresh token', async () => {
    const { client, website } = connected();
    await client.beatmap(md5(1));
    website.on('GET /beatmaps/lookup', { status: 401 });
    const events: OsuApiStatus[] = [];
    client.onStatus((status) => events.push(status));
    await expect(client.beatmap(md5(2))).rejects.toMatchObject({
      code: 'API_ERROR',
      message: 'The osu! website answered with an error (HTTP 401).',
    });
    expect(website.tokens).toBe(2);
    expect((await client.status()).state).toBe('connected');
    expect(events.map((event) => event.state)).not.toContain('invalidCredentials');
    // Other requests still go out.
    website.on('GET /beatmaps/lookup', { json: fixture('beatmap-lookup') });
    expect((await client.beatmap(md5(3))).value).not.toBeNull();
  });

  it('marks the credentials refused when the token request after a 401 is refused', async () => {
    const { client, website } = connected();
    await client.beatmap(md5(1));
    website.on('GET /beatmaps/lookup', { status: 401 });
    website.on('POST /oauth/token', { status: 401, json: { error: 'invalid_client' } });
    await expect(client.beatmap(md5(2))).rejects.toMatchObject({ code: 'API_UNAUTHORIZED' });
    expect((await client.status()).state).toBe('invalidCredentials');
  });

  it('stops asking once the credentials are refused, until tested again', async () => {
    const { client, website, clock } = setupClient(root, {
      stored: { clientId: CLIENT_ID, clientSecret: 'revoked-secret' },
    });
    website.on('GET /beatmaps/lookup', { json: fixture('beatmap-lookup') });
    await expect(client.beatmap(md5(1))).rejects.toMatchObject({ code: 'API_UNAUTHORIZED' });
    expect((await client.status()).state).toBe('invalidCredentials');
    const sent = website.sent.length;
    await expect(client.beatmap(md5(2))).rejects.toMatchObject({ code: 'API_UNAUTHORIZED' });
    expect(website.sent).toHaveLength(sent);
    // "Test again" asks the website even so, and reports through the status.
    clock.time += 1000;
    const tested = await client.test();
    expect(tested).toMatchObject({ state: 'invalidCredentials', checkedAt: clock.time });
    expect(website.sent).toHaveLength(sent + 1);
  });

  it('tests the stored credentials with a fresh token', async () => {
    const { client, website, clock } = connected();
    await client.beatmap(MD5);
    clock.time += 5000;
    const status = await client.test();
    expect(status).toMatchObject({ state: 'connected', checkedAt: clock.time });
    expect(website.tokens).toBe(2);
    // Without credentials there is nothing to test.
    await client.disconnect();
    expect((await client.test()).state).toBe('notConfigured');
    expect(website.tokens).toBe(2);
  });
});

describe('errors', () => {
  it('reports an unreachable website, and recovers', async () => {
    const { client, website } = connected();
    const events: string[] = [];
    client.onStatus((status) => events.push(status.state));
    website.offline = new TypeError('fetch failed');
    const error = await client.beatmap(md5(1)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(OrdError);
    expect(error).toMatchObject({ code: 'API_UNREACHABLE' });
    expect((await client.status()).state).toBe('unreachable');
    expect((await client.test()).state).toBe('unreachable');
    website.offline = null;
    await client.beatmap(md5(2));
    expect((await client.status()).state).toBe('connected');
    expect(events).toEqual(['unreachable', 'connected']);
  });

  it('gives up on a request after 20 seconds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { client, website } = connected();
    await client.beatmap(md5(1));
    website.on(
      'GET /beatmaps/lookup',
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
    );
    const sent = website.sent.length;
    const pending = client.beatmap(md5(2)).catch((e: unknown) => e);
    // The time limit starts when the request goes out (after the cache was read from disk).
    while (website.sent.length === sent) await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(19_999);
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await flush();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toMatchObject({
      code: 'API_UNREACHABLE',
      message: 'The osu! website did not answer in time.',
    });
  });

  it('holds every request after a 429 for as long as the website asks', async () => {
    const { client, website, clock } = connected();
    await client.beatmap(md5(1));
    website.on('GET /beatmaps/lookup', { status: 429, headers: { 'Retry-After': '30' } });
    await expect(client.beatmap(md5(2))).rejects.toMatchObject({ code: 'API_RATE_LIMITED' });
    website.on('GET /beatmaps/lookup', { json: fixture('beatmap-lookup') });
    const start = clock.time;
    let sentAt = 0;
    const later = client.beatmap(md5(3)).then(() => {
      sentAt = clock.time;
    });
    await clock.advance(29_999);
    expect(sentAt).toBe(0);
    await clock.advance(1);
    await later;
    expect(sentAt - start).toBe(30_000);
  });

  it('fails at once while a pause longer than a minute lasts', async () => {
    const { client, website } = connected();
    await client.beatmap(md5(1));
    website.on('GET /beatmaps/lookup', {
      status: 429,
      headers: { 'Retry-After': new Date(Date.UTC(2100, 0, 1)).toUTCString() },
    });
    await expect(client.beatmap(md5(2))).rejects.toMatchObject({ code: 'API_RATE_LIMITED' });
    const sent = website.sent.length;
    await expect(client.beatmap(md5(3))).rejects.toMatchObject({ code: 'API_RATE_LIMITED' });
    expect(website.sent).toHaveLength(sent);
  });

  it('maps other HTTP errors and malformed answers to API_ERROR', async () => {
    const { client, website } = connected();
    website.on('GET /beatmaps/lookup', { status: 503 });
    await expect(client.beatmap(md5(1))).rejects.toMatchObject({
      code: 'API_ERROR',
      message: 'The osu! website answered with an error (HTTP 503).',
    });
    website.on('GET /beatmaps/lookup', { bytes: new TextEncoder().encode('<html>') });
    await expect(client.beatmap(md5(2))).rejects.toMatchObject({ code: 'API_ERROR' });
    website.on('GET /beatmaps/lookup', { json: { ...fixture('beatmap-lookup'), id: 'nine' } });
    await expect(client.beatmap(md5(3))).rejects.toMatchObject({ code: 'API_ERROR' });
    website.on('POST /oauth/token', { json: { token_type: 'Bearer' } });
    await expect(client.test()).rejects.toMatchObject({ code: 'API_ERROR' });
  });

  it('never puts the secret, a token or a query in an error or a log', async () => {
    const { client, website, logs, clock } = connected();
    const messages: string[] = [];
    const attempt = async (call: () => Promise<unknown>) => {
      // Past any pause or full minute: nothing waits.
      clock.time += 120_000;
      await call().catch((error: unknown) => {
        messages.push(String((error as Error).message), String((error as Error).stack));
        const cause = (error as Error).cause;
        if (cause !== undefined) messages.push(JSON.stringify(cause) ?? '', String(cause));
      });
    };
    await attempt(() => client.beatmap(md5(1)));
    for (const status of [400, 401, 403, 404, 429, 500, 502]) {
      website.on('GET /beatmaps/lookup', { status, json: { error: `token ${TOKEN}-1` } });
      await attempt(() => client.beatmap(md5(status)));
      website.on('POST /oauth/token', { status, json: { error: SECRET } });
      await attempt(() => client.test());
      await attempt(() => client.connect({ clientId: CLIENT_ID, clientSecret: `${SECRET}x` }));
    }
    website.offline = new TypeError(`fetch failed for https://osu.test/x?client_secret=${SECRET}`);
    await attempt(() => client.beatmap(md5(1000)));
    await attempt(() => client.test());
    await attempt(() => client.connect({ clientId: CLIENT_ID, clientSecret: SECRET }));
    expect(logs.length).toBeGreaterThan(10);
    for (const text of [...logs, ...messages]) {
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain('checksum');
      expect(text).not.toContain(md5(1));
    }
  });

  it('keeps no text of a malformed answer in the error', async () => {
    const answer = {
      status: 200,
      headers: { get: () => null },
      body: new TextEncoder().encode(`{"access_token":"${TOKEN}"`),
    };
    let error: unknown = null;
    try {
      readJson(answer, 'POST /oauth/token');
    } catch (thrown) {
      error = thrown;
    }
    expect(error).toMatchObject({ code: 'API_ERROR' });
    const { cause, message } = error as Error;
    expect(cause).toEqual({ label: 'POST /oauth/token', error: 'SyntaxError' });
    expect(message).not.toContain(TOKEN);
  });

  it('counts every request sent in the last minute', async () => {
    const { client, clock } = connected();
    await client.beatmap(md5(1));
    await client.beatmap(md5(2));
    expect((await client.status()).requestsLastMinute).toBe(3);
    clock.time += 60_000;
    expect((await client.status()).requestsLastMinute).toBe(0);
  });
});
