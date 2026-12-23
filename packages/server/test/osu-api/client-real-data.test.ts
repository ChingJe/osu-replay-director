/**
 * The client against real answers of the osu! website, recorded once and kept in the local data
 * folder (`api-fixtures/`): a fake `fetch` plays them back, so nothing goes over the network.
 * Every expectation comes from the recording's manifest, read there straight from the JSON;
 * the downloaded replays are checked against their scores as the website reports them.
 */
import { readFileSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { normalizeMods, parseOsr } from '@ord/core';
import type { OsuBeatmap, OsuScore, OsuUser, ScoreLink } from '@ord/core';
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  LOCAL_FILES,
  describeWithLocalData,
  localPath,
} from '../../../../test-support/local-data.ts';
import { makeTempRoot, removeTempRoot } from '../helpers.ts';
import { PictureStore } from '../../src/osu-api/pictures.ts';
import type { ClientSetup } from './fake-website.ts';
import { setupClient } from './fake-website.ts';

interface RecordedRequest {
  file: string;
  method: 'GET' | 'POST';
  /** The path after `/api/v2`, for API requests. */
  path: string;
  search: string;
  /** The full address, for requests to other hosts (profile pictures). */
  url?: string;
  status: number;
  contentType: string;
}

type Call =
  | {
      call: 'user';
      args: { userId: number } | { username: string };
      cached?: boolean;
      expected: ExpectedUser;
    }
  | { call: 'userBest'; args: { userId: number; limit: number }; expected: ExpectedList }
  | { call: 'score'; args: ScoreLink; expected: { score: ExpectedScore; beatmap: ExpectedBeatmap } }
  | { call: 'beatmap'; args: { md5: string }; cached?: boolean; expected: ExpectedBeatmap | null }
  | {
      call: 'leaderboard';
      args: { beatmapId: number; mods: string[]; limit: number };
      expected: ExpectedList;
    }
  | { call: 'downloadReplay'; args: ScoreLink; expected: { scoreId: number; bytes: number } }
  | { call: 'avatar'; args: { userId: number }; expected: { mime: string; bytes: number } };

interface ExpectedScore {
  scoreId: number;
  legacyScoreId: number | null;
  userId: number;
  username: string;
  beatmapId: number;
  modAcronyms: string[];
  statistics: { great: number; ok: number; meh: number; miss: number };
  maxCombo: number;
  accuracy: number;
  rank: string;
  pp: number | null;
  totalScore: number;
  legacyTotalScore: number | null;
  endedAt: number;
  passed: boolean;
  hasReplay: boolean;
}

interface ExpectedList {
  count: number;
  scores: ExpectedScore[];
}

/** `rankedDate` is left out where the recording does not show it. */
type ExpectedBeatmap = Pick<
  OsuBeatmap,
  | 'beatmapId'
  | 'beatmapsetId'
  | 'md5'
  | 'version'
  | 'title'
  | 'artist'
  | 'creator'
  | 'status'
  | 'maxCombo'
> & { rankedDate?: number | null };

/** `hasAvatar`: whether the profile names a picture (`avatarUrl` is not null). */
type ExpectedUser = Omit<OsuUser, 'monthlyPlayCounts' | 'fetchedAt' | 'avatarUrl'> & {
  monthlyPlayCounts: number;
  hasAvatar: boolean;
};

interface Download {
  file: string;
  scoreId: number;
  /** The score as `scores/{id}` gives it (stable's id for a stable score). */
  fromApi: {
    beatmapMd5: string;
    counts: { n300: number; n100: number; n50: number; miss: number };
    maxCombo: number;
    modAcronyms: string[];
    scoreId: number;
  };
}

interface Manifest {
  requests: RecordedRequest[];
  calls: Call[];
  downloads: Download[];
}

/**
 * The expected scores with their mods in the application's order: the recording lists them as
 * the website gave them, which is the order they were picked in.
 */
function inGameOrder<T extends { modAcronyms: string[] }>(scores: T[]): T[] {
  return scores.map((score) => ({
    ...score,
    modAcronyms: normalizeMods(score.modAcronyms.map((acronym) => ({ acronym }))).map(
      (mod) => mod.acronym,
    ),
  }));
}

function scoreFields(score: OsuScore): ExpectedScore {
  return {
    scoreId: score.scoreId,
    legacyScoreId: score.legacyScoreId,
    userId: score.user.userId,
    username: score.user.username,
    beatmapId: score.beatmapId,
    modAcronyms: score.mods.map((mod) => mod.acronym),
    statistics: {
      great: score.statistics.great,
      ok: score.statistics.ok,
      meh: score.statistics.meh,
      miss: score.statistics.miss,
    },
    maxCombo: score.maxCombo,
    accuracy: score.accuracy,
    rank: score.rank,
    pp: score.pp,
    totalScore: score.totalScore,
    legacyTotalScore: score.legacyTotalScore,
    endedAt: score.endedAt,
    passed: score.passed,
    hasReplay: score.hasReplay,
  };
}

/** The fields of `actual` that `expected` names. */
function sameFields<T extends object>(actual: T, expected: object): Partial<T> {
  return Object.fromEntries(
    Object.keys(expected).map((key) => [key, actual[key as keyof T]]),
  ) as Partial<T>;
}

function userFields(user: OsuUser, expected: ExpectedUser): object {
  return {
    ...sameFields({ ...user, hasAvatar: user.avatarUrl !== null }, expected),
    monthlyPlayCounts: user.monthlyPlayCounts.length,
  };
}

describeWithLocalData(
  'the osu! API client on recorded answers of the website',
  [LOCAL_FILES.apiFixturesManifest],
  () => {
    let folder: string;
    let manifest: Manifest;
    const recorded = (request: RecordedRequest) =>
      request.url === undefined
        ? `${request.method} ${request.path}${request.search}`
        : `${request.method} ${request.url}`;
    /** A recorded answer, as the fake website gives it. */
    const answerOf = (request: RecordedRequest) => {
      const bytes = new Uint8Array(readFileSync(path.join(folder, request.file)));
      return {
        status: request.status,
        bytes,
        json: request.contentType.includes('json')
          ? JSON.parse(new TextDecoder().decode(bytes))
          : undefined,
        headers: { 'content-type': request.contentType },
      };
    };

    let root: string;
    let setup: ClientSetup;
    let avatarFolder: string;
    let avatars: PictureStore;

    beforeAll(() => {
      // Read here, not while collecting: a skipped suite must not need the file.
      const manifestFile = localPath(LOCAL_FILES.apiFixturesManifest);
      folder = path.dirname(manifestFile);
      manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Manifest;
    });

    beforeEach(async () => {
      root = await makeTempRoot();
      setup = setupClient(root);
      avatarFolder = path.join(root, 'pictures');
      avatars = new PictureStore({
        folder: avatarFolder,
        cache: setup.cache,
        fetch: setup.website.fetch,
        log: (message) => setup.logs.push(message),
      });
      const byPath = new Map<string, RecordedRequest[]>();
      for (const request of manifest.requests) {
        if (request.url !== undefined) {
          setup.website.on(`${request.method} ${request.url}`, answerOf(request));
          continue;
        }
        const route = `${request.method} ${request.path}`;
        byPath.set(route, [...(byPath.get(route) ?? []), request]);
      }
      for (const [route, requests] of byPath) {
        setup.website.on(route, (url) => {
          const request = requests.find((candidate) => candidate.search === url.search);
          // Unrecorded: answered as the website does for a missing beatmap.
          return request === undefined ? { status: 404, json: { error: null } } : answerOf(request);
        });
      }
    });

    afterEach(async () => {
      await removeTempRoot(root);
    });

    /** Runs the fake clock until `promise` settles (replay downloads are spaced 6.5 s apart). */
    async function settle<T>(promise: Promise<T>): Promise<T> {
      let done = false;
      const tracked = promise.finally(() => {
        done = true;
      });
      tracked.catch(() => {});
      for (let i = 0; i < 120 && !done; i++) await setup.clock.advance(1000);
      return tracked;
    }

    it('maps every recorded answer as the manifest expects', async () => {
      expect(manifest.calls.length).toBeGreaterThan(0);
      expect(manifest.requests.length).toBeGreaterThan(0);
      const { client, website } = setup;
      const scoreBeatmaps = new Set<string>();
      for (const [index, entry] of manifest.calls.entries()) {
        const sentBefore = website.apiRequests().length;
        const what = `call ${index} (${entry.call})`;
        switch (entry.call) {
          case 'user': {
            const { value: user } = await client.user(entry.args);
            expect(userFields(user, entry.expected), what).toEqual(entry.expected);
            break;
          }
          case 'userBest': {
            const { value: scores } = await client.userBest(entry.args.userId, entry.args.limit);
            expect(scores, what).toHaveLength(entry.expected.count);
            expect(scores.map(scoreFields), what).toEqual(inGameOrder(entry.expected.scores));
            break;
          }
          case 'leaderboard': {
            const { beatmapId, mods, limit } = entry.args;
            const { value: board } = await client.leaderboard(beatmapId, mods, limit);
            expect(board.beatmapId, what).toBe(beatmapId);
            expect(board.mods, what).toEqual(mods);
            expect(board.scores, what).toHaveLength(entry.expected.count);
            expect(board.scores.map(scoreFields), what).toEqual(inGameOrder(entry.expected.scores));
            break;
          }
          case 'score': {
            const { score, beatmap } = await client.score(entry.args);
            expect(scoreFields(score), what).toEqual(inGameOrder([entry.expected.score])[0]);
            expect(sameFields(beatmap, entry.expected.beatmap), what).toEqual(
              entry.expected.beatmap,
            );
            if (beatmap.md5 !== null) scoreBeatmaps.add(beatmap.md5);
            break;
          }
          case 'beatmap': {
            const { value: beatmap } = await client.beatmap(entry.args.md5);
            if (entry.expected === null) expect(beatmap, what).toBeNull();
            else {
              expect(beatmap, what).not.toBeNull();
              expect(sameFields(beatmap as OsuBeatmap, entry.expected), what).toEqual(
                entry.expected,
              );
            }
            break;
          }
          case 'downloadReplay': {
            const { score, data } = await settle(client.downloadReplay(entry.args));
            expect(score.scoreId, what).toBe(entry.expected.scoreId);
            expect(data.length, what).toBe(entry.expected.bytes);
            expect(() => parseOsr(data), what).not.toThrow();
            break;
          }
          case 'avatar': {
            // The picture's address comes with the layout preset (cached by now); the picture from the
            // image host, checked by its bytes whatever its address says.
            const { avatarUrl } = (await client.user({ userId: entry.args.userId })).value;
            expect(avatarUrl, what).not.toBeNull();
            const [sha256] = await avatars.download([avatarUrl!]);
            expect(sha256, what).toMatch(/^[0-9a-f]{64}$/);
            const [file = ''] = await readdir(avatarFolder);
            expect(file.startsWith(String(sha256)), what).toBe(true);
            expect((await stat(path.join(avatarFolder, file))).size, what).toBe(
              entry.expected.bytes,
            );
            // Named by what its bytes are: the recorded `Content-Type` (the manifest's `mime`)
            // need not say the same.
            expect(path.extname(file), what).toMatch(/^\.(png|jpg|gif|webp)$/);
            break;
          }
        }
        if ('cached' in entry && entry.cached === true) {
          expect(website.apiRequests().length, `${what} is answered from the cache`).toBe(
            sentBefore,
          );
        }
      }
      // Every request the client sent (the fake website notes each one, whatever its route),
      // the token's aside: exactly the recorded ones, plus at most one MD5 lookup of each beatmap
      // that came with a score (for its ranked date) when the recording has none of it.
      const sent = website.sent
        .filter((request) => request.url.pathname !== '/oauth/token')
        .map((request) =>
          request.url.hostname === 'osu.test'
            ? `${request.method} ${request.url.pathname.replace(/^\/api\/v2/, '')}${request.url.search}`
            : `${request.method} ${request.url.href}`,
        );
      const expected = manifest.requests.map(recorded);
      const extra = [...sent];
      for (const request of expected) {
        const at = extra.indexOf(request);
        expect(at, `${request} was asked for`).toBeGreaterThanOrEqual(0);
        extra.splice(at, 1);
      }
      const lookups = [...scoreBeatmaps]
        .map((md5) => `GET /beatmaps/lookup?checksum=${md5}`)
        .filter((lookup) => !expected.includes(lookup));
      expect(new Set(extra).size, 'no request is sent twice').toBe(extra.length);
      for (const request of extra) expect(lookups, `${request} is not recorded`).toContain(request);
      expect(sent).toHaveLength(expected.length + extra.length);
      expect(setup.logs).toEqual([]);
    });

    it('downloads replays whose headers agree with their scores', () => {
      expect(manifest.downloads.length).toBeGreaterThan(0);
      for (const download of manifest.downloads) {
        const replay = parseOsr(new Uint8Array(readFileSync(path.join(folder, download.file))));
        const { fromApi } = download;
        expect(replay.beatmapMd5).toBe(fromApi.beatmapMd5);
        expect({
          n300: replay.counts.n300,
          n100: replay.counts.n100,
          n50: replay.counts.n50,
          miss: replay.counts.miss,
        }).toEqual(fromApi.counts);
        expect(replay.maxCombo).toBe(fromApi.maxCombo);
        expect(replay.mods.map((mod) => mod.acronym).sort()).toEqual(fromApi.modAcronyms);
        // stable writes its own score id into the header; lazer keeps the website's in its part.
        expect(replay.onlineScoreId ?? replay.lazer?.onlineId).toBe(fromApi.scoreId);
        expect(replay.frames.length).toBeGreaterThan(0);
      }
    });
  },
);
