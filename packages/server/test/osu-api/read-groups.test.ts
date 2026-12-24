/** The reads of a group: they wait for the request limit, and those not sent can be taken back. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OSU_API_REQUESTS_PER_MINUTE } from '@ord/core';
import {
  makeTempRoot,
  removeTempRoot,
  setupClient,
} from '../../../../test-support/website-application.ts';
import type { ClientSetup } from '../../../../test-support/website-application.ts';
import { until } from '../../../../test-support/timing.ts';

const BEATMAP = 9000001;

let root: string;
let app: ClientSetup;

beforeEach(async () => {
  root = await makeTempRoot();
  app = setupClient(root);
  app.website.on(`GET /beatmaps/${BEATMAP}/scores`, { json: { scores: [] } });
});

afterEach(() => removeTempRoot(root));

const read = (mods: string, group?: string) =>
  app.client.leaderboard(BEATMAP, [mods], 50, group === undefined ? {} : { group });

/** Resolves once `ask` has put `count` requests to the limit. */
async function queued<T>(count: number, ask: () => T): Promise<T> {
  const acquire = vi.spyOn(app.limiter, 'acquire');
  const asked = ask();
  await until(() => acquire.mock.calls.length >= count);
  acquire.mockRestore();
  return asked;
}

/** Fills the minute, the token's request included. */
async function filled(): Promise<void> {
  for (let i = 1; i < OSU_API_REQUESTS_PER_MINUTE; i++) await read(`A${i}`);
}

describe('the reads of a group', () => {
  it('that wait are sent in no case once taken back, and the group can read again', async () => {
    await filled();
    const sent = app.website.apiRequests().length;
    const { waiting, other } = await queued(3, () => ({
      waiting: [read('HD', 'update'), read('DT', 'update')],
      other: read('HR', 'another'),
    }));
    const outcomes = Promise.allSettled(waiting);
    await app.client.dropReads('update');
    expect((await outcomes).map(({ status }) => status)).toEqual(['rejected', 'rejected']);
    const { again } = await queued(1, () => ({ again: read('FL', 'update') }));
    await app.clock.runAll();
    await Promise.all([other, again]);
    expect(app.website.apiRequests().slice(sent)).toEqual([
      expect.stringContaining('=HR'),
      expect.stringContaining('=FL'),
    ]);
  });

  it('wait past the longest wait of a read, which others are refused at', async () => {
    await filled();
    const { ahead } = await queued(OSU_API_REQUESTS_PER_MINUTE, () => ({
      ahead: Array.from({ length: OSU_API_REQUESTS_PER_MINUTE }, (_, i) => read(`B${i}`, 'update')),
    }));
    await expect(read('EZ')).rejects.toMatchObject({ code: 'API_RATE_LIMITED' });
    const { patient } = await queued(1, () => ({ patient: read('NF', 'update') }));
    await app.clock.runAll();
    await expect(patient).resolves.toMatchObject({ expired: null });
    await Promise.all(ahead);
  });
});
