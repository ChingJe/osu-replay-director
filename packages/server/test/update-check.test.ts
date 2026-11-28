import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTurn, until } from '../../../test-support/timing.ts';
import type { FetchLike } from '../src/net/http.ts';
import { SettingsStore } from '../src/settings/store.ts';
import {
  CHECK_INTERVAL_MS,
  LATEST_RELEASE_API_URL,
  MANUAL_INTERVAL_MS,
  RELEASES_URL,
  REQUEST_TIMEOUT_MS,
  RETRY_INTERVAL_MS,
  createUpdateService,
  updateCheckEnabled,
} from '../src/settings/update-check.ts';

/** A `FetchLike` that answers from a script and records what it was asked. */
function scriptedFetch(answers: (() => Response | Promise<Response>)[]) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, headers: init.headers });
    const next = answers.shift();
    if (next === undefined) throw new Error('more requests than the test expected');
    const response = await next();
    return { status: response.status, headers: response.headers, body: response.body };
  };
  return { fetch, calls };
}

const release =
  (tag: string, extra: object = {}) =>
  () =>
    new Response(JSON.stringify({ tag_name: tag, ...extra }), { status: 200 });

let folder: string;
let file: string;
let clock: number;
let switchOn: boolean;
const logged: string[] = [];

beforeEach(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), 'ord-update-'));
  file = path.join(folder, 'update-check.json');
  clock = 1_000_000_000_000;
  switchOn = true;
  logged.length = 0;
});
afterEach(async () => {
  vi.useRealTimers();
  await rm(folder, { recursive: true, force: true });
});

function service(fetch: FetchLike | null, currentVersion = '0.1.0') {
  return createUpdateService({
    file,
    currentVersion,
    enabled: async () => switchOn,
    fetch,
    now: () => clock,
    log: (message) => logged.push(message),
  });
}

/** Stops the timers the request's time limit uses; file input and output stay real. */
function fakeTimers(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
}

describe('the update check', () => {
  it('reports a newer release with a link built from its tag', async () => {
    const { fetch, calls } = scriptedFetch([release('v0.2.0', { html_url: 'https://evil.test/' })]);
    const status = await service(fetch).check(false);
    expect(status.enabled).toBe(true);
    expect(status.available).toEqual({ version: '0.2.0', url: `${RELEASES_URL}/tag/v0.2.0` });
    expect(status.checkedAt).toBe(clock);
    expect(status.failed).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(LATEST_RELEASE_API_URL);
    // Only what the request needs: no identity beyond the application's version.
    expect(Object.keys(calls[0]?.headers ?? {}).sort()).toEqual([
      'Accept',
      'User-Agent',
      'X-GitHub-Api-Version',
    ]);
    expect(calls[0]?.headers['User-Agent']).toBe('osu-replay-director/0.1.0');
  });

  it('builds the link from the trimmed tag', async () => {
    const { fetch } = scriptedFetch([release(' v0.2.0 ')]);
    expect((await service(fetch).check(false)).available?.url).toBe(`${RELEASES_URL}/tag/v0.2.0`);
  });

  it('says nothing is available for the same, an older or an unreadable release', async () => {
    for (const tag of ['v0.1.0', 'v0.0.9', '0.1.0-beta.1']) {
      const { fetch } = scriptedFetch([release(tag)]);
      expect((await service(fetch).check(true)).available, tag).toBeNull();
      clock += MANUAL_INTERVAL_MS;
    }
    const { fetch } = scriptedFetch([release('nightly')]);
    const status = await service(fetch).check(true);
    expect(status.available).toBeNull();
    expect(status.failed).toBe(true);
  });

  it('ignores a prerelease and a draft', async () => {
    for (const extra of [{ prerelease: true }, { draft: true }]) {
      const { fetch } = scriptedFetch([release('v9.0.0', extra)]);
      const status = await service(fetch).check(true);
      expect(status, JSON.stringify(extra)).toMatchObject({ available: null, failed: false });
    }
  });

  it('treats a project without releases (404) as an answer, not a failure', async () => {
    const { fetch } = scriptedFetch([() => new Response('{}', { status: 404 })]);
    const status = await service(fetch).check(false);
    expect(status).toMatchObject({ available: null, failed: false, checkedAt: clock });
  });

  it('sends no request while the check is off, not even a manual one', async () => {
    const { fetch, calls } = scriptedFetch([]);
    const updates = service(fetch);
    switchOn = false;
    expect((await updates.check(false)).enabled).toBe(false);
    await updates.check(true);
    expect(calls).toHaveLength(0);
  });

  it('sends no request in a build without a feed', async () => {
    const status = await service(null).check(true);
    expect(status).toMatchObject({ enabled: true, available: null, checkedAt: null });
  });

  it('asks at most once a day, but a manual check asks again after a minute', async () => {
    const { fetch, calls } = scriptedFetch([
      release('v0.2.0'),
      release('v0.3.0'),
      release('v0.4.0'),
    ]);
    const updates = service(fetch);
    await updates.check(false);
    clock += CHECK_INTERVAL_MS - 1;
    expect((await updates.check(false)).available?.version).toBe('0.2.0');
    expect(calls).toHaveLength(1);
    clock += 1;
    expect((await updates.check(false)).available?.version).toBe('0.3.0');
    expect(calls).toHaveLength(2);
    // "Check now" right after: not within a minute of the last attempt.
    clock += MANUAL_INTERVAL_MS - 1;
    expect((await updates.check(true)).available?.version).toBe('0.3.0');
    expect(calls).toHaveLength(2);
    clock += 1;
    expect((await updates.check(true)).available?.version).toBe('0.4.0');
    expect(calls).toHaveLength(3);
  });

  it('keeps the day across restarts', async () => {
    const first = scriptedFetch([release('v0.2.0')]);
    await service(first.fetch).check(false);
    const second = scriptedFetch([]);
    const status = await service(second.fetch).check(false);
    expect(second.calls).toHaveLength(0);
    expect(status.available?.version).toBe('0.2.0');
  });

  it('fails silently: the failure is logged and shown only as failed, and is retried after an hour', async () => {
    const { fetch, calls } = scriptedFetch([
      () => {
        throw new TypeError('fetch failed: getaddrinfo ENOTFOUND api.github.com');
      },
      () => new Response('rate limited', { status: 403 }),
      release('v0.2.0'),
    ]);
    const updates = service(fetch);
    const failed = await updates.check(false);
    expect(failed).toMatchObject({ failed: true, available: null, checkedAt: null });
    // The log names the kind of failure, not the network error's own text.
    expect(logged.join('\n')).not.toContain('ENOTFOUND');
    clock += RETRY_INTERVAL_MS - 1;
    await updates.check(false);
    expect(calls).toHaveLength(1);
    clock += 1;
    expect((await updates.check(false)).failed).toBe(true);
    expect(calls).toHaveLength(2);
    clock += RETRY_INTERVAL_MS;
    expect(await updates.check(false)).toMatchObject({
      failed: false,
      available: { version: '0.2.0' },
    });
  });

  it('keeps what an earlier check found when a later one fails', async () => {
    const { fetch } = scriptedFetch([release('v0.2.0'), () => new Response('', { status: 500 })]);
    const updates = service(fetch);
    await updates.check(true);
    clock += MANUAL_INTERVAL_MS;
    const status = await updates.check(true);
    expect(status).toMatchObject({ failed: true, available: { version: '0.2.0' } });
  });

  it('gives up on an answer that is too large', async () => {
    const huge = () =>
      new Response(new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(64 * 1024)) }), {
        status: 200,
      });
    const { fetch } = scriptedFetch([huge]);
    const status = await service(fetch).check(true);
    expect(status.failed).toBe(true);
  });

  it('gives up after 10 seconds on a request that never answers', async () => {
    const fetch: FetchLike = () => new Promise(() => {});
    const updates = service(fetch);
    // The state file is read first (real input and output), then the clock is stopped.
    await updates.status();
    fakeTimers();
    const done = updates.check(false);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
    let finished = false;
    void done.then(() => {
      finished = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(finished).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await done).toMatchObject({ failed: true });
    // A later check is not held up by the one that gave up.
    clock += RETRY_INTERVAL_MS;
    const { fetch: working } = scriptedFetch([release('v0.2.0')]);
    expect(await service(working).check(false)).toMatchObject({ failed: false });
  });

  it('gives up on a body that stalls, lets it go, and is not stuck afterwards', async () => {
    let cancelled = false;
    const stalled = () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"tag_name":'));
        },
        cancel() {
          cancelled = true;
        },
      });
    const fetch: FetchLike = async () => ({
      status: 200,
      headers: new Headers(),
      body: stalled(),
    });
    const updates = service(fetch);
    await updates.status();
    fakeTimers();
    const first = updates.check(false);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    expect(await first).toMatchObject({ failed: true, available: null });
    expect(cancelled).toBe(true);
    // The same service asks again an hour later: nothing stayed marked as under way.
    clock += RETRY_INTERVAL_MS;
    const second = updates.check(false);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    expect(await second).toMatchObject({ failed: true });
  });

  it('shares one request between calls made together', async () => {
    let answer!: (response: Response) => void;
    const { fetch, calls } = scriptedFetch([() => new Promise<Response>((r) => (answer = r))]);
    const updates = service(fetch);
    const both = Promise.all([updates.check(false), updates.check(true)]);
    await until(() => calls.length === 1, { what: 'the shared request to go out' });
    // Both calls read the same stored state, so the second is past the point where it would start
    // a request of its own once the turn ends; the answer comes only after that.
    await nextTurn();
    answer(new Response(JSON.stringify({ tag_name: 'v0.2.0' }), { status: 200 }));
    const [a, b] = await both;
    expect(calls).toHaveLength(1);
    expect(a.available?.version).toBe('0.2.0');
    expect(b.available?.version).toBe('0.2.0');
  });

  it('remembers the version the user dismissed', async () => {
    const { fetch } = scriptedFetch([release('v0.2.0')]);
    const updates = service(fetch);
    await updates.check(false);
    expect((await updates.dismiss('0.2.0')).dismissedVersion).toBe('0.2.0');
    expect((await service(null).status()).dismissedVersion).toBe('0.2.0');
  });

  it('starts again from a damaged or foreign state file, and rebuilds the link from the stored tag', async () => {
    await writeFile(file, '{ not json');
    expect(await service(null).status()).toMatchObject({ enabled: true, available: null });
    expect(logged.length).toBeGreaterThan(0);
    // A link stored in the file is not used: the page is built from the tag.
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        latestTag: 'v9.0.0',
        latest: { version: '9.0.0', url: 'https://evil.test/x' },
      }),
    );
    expect((await service(null).status()).available).toEqual({
      version: '9.0.0',
      url: `${RELEASES_URL}/tag/v9.0.0`,
    });
    await writeFile(file, JSON.stringify({ version: 1, latestTag: 'not a version' }));
    expect((await service(null).status()).available).toBeNull();
    await writeFile(file, JSON.stringify({ version: 2, latestTag: 'v9.0.0' }));
    expect((await service(null).status()).available).toBeNull();
  });

  it('shows no update when the running version is not a version', async () => {
    const { fetch } = scriptedFetch([release('v0.2.0')]);
    expect((await service(fetch, 'dev').check(true)).available).toBeNull();
  });
});

describe('the switch', () => {
  it('is on unless the settings of this computer say false', () => {
    expect(updateCheckEnabled(null)).toBe(true);
    expect(updateCheckEnabled({})).toBe(true);
    expect(updateCheckEnabled({ updateCheck: 'no' })).toBe(true);
    expect(updateCheckEnabled({ updateCheck: false })).toBe(false);
    expect(updateCheckEnabled({ updateCheck: true })).toBe(true);
  });

  it('survives a lost or damaged state file, because it is not kept there', async () => {
    const store = new SettingsStore({
      portableFile: () => path.join(folder, 'portable.json'),
      machineFile: path.join(folder, 'machine.json'),
      warn: () => {},
    });
    await store.write('machine', { updateCheck: false });
    const updates = createUpdateService({
      file,
      currentVersion: '0.1.0',
      enabled: async () => updateCheckEnabled((await store.read(true)).machine),
      fetch: null,
      log: () => {},
    });
    expect((await updates.status()).enabled).toBe(false);
    await writeFile(file, '{ damaged');
    const again = createUpdateService({
      file,
      currentVersion: '0.1.0',
      enabled: async () => updateCheckEnabled((await store.read(true)).machine),
      fetch: null,
      log: () => {},
    });
    expect((await again.status()).enabled).toBe(false);
    expect(JSON.parse(await readFile(path.join(folder, 'machine.json'), 'utf8')).settings).toEqual({
      updateCheck: false,
    });
  });
});
