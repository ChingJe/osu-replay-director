/** What becomes of a play's questions to the website, and when each is asked again. */
import { describe, expect, it, vi } from 'vitest';
import type { ApiErrorCode, OrdBridge } from '@ord/core';
import { until } from '../../../test-support/timing.ts';
import { websiteAnswer } from '../../../test-support/website-answer.ts';
import { PlayWebsite, isWanting } from '../src/playback/play-website.ts';

type Reply = { value: unknown } | { code: ApiErrorCode } | Error;

/** The four kinds of data, each with a question and a made-up value; as if all were of one kind. */
type Kind = readonly ['osuApi.beatmap', { md5: string }, unknown];
const KINDS = [
  ['osuApi.beatmap', { md5: 'ab'.repeat(16) }, { beatmapId: 42 }],
  ['osuApi.leaderboard', { beatmapId: 42, mods: ['HD'], limit: 100 }, { scores: [] }],
  ['osuApi.user', { username: 'Made Up' }, { userId: 7 }],
  ['osuApi.userBest', { userId: 7, limit: 100 }, [{ scoreId: 1 }]],
] as unknown as readonly [Kind, Kind, ...Kind[]];

/** The time of day of these tests: what is dated 500 is long past its lifetime then. */
const NOW = 100 * 24 * 3600_000;
/** Longer than the lifetime of every kind of answer. */
const LONG = 40 * 24 * 3600_000;

/** The application answering `reply` now, in `state`; and the time, which a test moves. */
function application() {
  const app = {
    state: 'connected' as string | null,
    reply: { code: 'API_UNREACHABLE' } as Reply | Promise<Reply>,
    time: 0,
    date: NOW,
    asked: [] as unknown[],
    looks: 0,
  };
  const invoke = async (channel: string, request: unknown) => {
    if (channel === 'osuApi.status') {
      app.looks++;
      return app.state === null
        ? { ok: false, error: { code: 'INTERNAL', message: 'x' } }
        : { ok: true, value: { state: app.state } };
    }
    app.asked.push(request);
    const reply = await app.reply;
    if (reply instanceof Error) throw reply;
    return 'code' in reply
      ? { ok: false, error: { ...reply, message: 'x' } }
      : { ok: true, value: reply.value };
  };
  const website = new PlayWebsite(
    { invoke } as unknown as OrdBridge,
    () => app.time,
    () => app.date,
  );
  return { app, website };
}

describe.each(KINDS)('%s', (channel, question, value) => {
  const fresh = { value: websiteAnswer(value, NOW) };
  const expired = { value: websiteAnswer(value, 500, 'API_UNREACHABLE') };

  it('is fresh, with its date, and not asked for again', async () => {
    const { app, website } = application();
    app.reply = fresh;
    const told = { state: 'fresh', value, fetchedAt: NOW };
    expect(website.known(channel, question)).toBeNull();
    expect(await website.have(channel, question)).toEqual(told);
    app.time = 10 * 3600_000;
    website.forgetTries();
    expect(website.isSettled(channel, question)).toBe(true);
    expect(await website.have(channel, question)).toEqual(told);
    expect(website.known(channel, question)).toEqual(told);
    expect(app.asked).toEqual([{ ...question, allowExpired: true }]);
  });

  it('is expired, with its date and why there is no newer one, and asked for again', async () => {
    const { app, website } = application();
    app.reply = expired;
    const told = { state: 'expired', value, fetchedAt: 500, reason: 'unreachable' };
    expect(await website.have(channel, question)).toEqual(told);
    app.time = 29_999;
    await website.have(channel, question);
    expect(app.asked).toHaveLength(1);
    app.time = 30_000;
    app.reply = { value: websiteAnswer(value, NOW) };
    const again = website.have(channel, question);
    // The expired one stays while a newer one is asked for.
    expect(website.known(channel, question)).toEqual(told);
    expect(await again).toMatchObject({ state: 'fresh', fetchedAt: NOW });
    expect(app.asked).toHaveLength(2);
  });

  it('stays the expired one when the website and the cache have nothing any more', async () => {
    const { app, website } = application();
    app.reply = expired;
    await website.have(channel, question);
    app.reply = { code: 'API_UNAUTHORIZED' };
    website.forgetTries();
    expect(await website.have(channel, question)).toEqual({
      state: 'expired',
      value,
      fetchedAt: 500,
      reason: 'refused',
    });
  });

  it('stays in hand, as expired, past its lifetime when nothing can be had', async () => {
    const { app, website } = application();
    app.reply = fresh;
    await website.have(channel, question);
    app.date += LONG;
    app.reply = { code: 'API_UNREACHABLE' };
    expect(await website.have(channel, question)).toEqual({
      state: 'expired',
      value,
      fetchedAt: NOW,
      reason: 'unreachable',
    });
  });

  it('is not replaced by the older one a job was given at its start', async () => {
    const { app, website } = application();
    app.reply = fresh;
    await website.have(channel, question);
    const job = website.forJob(30_000);
    app.date += LONG;
    app.reply = { value: websiteAnswer(value, app.date) };
    await website.have(channel, question);
    website.take(job);
    expect(website.known(channel, question)).toMatchObject({ state: 'fresh', fetchedAt: app.date });
  });

  it('stays the newer one when an older one is given by the cache', async () => {
    const { app, website } = application();
    app.reply = fresh;
    await website.have(channel, question);
    app.date += 2 * 3600_000 + LONG;
    app.reply = expired;
    expect(await website.have(channel, question)).toEqual({
      state: 'expired',
      value,
      fetchedAt: NOW,
      reason: 'unreachable',
    });
  });

  it('gives way to an older one once its own date is yet to come', async () => {
    const { app, website } = application();
    app.reply = fresh;
    await website.have(channel, question);
    // The clock was put back.
    app.date = NOW - 3600_000;
    app.reply = { value: websiteAnswer(value, app.date) };
    expect(await website.have(channel, question)).toMatchObject({
      state: 'fresh',
      fetchedAt: app.date,
    });
  });

  it('gives way to the one that has just come though that is dated a little after now', async () => {
    const { app, website } = application();
    app.reply = fresh;
    await website.have(channel, question);
    app.date += LONG;
    const newest = app.date + 1;
    app.reply = { value: websiteAnswer(value, newest) };
    await website.have(channel, question);
    app.date = newest;
    expect(website.known(channel, question)).toMatchObject({ state: 'fresh', fetchedAt: newest });
  });

  it('is not replaced by one a job had from here before it was asked again', async () => {
    const { app, website } = application();
    app.reply = fresh;
    await website.have(channel, question);
    const again = async (reply: Reply) => {
      website.lookAgain();
      website.forgetTries();
      app.reply = reply;
      await website.have(channel, question);
    };
    // A failure that the job is given along with the answer, which then comes after all.
    await again({ code: 'API_UNREACHABLE' });
    const job = website.forJob(30_000);
    app.date += 600_000;
    const newest = app.date;
    await again({ value: websiteAnswer(value, newest) });
    website.take(job);
    expect(website.known(channel, question)).toMatchObject({ state: 'fresh', fetchedAt: newest });
    app.date += LONG;
    expect(website.known(channel, question)).not.toMatchObject({ reason: 'unreachable' });
  });

  it('is none when the website says so, and not asked for again', async () => {
    const { app, website } = application();
    app.reply = expired;
    await website.have(channel, question);
    app.reply =
      channel === 'osuApi.beatmap' ? { value: websiteAnswer(null, NOW) } : { code: 'NOT_FOUND' };
    website.forgetTries();
    expect(await website.have(channel, question)).toEqual({ state: 'none', fetchedAt: NOW });
    website.forgetTries();
    await website.have(channel, question);
    expect(app.asked).toHaveLength(2);
  });

  it('is missing when it was none long ago and cannot be asked again', async () => {
    const { app, website } = application();
    app.reply = { value: websiteAnswer(null, NOW) };
    expect(await website.have(channel, question)).toEqual({ state: 'none', fetchedAt: NOW });
    app.date += LONG;
    app.reply = { code: 'API_UNREACHABLE' };
    expect(await website.have(channel, question)).toEqual({
      state: 'missing',
      reason: 'unreachable',
    });
  });

  it.each([
    ['API_UNREACHABLE', 'unreachable'],
    ['API_UNAUTHORIZED', 'refused'],
    ['API_NOT_CONFIGURED', 'notConfigured'],
    ['API_RATE_LIMITED', 'other'],
    ['API_ERROR', 'other'],
  ] as const)('is missing after %s, and says why', async (code, reason) => {
    const { app, website } = application();
    app.reply = { code };
    expect(await website.have(channel, question)).toEqual({ state: 'missing', reason });
    app.time = 29_999;
    await website.have(channel, question);
    expect(app.asked).toHaveLength(1);
    website.forgetTries();
    app.reply = fresh;
    expect(await website.have(channel, question)).toMatchObject({ state: 'fresh' });
  });

  it('is one request however many ask at once', async () => {
    const { app, website } = application();
    app.reply = fresh;
    const asks = [website.have(channel, question), website.have(channel, question)];
    expect(website.isPending(channel, question)).toBe(true);
    await Promise.all(asks);
    expect(website.isPending(channel, question)).toBe(false);
    expect(app.asked).toHaveLength(1);
  });
});

describe('the questions of a play', () => {
  const ask = (website: PlayWebsite) => website.have(KINDS[0][0], KINDS[0][1]);

  it.each([
    ['notConfigured', 'notConfigured'],
    ['newerFile', 'newerFile'],
    ['keychainUnavailable', 'keychainUnavailable'],
    [null, 'other'],
  ] as const)('are not asked while the osu! API is %s', async (state, reason) => {
    const { app, website } = application();
    app.state = state;
    expect(await ask(website)).toEqual({ state: 'missing', reason });
    expect(app.asked).toEqual([]);
    // It is connected meanwhile: asked at the next need.
    app.state = 'connected';
    app.reply = { value: websiteAnswer(KINDS[0][2], NOW) };
    website.forgetTries();
    expect(await ask(website)).toMatchObject({ state: 'fresh' });
  });

  it('look once whether the osu! API is connected', async () => {
    const { app, website } = application();
    await Promise.all(KINDS.map(([channel, question]) => website.have(channel, question)));
    website.forgetTries();
    await ask(website);
    expect(app.looks).toBe(1);
  });

  it('are missing after a call that throws', async () => {
    const { app, website } = application();
    app.reply = new Error('gone');
    expect(await ask(website)).toEqual({ state: 'missing', reason: 'other' });
  });

  it('are not asked by a renewal where nothing was ever had', async () => {
    const { app, website } = application();
    const [channel, question] = KINDS[0];
    await website.renew(channel, question);
    expect(app.asked).toEqual([]);
    await ask(website);
    app.time = 30_000;
    expect(website.isDue(channel, question)).toBe(false);
    await website.renew(channel, question);
    expect(app.asked).toHaveLength(1);
  });

  it('tell that one is being asked before it is answered', async () => {
    const { app, website } = application();
    let answer: (reply: Reply) => void = () => {};
    app.reply = new Promise((resolve) => (answer = resolve));
    const heard = vi.fn();
    website.onAsking(heard);
    const asked = ask(website);
    expect(heard).toHaveBeenCalledTimes(1);
    answer({ code: 'API_ERROR' });
    await asked;
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('tell of another answer, and not of the same one again', async () => {
    const { app, website } = application();
    const heard: string[] = [];
    website.onAnswer((channel) => heard.push(channel));
    app.reply = { value: websiteAnswer(KINDS[0][2], 500, 'API_UNREACHABLE') };
    await ask(website);
    website.forgetTries();
    await ask(website);
    expect(app.asked).toHaveLength(2);
    expect(heard).toEqual(['osuApi.beatmap']);
  });
});

it.each([
  ['notConfigured', false],
  ['keychainUnavailable', false],
  ['newerFile', false],
  ['unreachable', true],
  ['refused', true],
  ['other', true],
] as const)('a part missing for %s is worth asking again: %s', (reason, worth) => {
  expect(isWanting({ state: 'missing', reason })).toBe(worth);
});

describe('the questions of a job', () => {
  const [channel, question, value] = KINDS[0];
  const [boards, board, scores] = KINDS[1];
  const fresh = (of: unknown) => ({ value: websiteAnswer(of, NOW) });

  it('are those of the play: what is fresh is not asked again, the rest is, in the time left', async () => {
    const { app, website } = application();
    app.reply = fresh(value);
    await website.have(channel, question);
    app.reply = { code: 'API_UNREACHABLE' };
    await website.have(boards, board);
    app.asked.length = 0;
    const job = website.forJob(30_000);
    expect(await job.have(channel, question)).toMatchObject({ state: 'fresh' });
    app.time += 12_000;
    await job.have(boards, board);
    expect(app.asked).toEqual([{ ...board, allowExpired: true, withinMs: 18_000 }]);
    app.time += 60_000;
    expect(job.leftMs).toBe(0);
    // Asked once by the job, however short ago.
    await job.have(boards, board);
    expect(app.asked).toHaveLength(2);
    expect(app.asked[1]).toMatchObject({ withinMs: 0 });
  });

  it('change nothing of the play until it takes what the job was told', async () => {
    const { app, website } = application();
    app.reply = { code: 'API_ERROR' };
    await website.have(channel, question);
    const heard = vi.fn();
    website.onAnswer(heard);
    const job = website.forJob(30_000);
    app.reply = fresh(value);
    await job.have(channel, question);
    app.reply = fresh(scores);
    await job.have(boards, board);
    expect(website.known(channel, question)).toMatchObject({ state: 'missing' });
    expect(heard).not.toHaveBeenCalled();
    website.take(job);
    expect(website.known(channel, question)).toMatchObject({ state: 'fresh', value });
    expect(website.known(boards, board)).toMatchObject({ state: 'fresh' });
    expect(heard.mock.calls).toEqual([[channel], [boards]]);
    website.take(job);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('count as asked for the play, so that it does not ask again at once', async () => {
    const { app, website } = application();
    app.reply = { value: websiteAnswer(value, 500, 'API_UNREACHABLE') };
    await website.have(channel, question);
    app.time = 40_000;
    const job = website.forJob(30_000);
    app.reply = { code: 'API_ERROR' };
    await job.have(channel, question);
    website.take(job);
    // The expired answer in hand stays, with the newer reason.
    expect(website.known(channel, question)).toMatchObject({ state: 'expired', reason: 'other' });
    expect(app.asked).toHaveLength(2);
    await website.have(channel, question);
    expect(app.asked).toHaveLength(2);
    app.time += 30_000;
    await website.have(channel, question);
    expect(app.asked).toHaveLength(3);
  });

  it.each(['before', 'after'])(
    'leave a question the play waits for longer to its own answer, taken %s it',
    async (when) => {
      const { app, website } = application();
      let answer: (reply: Reply) => void = () => {};
      app.reply = new Promise((resolve) => (answer = resolve));
      const patient = website.have(channel, question);
      await until(() => app.asked.length === 1);
      const job = website.forJob(30_000);
      app.reply = { code: 'API_UNREACHABLE' };
      expect(await job.have(channel, question)).toMatchObject({ state: 'missing' });
      if (when === 'before') website.take(job);
      expect(website.known(channel, question)).toBeNull();
      answer(fresh(value));
      expect(await patient).toMatchObject({ state: 'fresh' });
      website.take(job);
      expect(website.known(channel, question)).toMatchObject({ state: 'fresh' });
    },
  );
});
