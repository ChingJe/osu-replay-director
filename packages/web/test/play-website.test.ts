/** What becomes of a play's questions to the website, and when each is asked again. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiErrorCode, OrdBridge } from '@ord/core';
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
] as unknown as readonly [Kind, ...Kind[]];

/** The application answering `reply` now, in `state`; and the time, which a test moves. */
function application() {
  const app = {
    state: 'connected' as string | null,
    reply: { code: 'API_UNREACHABLE' } as Reply,
    time: 0,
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
    if (app.reply instanceof Error) throw app.reply;
    return 'code' in app.reply
      ? { ok: false, error: { ...app.reply, message: 'x' } }
      : { ok: true, value: app.reply.value };
  };
  const website = new PlayWebsite({ invoke } as unknown as OrdBridge, () => app.time);
  return { app, website };
}

describe.each(KINDS)('%s', (channel, question, value) => {
  const fresh = { value: websiteAnswer(value, 500) };
  const expired = { value: websiteAnswer(value, 500, 'API_UNREACHABLE') };

  it('is fresh, with its date, and not asked for again', async () => {
    const { app, website } = application();
    app.reply = fresh;
    const told = { state: 'fresh', value, fetchedAt: 500 };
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
    app.reply = { value: websiteAnswer(value, 9_000) };
    const again = website.have(channel, question);
    // The expired one stays while a newer one is asked for.
    expect(website.known(channel, question)).toEqual(told);
    expect(await again).toMatchObject({ state: 'fresh', fetchedAt: 9_000 });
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

  it('is none when the website says so, and not asked for again', async () => {
    const { app, website } = application();
    app.reply = expired;
    await website.have(channel, question);
    app.reply =
      channel === 'osuApi.beatmap' ? { value: websiteAnswer(null) } : { code: 'NOT_FOUND' };
    website.forgetTries();
    expect(await website.have(channel, question)).toEqual({ state: 'none' });
    website.forgetTries();
    await website.have(channel, question);
    expect(app.asked).toHaveLength(2);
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
    app.reply = { value: websiteAnswer(KINDS[0][2]) };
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

describe('a question the website takes long to answer, in a hurry', () => {
  const [channel, question, value] = KINDS[0];

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A website that answers when it is told to, and what a wait for the question gave. */
  function slow() {
    let reply = (_: unknown): void => {};
    const invoke = (asked: string) =>
      asked === 'osuApi.status'
        ? Promise.resolve({ ok: true, value: { state: 'connected' } })
        : new Promise((resolve) => {
            reply = (answer) => resolve({ ok: true, value: answer });
          });
    const website = new PlayWebsite({ invoke } as unknown as OrdBridge, () => 0);
    const heard: boolean[] = [];
    website.onAnswer((_, isLate) => heard.push(isLate));
    const told: unknown[] = [];
    const ask = () => void website.have(channel, question).then((read) => told.push(read));
    return { website, heard, told, ask, answer: (answer: unknown) => reply(answer) };
  }

  it('is waited for one second more, and its answer told as a late one', async () => {
    const { website, heard, told, ask, answer } = slow();
    ask();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(told).toEqual([]);
    const patient = website.hurry();
    await vi.advanceTimersByTimeAsync(999);
    expect(told).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(told).toEqual([{ state: 'missing', reason: 'other' }]);
    expect(website.known(channel, question)).toBeNull();
    // Asked for again in the same hurry it is not waited for a second time.
    ask();
    await vi.advanceTimersByTimeAsync(0);
    expect(told).toHaveLength(2);
    patient();
    answer(websiteAnswer(value));
    await vi.advanceTimersByTimeAsync(0);
    expect(website.known(channel, question)).toMatchObject({ state: 'fresh', value });
    expect(heard).toEqual([true]);
  });

  it('is waited for as before once the hurry is over', async () => {
    const { website, heard, told, ask, answer } = slow();
    const [first, second] = [website.hurry(), website.hurry()];
    first();
    first();
    ask();
    await vi.advanceTimersByTimeAsync(1000);
    expect(told).toHaveLength(1);
    second();
    ask();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(told).toHaveLength(1);
    answer(websiteAnswer(value));
    await vi.advanceTimersByTimeAsync(0);
    expect(told[1]).toMatchObject({ state: 'fresh' });
    expect(heard).toHaveLength(1);
  });

  it('is told at once when it is kept, and is then not a late one', async () => {
    const { website, heard, told, ask, answer } = slow();
    website.hurry();
    ask();
    await vi.advanceTimersByTimeAsync(500);
    answer(websiteAnswer(value));
    await vi.advanceTimersByTimeAsync(0);
    expect(told).toMatchObject([{ state: 'fresh' }]);
    expect(heard).toEqual([false]);
  });
});
