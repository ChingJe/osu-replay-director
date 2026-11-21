import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { UpdateStatus } from '@ord/core';
import type { UpdateService } from '@ord/server';
import { createDispatcher } from '../src/dispatcher.ts';
import type { IpcHandlers } from '../src/dispatcher.ts';
import { fileUpdateFeed, updateFeedFor } from '../src/update-feed.ts';
import { createUpdateHandlers } from '../src/update-handlers.ts';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-update-handlers-'));
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe('updates channels', () => {
  function setup() {
    // The service is tested in the server's tests; here it only has to remember what it is told.
    let status: UpdateStatus = {
      enabled: true,
      currentVersion: '0.1.0',
      available: null,
      dismissedVersion: null,
      checkedAt: null,
      failed: false,
      releasesUrl: 'https://example.test/releases',
    };
    const updates: UpdateService = {
      status: async () => status,
      check: async () => status,
      configure: async (enabled) => (status = { ...status, enabled }),
      dismiss: async (version) => (status = { ...status, dismissedVersion: version }),
    };
    const handlers = createUpdateHandlers({ updates });
    return createDispatcher(handlers as IpcHandlers);
  }

  it('answer with the state and keep the switch', async () => {
    const dispatch = setup();
    const status = await dispatch('updates.status', {});
    expect(status).toMatchObject({ ok: true, value: { enabled: true, currentVersion: '0.1.0' } });
    const off = await dispatch('updates.configure', { enabled: false });
    expect(off).toMatchObject({ ok: true, value: { enabled: false } });
    expect(await dispatch('updates.dismiss', { version: '0.2.0' })).toMatchObject({
      ok: true,
      value: { dismissedVersion: '0.2.0' },
    });
  });

  it('refuse requests of the wrong shape', async () => {
    const dispatch = setup();
    for (const [channel, request] of [
      ['updates.status', { extra: 1 }],
      ['updates.check', {}],
      ['updates.check', { manual: 'yes' }],
      ['updates.configure', { enabled: 1 }],
      ['updates.dismiss', { version: '' }],
      ['updates.dismiss', { version: 'x'.repeat(65) }],
      ['updates.dismiss', { version: 3 }],
    ] as const) {
      expect(
        await dispatch(channel, request),
        `${channel} ${JSON.stringify(request)}`,
      ).toMatchObject({
        ok: false,
        error: { code: 'BAD_REQUEST' },
      });
    }
  });
});

describe('the update feed', () => {
  it('is the network in a packaged build and nothing in a development build', () => {
    expect(updateFeedFor(true, { ORD_TEST_UPDATE_RESPONSE: '/x' })).toBeUndefined();
    expect(updateFeedFor(false, {})).toBeNull();
  });

  it('answers from the file the tests name, in a development build only', async () => {
    const file = path.join(root, 'release.json');
    await writeFile(file, JSON.stringify({ tag_name: 'v9.9.9' }));
    const feed = updateFeedFor(false, { ORD_TEST_UPDATE_RESPONSE: file });
    expect(feed).not.toBeNull();
    const response = await fileUpdateFeed(file)('https://example.test/', {
      method: 'GET',
      headers: {},
      signal: new AbortController().signal,
    });
    expect(response.status).toBe(200);
  });
});
