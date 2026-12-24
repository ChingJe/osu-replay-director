// Made-up answers of the pp channels and the osu! API for the end-to-end tests, given in the
// main process in place of the real ones (which need the .NET helper and the user's API key).
// The names and numbers are fictional.
import {
  DEFAULT_MODS_FILTER,
  LEADERBOARD_SIZE,
  TOP_PLAYS_SIZE,
  effectiveModsFilter,
} from '@ord/core';
import type { ExportOnline, IpcChannel, IpcRequest, IpcResponse } from '@ord/core';
import type { Page } from 'playwright';
import { hadJustNow } from '../test-support/website-answer.ts';
import { invokeResult } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

/** The made-up leaderboard: fictional players and their pp, best first. */
export const LEADERBOARD = [
  ['Fake Rival A', 420],
  ['Fake Rival B', 310],
  ['Fake Rival C', 95],
  ['Fake Rival D', 60],
  ['Fake Rival E', 41],
  ['Fake Rival F', 12],
] as const;

/** The made-up pp of the play after `objects` judged objects (and the star rating). */
export const PP_PER_OBJECT = 20;

/** The made-up player's id (the leaderboard's players are 1, 2, 3… best first). */
export const PLAYER_ID = 99;

/** Where the made-up player `userId`'s profile picture is, on the image host. */
export function avatarAddress(userId: number): string {
  return `https://a.ppy.sh/${userId}?1700000000.png`;
}

/** Where the cover of the best score `index` of the made-up player is, on the image host. */
export function coverAddress(index: number): string {
  return `https://assets.ppy.sh/beatmaps/${500 + index}/covers/card.jpg`;
}

/**
 * The made-up records of a difficulty, by the mods they were set with (their acronyms written
 * together: `DT`, `DTHD`, `DTSD`, `DTCL`): players and their pp. Like the website, a request for
 * mods answers every record whose mods are the same once CL, SD and PF are ignored: a request for
 * `DT` lists the `DT`, `DTSD`, `DTPF` and `DTCL` records, which the page then merges and filters.
 */
export type FakeFilteredBoards = Readonly<Record<string, readonly (readonly [string, number])[]>>;

/**
 * Answers the pp channels and the osu! API in the main process with made-up data, and every
 * other channel as before. The pp of the play grows by `PP_PER_OBJECT` per judged object. With
 * `avatars`, every player has a profile picture on the image host (`avatarAddress`), which
 * `osuApi.pictures` downloads as it does (see `fakeImageHost`); without, none has. With `boards`,
 * a leaderboard asked for with mods is answered from them as the website does, the cache has the
 * ones that answered before, and the mods the website itself was asked for are kept
 * (`leaderboardAsks`); a request listed in `failing`
 * (its mods written together) fails as one over the rate limit does. With `realPerformance` the
 * pp channels are left to the .NET helper, whose stars, pp and strains belong to the beatmap
 * (the made-up ones do not: see `PP_PER_OBJECT`).
 */
export async function fakeOnlineAnswers(
  launchedApp: LaunchedApp,
  options: {
    avatars?: boolean;
    boards?: FakeFilteredBoards;
    failing?: readonly string[];
    realPerformance?: boolean;
    /**
     * The total score of each player of the global leaderboard, best first (the stable and the
     * standardised total alike); a million down by a thousand a place when left out. A play of
     * Auto on a synthetic map scores a few thousand, so a test that wants it to pass players by
     * score gives scores of that size.
     */
    totals?: readonly number[];
    /** The players of the global leaderboard (name and pp, best first) in place of `LEADERBOARD`. */
    players?: readonly (readonly [string, number])[];
    /**
     * The website gives no pp with the scores, as for a beatmap that is not ranked or approved
     * (loved, qualified). The scores then differ by total score, a million down by a thousand a
     * place (or `totals`).
     */
    withoutPp?: boolean;
    /** The pp calculation of the play fails, as it does when the helper is unavailable. */
    playPpFails?: boolean;
    /**
     * The made-up player's best scores (a beatmap title and its pp, best first), answered to the
     * request for them; none when left out.
     */
    topPlays?: readonly (readonly [string, number])[];
    /**
     * Every best score of `topPlays` but the last names a beatmap cover on the image host
     * (`coverAddress`), which `fakeImageHost` serves for the pictures it is given; the last
     * names none.
     */
    covers?: boolean;
    /**
     * The made-up player's badges (their descriptions) and plays per month (`YYYY-MM` and a
     * count, oldest first) on their profile; none when left out.
     */
    profile?: {
      badges: readonly string[];
      monthly: readonly (readonly [string, number])[];
    };
  } = {},
): Promise<void> {
  const players = options.players ?? LEADERBOARD;
  const avatar = (userId: number) => (options.avatars ? avatarAddress(userId) : null);
  const avatars = [...players.map((_, index) => avatar(index + 1)), avatar(PLAYER_ID)];
  await launchedApp.app.evaluate(
    (
      { ipcMain },
      {
        leaderboard,
        perObject,
        avatars,
        playerId,
        boards,
        failing,
        realPerformance,
        totals,
        withoutPp,
        playPpFails,
        best,
        covers,
        profile,
        answeredAt,
      },
    ) => {
      type Handler = (event: unknown, ...args: unknown[]) => unknown;
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
        ._invokeHandlers;
      const original = handlers.get('ord:invoke')!;
      const statistics = {
        great: 100,
        ok: 2,
        meh: 0,
        miss: 1,
        largeTickHit: 0,
        largeTickMiss: 0,
        smallTickHit: 0,
        smallTickMiss: 0,
        sliderTailHit: 0,
      };
      const mineAsks: string[] = [];
      const failingNow = [...failing];
      (globalThis as { __ordLeaderboardFailing?: string[] }).__ordLeaderboardFailing = failingNow;
      const kept = new Set<string>();
      (globalThis as { __ordLeaderboardKept?: Set<string> }).__ordLeaderboardKept = kept;
      /** The records the website lists for a request for `mods` (see `FakeFilteredBoards`). */
      const filtered = (mods: string[]) => {
        const all = boards ?? {};
        const ignored = ['CL', 'SD', 'PF'];
        const same = (list: readonly string[]): string =>
          list
            .filter((mod) => !ignored.includes(mod))
            .sort()
            .join(',');
        const asked = same(mods);
        const names = [...new Set(Object.values(all).flatMap((list) => list.map(([n]) => n)))];
        const records = Object.keys(all).flatMap((recordKey, keyIndex) => {
          const recordMods = recordKey.match(/../g) ?? [];
          if (same(recordMods) !== asked) return [];
          return all[recordKey]!.map(([username, pp], index) => ({
            username,
            pp,
            recordMods,
            id: 5000 + keyIndex * 100 + index,
          }));
        });
        return {
          beatmapId: 1,
          mods,
          fetchedAt: 0,
          scores: records
            .sort((x, y) => y.pp - x.pp)
            .map(({ username, pp, recordMods, id }) => ({
              scoreId: id,
              legacyScoreId: null,
              user: {
                userId: 100 + names.indexOf(username),
                username,
                countryCode: 'NZ',
                avatarUrl: null,
              },
              beatmapId: 1,
              mods: recordMods.map((acronym) => ({ acronym })),
              statistics,
              maxCombo: 8,
              accuracy: 0.98,
              rank: 'S',
              pp,
              totalScore: Math.round(pp * 1000),
              legacyTotalScore: Math.round(pp * 1000),
              endedAt: 0,
              passed: true,
              hasReplay: false,
            })),
        };
      };
      const answer = (channel: string, request: Record<string, unknown>): unknown => {
        if (realPerformance && channel.startsWith('pp.')) return undefined;
        switch (channel) {
          case 'pp.difficulty':
            return {
              starRating: 4.56,
              maxCombo: 8,
              ssPp: 160,
              timedStars: [],
              strains: {
                sectionMs: 400,
                startTime: 0,
                skills: { aim: [1, 3, 4, 2, 5, 3, 1, 2, 4, 6, 2, 1], speed: [1, 2, 1, 3] },
              },
              calculatorVersion: 'test',
            };
          case 'pp.play': {
            if (playPpFails) return { __error: { code: 'INTERNAL', message: 'no calculator' } };
            const snapshots = request.snapshots as { time: number; objects: number }[];
            const points = snapshots.map((snapshot) => ({
              time: snapshot.time,
              starRating: 1 + snapshot.objects * 0.5,
              pp: snapshot.objects * perObject,
              fcPp: 160 - Math.min(snapshot.objects, 8) * 2,
            }));
            const last = points.at(-1)?.pp ?? 0;
            return {
              points,
              finalPp: last,
              fcPp: last + 25,
              ssPp: 160,
              calculatorVersion: 'test',
            };
          }
          case 'osuApi.status':
            return {
              state: 'connected',
              clientId: 1,
              requestsLastMinute: 0,
              requestsPerMinute: 30,
              keychain: 'test',
              checkedAt: 0,
            };
          case 'osuApi.beatmap':
            return {
              beatmapId: 1,
              beatmapsetId: 1,
              md5: null,
              version: 'Auto Test',
              title: 'Synthetic Song',
              artist: 'Synthetic Artist',
              creator: 'Test Mapper',
              status: 'ranked',
              maxCombo: 8,
              playCount: 10,
              passCount: 5,
              favouriteCount: 1,
              rankedDate: null,
            };
          case 'osuApi.cachedLeaderboard': {
            // What the API client kept: a filtered request that answered before.
            const mods = (request.mods as string[] | undefined) ?? [];
            if (boards === null) return undefined;
            return kept.has(mods.join('')) ? filtered(mods) : null;
          }
          case 'osuApi.leaderboard': {
            const mods = (request.mods as string[] | undefined) ?? [];
            if (boards !== null && mods.length > 0) {
              const key = mods.join('');
              // Like the API client: what it keeps answers, and the website is not asked.
              if (kept.has(key) && away.since === null) return filtered(mods);
              mineAsks.push(key);
              if (failingNow.includes(key)) {
                return { __error: { code: 'API_RATE_LIMITED', message: 'over the limit' } };
              }
              kept.add(key);
              return filtered(mods);
            }
            return {
              beatmapId: 1,
              mods: [],
              fetchedAt: 0,
              scores: leaderboard.map(([username, pp], index) => ({
                scoreId: index + 1,
                legacyScoreId: null,
                user: { userId: index + 1, username, countryCode: 'NZ', avatarUrl: avatars[index] },
                beatmapId: 1,
                mods: [],
                statistics,
                maxCombo: 8,
                accuracy: 0.98,
                rank: 'S',
                pp: withoutPp ? null : pp,
                totalScore: totals?.[index] ?? 1_000_000 - index * 1000,
                // A score set on stable too, so that a stable play is ranked against it.
                legacyTotalScore: totals?.[index] ?? 1_000_000 - index * 1000,
                endedAt: 0,
                passed: true,
                hasReplay: false,
              })),
            };
          }
          case 'osuApi.userBest':
            return best.map(([title, pp], index) => ({
              scoreId: 9000 + index,
              legacyScoreId: null,
              user: {
                userId: playerId,
                username: 'Fake Player',
                countryCode: 'TW',
                avatarUrl: null,
              },
              beatmapId: 500 + index,
              beatmap: {
                title,
                version: 'Hard',
                coverUrl:
                  covers && index < best.length - 1
                    ? `https://assets.ppy.sh/beatmaps/${500 + index}/covers/card.jpg`
                    : null,
              },
              mods: index === 1 ? [{ acronym: 'HD' }] : [],
              statistics,
              maxCombo: 300,
              accuracy: 0.97,
              rank: 'S',
              pp,
              totalScore: 900_000,
              legacyTotalScore: null,
              endedAt: 1_700_000_000_000 - index * 86_400_000,
              passed: true,
              hasReplay: false,
            }));
          case 'osuApi.user':
            return {
              userId: playerId,
              username: request.username,
              countryCode: 'TW',
              globalRank: 1284,
              countryRank: 84,
              pp: 5000,
              accuracy: 0.98,
              playCount: 1,
              playTimeSeconds: 1,
              level: 100,
              badges: profile.badges.length,
              badgeList: profile.badges.map((description, index) => ({
                imageUrl: `https://assets.ppy.sh/profile-badges/fake-${index}.png`,
                description,
              })),
              coverUrl: null,
              countryName: 'Taiwan',
              monthlyPlayCounts: profile.monthly.map(([month, count]) => ({ month, count })),
              avatarUrl: avatars.at(-1),
              fetchedAt: 0,
            };
          default:
            return undefined;
        }
      };
      const reads = ['osuApi.beatmap', 'osuApi.leaderboard', 'osuApi.user', 'osuApi.userBest'];
      const asks: string[] = [];
      (globalThis as { __ordOnlineAsks?: string[] }).__ordOnlineAsks = asks;
      (globalThis as { __ordLeaderboardAsks?: string[] }).__ordLeaderboardAsks = mineAsks;
      const away = {
        since: null as number | null,
        silence: null as Promise<void> | null,
        expired: [] as string[],
      };
      (globalThis as { __ordWebsiteAway?: typeof away }).__ordWebsiteAway = away;
      handlers.set('ord:invoke', async (event, channel, request) => {
        if (String(channel).startsWith('osuApi.') && channel !== 'osuApi.pictures') {
          asks.push(String(channel));
        }
        const value = answer(String(channel), (request ?? {}) as Record<string, unknown>);
        if (value === undefined) return original(event, channel, request);
        const failure = (value as { __error?: unknown } | null)?.__error;
        if (failure !== undefined) return { ok: false, error: failure };
        if (!reads.includes(String(channel))) return { ok: true, value };
        const code = 'API_UNREACHABLE';
        if (away.silence !== null) {
          await away.silence;
          return { ok: false, error: { code, message: 'no answer' } };
        }
        if (away.since === null) {
          return { ok: true, value: { value, fetchedAt: answeredAt, expired: null } };
        }
        if ((request as { allowExpired?: boolean }).allowExpired !== true) {
          return { ok: false, error: { code, message: 'no website' } };
        }
        away.expired.push(String(channel));
        return { ok: true, value: { value, fetchedAt: away.since, expired: code } };
      });
    },
    {
      leaderboard: players,
      perObject: PP_PER_OBJECT,
      avatars,
      playerId: PLAYER_ID,
      boards: options.boards ?? null,
      failing: [...(options.failing ?? [])],
      realPerformance: options.realPerformance ?? false,
      totals: options.totals ?? null,
      withoutPp: options.withoutPp ?? false,
      playPpFails: options.playPpFails ?? false,
      best: [...(options.topPlays ?? [])],
      covers: options.covers ?? false,
      answeredAt: hadJustNow(),
      profile: {
        badges: [...(options.profile?.badges ?? [])],
        monthly: (options.profile?.monthly ?? []).map(([month, count]) => [month, count]),
      },
    },
  );
}

/**
 * What the website's data of a job is when the preview asks for it with `fakeOnlineAnswers` in
 * place: the difficulty by its MD5, its leaderboard, the player's profile and, with `topPlays`
 * (a video with scenes), their best scores; each null where the answer is not had. No pictures.
 */
export async function fakeOnlineOf(
  page: Page,
  input: { md5: string; playerName: string; topPlays: boolean },
): Promise<ExportOnline> {
  const asked = async <C extends IpcChannel>(
    channel: C,
    request: IpcRequest<C>,
  ): Promise<IpcResponse<C> | null> => {
    const result = await invokeResult(page, channel, request);
    return result.ok ? result.value : null;
  };
  const beatmap = (await asked('osuApi.beatmap', { md5: input.md5 }))?.value ?? null;
  const board =
    beatmap === null
      ? null
      : ((
          await asked('osuApi.leaderboard', {
            beatmapId: beatmap.beatmapId,
            mods: [],
            limit: LEADERBOARD_SIZE,
          })
        )?.value ?? null);
  const player = (await asked('osuApi.user', { username: input.playerName }))?.value ?? null;
  const topPlays =
    input.topPlays && player !== null
      ? ((await asked('osuApi.userBest', { userId: player.userId, limit: TOP_PLAYS_SIZE }))
          ?.value ?? null)
      : null;
  return {
    beatmap,
    boards: [
      {
        filter: JSON.stringify(effectiveModsFilter(DEFAULT_MODS_FILTER)),
        order: null,
        scores: board?.scores ?? null,
        incomplete: false,
        limits: [],
      },
    ],
    player,
    topPlays,
    avatars: [],
    pictures: [],
  };
}

/**
 * The mods of the filtered leaderboards the website was asked for since `fakeOnlineAnswers` (with
 * `boards`), in order: not of those the API client's cache answered.
 */
export function leaderboardAsks(launchedApp: LaunchedApp): Promise<string[]> {
  return launchedApp.app.evaluate(() => [
    ...((globalThis as { __ordLeaderboardAsks?: string[] }).__ordLeaderboardAsks ?? []),
  ]);
}

/**
 * Makes the filtered requests for these mods (each written together, `NC`) fail from now on (none:
 * all answer), and forgets their answers in the fake API cache, as if they had expired.
 */
export function failLeaderboardRequests(
  launchedApp: LaunchedApp,
  keys: readonly string[],
): Promise<void> {
  return launchedApp.app.evaluate(
    (_, wanted) => {
      const list = (globalThis as { __ordLeaderboardFailing?: string[] }).__ordLeaderboardFailing;
      if (list === undefined) throw new Error('fakeOnlineAnswers was not called.');
      list.splice(0, list.length, ...wanted);
      const kept = (globalThis as { __ordLeaderboardKept?: Set<string> }).__ordLeaderboardKept;
      for (const key of wanted) kept?.delete(key);
    },
    [...keys],
  );
}

/**
 * From now on the website cannot be reached and every answer kept of it has expired, had at
 * `since`: a read that allows an expired answer gets it, any other fails.
 */
export async function takeWebsiteAway(launchedApp: LaunchedApp, since: number): Promise<void> {
  await launchedApp.app.evaluate((_, since) => {
    const { __ordWebsiteAway: away } = globalThis as {
      __ordWebsiteAway?: { since: number | null };
    };
    if (away === undefined) throw new Error('fakeOnlineAnswers was not called.');
    away.since = since;
  }, since);
}

/** The website answers again, after `takeWebsiteAway`. */
export async function bringWebsiteBack(launchedApp: LaunchedApp): Promise<void> {
  await launchedApp.app.evaluate(() => {
    const { __ordWebsiteAway: away } = globalThis as {
      __ordWebsiteAway?: { since: number | null };
    };
    if (away === undefined) throw new Error('fakeOnlineAnswers was not called.');
    away.since = null;
  });
}

/**
 * From now on the website answers nothing, and no answer of it is kept. The function returned ends
 * the application's wait for every answer, now and later, as its own time limits do.
 */
export async function silenceWebsite(launchedApp: LaunchedApp): Promise<() => Promise<void>> {
  await launchedApp.app.evaluate(() => {
    const { __ordWebsiteAway: away } = globalThis as {
      __ordWebsiteAway?: { silence: Promise<void> | null; giveUp?: () => void };
    };
    if (away === undefined) throw new Error('fakeOnlineAnswers was not called.');
    away.silence = new Promise((resolve) => (away.giveUp = resolve));
  });
  return () =>
    launchedApp.app.evaluate(() =>
      (globalThis as { __ordWebsiteAway?: { giveUp(): void } }).__ordWebsiteAway!.giveUp(),
    );
}

/** The channels that gave an expired answer since `takeWebsiteAway`, in order. */
export function expiredAnswers(launchedApp: LaunchedApp): Promise<string[]> {
  return launchedApp.app.evaluate(() => [
    ...((globalThis as { __ordWebsiteAway?: { expired: string[] } }).__ordWebsiteAway?.expired ??
      []),
  ]);
}

/** The `osuApi.*` channels (but `osuApi.pictures`) asked since `fakeOnlineAnswers`, in order. */
export function onlineAsks(launchedApp: LaunchedApp): Promise<string[]> {
  return launchedApp.app.evaluate(() => [
    ...((globalThis as { __ordOnlineAsks?: string[] }).__ordOnlineAsks ?? []),
  ]);
}

/**
 * Stands in for the website's image hosts in the main process: its downloads from `https://a.ppy.sh/`
 * and `https://assets.ppy.sh/` get the pictures of `pictures` (by address; a 404 for others), and nothing else changes.
 * Resolves to a function listing the addresses asked for, in order.
 */
export async function fakeImageHost(
  launchedApp: LaunchedApp,
  pictures: Readonly<Record<string, Uint8Array>>,
): Promise<() => Promise<string[]>> {
  const bytes = Object.fromEntries(
    Object.entries(pictures).map(([address, picture]) => [address, [...picture]]),
  );
  await launchedApp.app.evaluate(({ net }, bytes) => {
    const asked: string[] = [];
    (globalThis as { __ordImageRequests?: string[] }).__ordImageRequests = asked;
    const original = net.fetch.bind(net);
    const fake: typeof net.fetch = async (input, init) => {
      const address = typeof input === 'string' ? input : input.url;
      if (
        !address.startsWith('https://a.ppy.sh/') &&
        !address.startsWith('https://assets.ppy.sh/')
      ) {
        return original(input, init);
      }
      asked.push(address);
      const picture = bytes[address];
      return picture === undefined
        ? new Response(null, { status: 404 })
        : new Response(new Uint8Array(picture), { headers: { 'Content-Type': 'image/png' } });
    };
    Object.defineProperty(net, 'fetch', { value: fake, configurable: true, writable: true });
  }, bytes);
  return () =>
    launchedApp.app.evaluate(() => [
      ...((globalThis as { __ordImageRequests?: string[] }).__ordImageRequests ?? []),
    ]);
}
