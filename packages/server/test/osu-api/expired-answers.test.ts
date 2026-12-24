/**
 * An answer of the osu! website that has expired, and the website asked for a newer one: which of
 * the two a caller gets, and how many requests each case takes.
 */
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReadTerms, OsuApiAnswer } from '@ord/core';
import { DEFAULT_API_REFRESH_MS } from '@ord/core';
import type { OsuApiClient } from '../../src/osu-api/client.ts';
import { until } from '../../../../test-support/timing.ts';
import { makeTempRoot, removeTempRoot } from '../helpers.ts';
import { fixture, setupClient } from './fake-website.ts';
import type { ClientSetup } from './fake-website.ts';

const MD5 = '0123456789abcdef0123456789abcdef';
const DAY = 24 * 3600_000;

interface Read {
  readonly name: string;
  readonly route: string;
  readonly json: () => unknown;
  /** Longer than any lifetime of the kind. */
  readonly lifetimeMs: number;
  ask(client: OsuApiClient, terms?: ReadTerms): Promise<OsuApiAnswer<unknown>>;
}

const READS: readonly Read[] = [
  {
    name: 'a beatmap',
    route: 'GET /beatmaps/lookup',
    json: () => fixture('beatmap-lookup'),
    lifetimeMs: 30 * DAY,
    ask: (client, terms) => client.beatmap(MD5, terms),
  },
  {
    name: 'a leaderboard',
    route: 'GET /beatmaps/9000001/scores',
    json: () => fixture('leaderboard'),
    lifetimeMs: DEFAULT_API_REFRESH_MS,
    ask: (client, terms) => client.leaderboard(9000001, ['HD'], 100, terms),
  },
  {
    name: 'a player',
    route: 'GET /users/Made%20Up/osu',
    json: () => fixture('user'),
    lifetimeMs: DEFAULT_API_REFRESH_MS,
    ask: (client, terms) => client.user({ username: 'Made Up' }, terms),
  },
  {
    name: 'the best scores of a player',
    route: 'GET /users/61/scores/best',
    json: () => fixture('user-best'),
    lifetimeMs: DEFAULT_API_REFRESH_MS,
    ask: (client, terms) => client.userBest(61, 100, terms),
  },
];

const ALLOWED = { allowExpired: true };

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(() => removeTempRoot(root));

describe.each(READS)('$name', (read) => {
  /** A client that had the answer at `had`, which has just expired; its requests until then. */
  async function expired(): Promise<ClientSetup & { had: number; before: number; value: unknown }> {
    const setup = setupClient(root);
    setup.website.on(read.route, () => ({ json: read.json() }));
    const had = setup.clock.time;
    const { value } = await read.ask(setup.client);
    setup.clock.time += read.lifetimeMs;
    return { ...setup, had, before: setup.website.sent.length, value };
  }

  it('is answered with its date while it is fresh, without a request', async () => {
    const { client, website, clock } = setupClient(root);
    website.on(read.route, () => ({ json: read.json() }));
    const had = clock.time;
    const first = await read.ask(client, ALLOWED);
    expect(first).toMatchObject({ fetchedAt: had, expired: null });
    expect(website.apiRequests()).toHaveLength(1);
    clock.time += read.lifetimeMs - 1;
    expect(await read.ask(client, ALLOWED)).toEqual(first);
    expect(website.apiRequests()).toHaveLength(1);
  });

  it('is asked for anew, though fresh, by a caller that refreshes', async () => {
    const { client, website, clock } = setupClient(root);
    website.on(read.route, () => ({ json: read.json() }));
    await read.ask(client);
    clock.time += 1;
    const newer = await read.ask(client, { refresh: true });
    expect(newer).toMatchObject({ fetchedAt: clock.time, expired: null });
    expect(website.apiRequests()).toHaveLength(2);
    expect(await read.ask(client)).toEqual(newer);
    website.offline = new TypeError('fetch failed');
    await expect(read.ask(client, { refresh: true })).rejects.toMatchObject({
      code: 'API_UNREACHABLE',
    });
  });

  it('is asked for once more when it has expired, and the newer answer is given', async () => {
    const { client, website, clock } = await expired();
    const newer = await read.ask(client, ALLOWED);
    expect(newer).toMatchObject({ fetchedAt: clock.time, expired: null });
    expect(website.apiRequests()).toHaveLength(2);
    expect(await read.ask(client, ALLOWED)).toEqual(newer);
    expect(website.apiRequests()).toHaveLength(2);
  });

  it.each([
    ['cannot be reached', 'API_UNREACHABLE', { offline: true }],
    ['answers an error', 'API_ERROR', { status: 503 }],
    ['refuses for too many requests', 'API_RATE_LIMITED', { status: 429 }],
  ] as const)('is the expired one, with its date, when the website %s', async (_, code, how) => {
    const { client, website, had, before, value } = await expired();
    if ('offline' in how) website.offline = new TypeError('fetch failed');
    else website.on(read.route, { status: how.status, json: {} });
    expect(await read.ask(client, ALLOWED)).toEqual({ value, fetchedAt: had, expired: code });
    // One try: a token, which has expired too after a day, or the question itself.
    expect(website.sent.length - before).toBeGreaterThan(0);
    expect(website.apiRequests().length).toBeLessThanOrEqual(2);
  });

  it('is the expired one when the website refuses the client id or secret', async () => {
    const { client, website, had, value } = await expired();
    website.on('POST /oauth/token', { status: 401, json: {} });
    website.on(read.route, { status: 401, json: {} });
    expect(await read.ask(client, ALLOWED)).toEqual({
      value,
      fetchedAt: had,
      expired: 'API_UNAUTHORIZED',
    });
    // The refusal is remembered: the next look costs no request.
    const { length } = website.sent;
    expect(await read.ask(client, ALLOWED)).toMatchObject({ value, expired: 'API_UNAUTHORIZED' });
    expect(website.sent).toHaveLength(length);
  });

  it('fails for a caller that does not allow an expired one, also beside one that does', async () => {
    const { client, website, value } = await expired();
    website.offline = new TypeError('fetch failed');
    const [refused, allowed] = await Promise.allSettled([
      read.ask(client),
      read.ask(client, ALLOWED),
    ]);
    expect(refused).toMatchObject({ status: 'rejected', reason: { code: 'API_UNREACHABLE' } });
    expect(allowed).toMatchObject({ status: 'fulfilled', value: { value } });
    await expect(read.ask(client, { allowExpired: false })).rejects.toMatchObject({
      code: 'API_UNREACHABLE',
    });
  });

  it('fails when nothing was kept', async () => {
    const { client, website } = setupClient(root);
    website.offline = new TypeError('fetch failed');
    await expect(read.ask(client, ALLOWED)).rejects.toMatchObject({ code: 'API_UNREACHABLE' });
    expect(website.sent).toHaveLength(1);
  });

  it('is not given once the website says there is none, then or later', async () => {
    const { client, website, before } = await expired();
    website.on(read.route, { status: 404, json: { error: null } });
    const definite = read.ask(client, ALLOWED);
    if (read.name === 'a beatmap') {
      expect(await definite).toMatchObject({ value: null, expired: null });
    } else {
      await expect(definite).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    expect(website.sent.length).toBeGreaterThan(before);
    website.offline = new TypeError('fetch failed');
    const later = await read.ask(client, ALLOWED).catch((error: unknown) => error);
    expect(later).not.toHaveProperty('value', expect.anything());
  });

  it.each([
    ['a page', { bytes: new TextEncoder().encode('<html>Not Found</html>') }],
    ['an empty body', {}],
    ['JSON that is not the API’s', { json: { message: 'no route' } }],
    ['JSON of no object', { json: 'error' }],
  ])('is the expired one after a 404 of another server: %s', async (_, body) => {
    const { client, website, had, value } = await expired();
    website.on(read.route, { status: 404, ...body });
    const old = { value, fetchedAt: had, expired: 'API_ERROR' };
    expect(await read.ask(client, ALLOWED)).toEqual(old);
    // Nothing was kept of it, and what was kept is still there.
    expect(await read.ask(client, ALLOWED)).toEqual(old);
    await expect(read.ask(client)).rejects.toMatchObject({ code: 'API_ERROR' });
  });

  describe('that the website is asked for and has not given yet', () => {
    /** Holds the website's answer back until `answerNow` is called. */
    function slow(website: ClientSetup['website']): { answerNow: () => void } {
      let answerNow = (): void => {};
      const newer = new Promise<void>((resolve) => {
        answerNow = resolve;
      });
      website.on(read.route, async () => {
        await newer;
        return { json: read.json() };
      });
      return { answerNow: () => answerNow() };
    }

    it('is waited for, however long the website takes, by a caller that sets no end', async () => {
      const { client, website, clock, before } = await expired();
      const { answerNow } = slow(website);
      const heard = vi.fn();
      const asked = read.ask(client, ALLOWED).finally(heard);
      await until(() => website.sent.length > before);
      await clock.advance(19_000);
      expect(heard).not.toHaveBeenCalled();
      answerNow();
      expect(await asked).toMatchObject({ fetchedAt: clock.time, expired: null });
    });

    it('is waited for while our own limit holds the request back', async () => {
      const { client, clock, limiter } = await expired();
      limiter.pauseFor(45_000);
      const asked = read.ask(client, ALLOWED);
      await until(() => clock.sleepers > 0);
      await clock.advance(45_000);
      expect(await asked).toMatchObject({ fetchedAt: clock.time, expired: null });
    });

    it('is the expired one at the end its caller sets, and the newer one after without another request', async () => {
      const { client, website, clock, had, before, value } = await expired();
      const { answerNow } = slow(website);
      const heard = vi.fn();
      const asked = read.ask(client, { ...ALLOWED, withinMs: 12_000 }).finally(heard);
      await until(() => website.sent.length > before && clock.sleepers > 0);
      await clock.advance(11_999);
      expect(heard).not.toHaveBeenCalled();
      await clock.advance(1);
      expect(await asked).toEqual({ value, fetchedAt: had, expired: 'API_UNREACHABLE' });
      const patient = read.ask(client);
      answerNow();
      expect(await patient).toMatchObject({ expired: null });
      expect(await read.ask(client, ALLOWED)).toMatchObject({ expired: null });
      expect(website.apiRequests()).toHaveLength(2);
    });

    it('fails at the end its caller sets when none is kept or an expired one is not allowed', async () => {
      const { client, clock, website, before } = await expired();
      slow(website);
      const strict = read.ask(client, { withinMs: 5_000 });
      const refused = expect(strict).rejects.toMatchObject({ code: 'API_UNREACHABLE' });
      await until(() => website.sent.length > before && clock.sleepers > 0);
      await clock.advance(5_000);
      await refused;
      await rm(root, { recursive: true });
      const missing = read.ask(client, { ...ALLOWED, withinMs: 5_000 });
      const lost = expect(missing).rejects.toMatchObject({ code: 'API_UNREACHABLE' });
      await until(() => clock.sleepers > 0);
      await clock.advance(5_000);
      await lost;
      expect(website.apiRequests()).toHaveLength(2);
    });

    it('is the fresh one for a caller without any time left', async () => {
      const { client, website, clock } = setupClient(root);
      website.on(read.route, () => ({ json: read.json() }));
      const first = await read.ask(client);
      const asked = read.ask(client, { ...ALLOWED, withinMs: 0 });
      await clock.advance(0);
      expect(await asked).toEqual(first);
      expect(website.apiRequests()).toHaveLength(1);
    });
  });

  it('is not answered without credentials, fresh or expired', async () => {
    const { client, website, clock } = setupClient(root);
    website.on(read.route, () => ({ json: read.json() }));
    await read.ask(client);
    await client.disconnect();
    await expect(read.ask(client, ALLOWED)).rejects.toMatchObject({ code: 'API_NOT_CONFIGURED' });
    clock.time += read.lifetimeMs;
    await expect(read.ask(client, ALLOWED)).rejects.toMatchObject({ code: 'API_NOT_CONFIGURED' });
  });

  it('is not answered when the credentials go while the website is asked', async () => {
    const { client, website } = await expired();
    website.on('POST /oauth/token', async () => {
      await client.disconnect();
      throw new TypeError('fetch failed');
    });
    website.on(read.route, async () => {
      await client.disconnect();
      throw new TypeError('fetch failed');
    });
    await expect(read.ask(client, ALLOWED)).rejects.toMatchObject({ code: 'API_NOT_CONFIGURED' });
  });

  it.each([
    ['of another format', (file: string) => JSON.stringify({ ...JSON.parse(file), version: 99 })],
    ['damaged', (file: string) => file.slice(0, -10)],
  ])('counts as missing in a file %s', async (_, spoil) => {
    const { client, website } = await expired();
    const files = await readdir(root);
    for (const name of files) {
      const file = path.join(root, name);
      await writeFile(file, spoil(await readFile(file, 'utf-8')));
    }
    website.offline = new TypeError('fetch failed');
    await expect(read.ask(client, ALLOWED)).rejects.toMatchObject({ code: 'API_UNREACHABLE' });
  });
});

it('gives no expired “the website has no such beatmap” in place of an answer', async () => {
  const { client, website, clock } = setupClient(root);
  await client.beatmap(MD5);
  clock.time += 30 * DAY;
  website.offline = new TypeError('fetch failed');
  await expect(client.beatmap(MD5, ALLOWED)).rejects.toMatchObject({ code: 'API_UNREACHABLE' });
});
