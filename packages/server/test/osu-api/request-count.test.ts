/**
 * The API requests a typical play costs (`test-support/online-flow.ts`): the client asked the
 * flow's questions as the play's parts ask them (the widgets and the scenes at once, then an
 * export and a thumbnail) sends a token request and one request for each question, and the
 * profile pictures of the player and the 100 players of the leaderboard come from the image host
 * without a single API request, nor counting towards the API's limit.
 */
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { solidPng } from '../../../../test-support/images.ts';
import {
  FLOW_API_REQUESTS,
  FLOW_BEATMAP_ID,
  FLOW_MD5,
  FLOW_PLAYER,
  FLOW_QUESTIONS,
  flowAvatarUrl,
  flowRivalIds,
} from '../../../../test-support/online-flow.ts';
import { PictureStore } from '../../src/osu-api/pictures.ts';
import type { OsuApiClient } from '../../src/osu-api/client.ts';
import { makeTempRoot, removeTempRoot } from '../helpers.ts';
import { BASE_URL, fixture, setupClient } from './fake-website.ts';

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(() => removeTempRoot(root));

/** Asks `client` one of the flow's questions. */
function ask(
  client: OsuApiClient,
  [channel, request]: readonly [string, unknown],
): Promise<unknown> {
  const question = request as {
    md5: string;
    beatmapId: number;
    mods: string[];
    limit: number;
    userId: number;
    username: string;
  };
  switch (channel) {
    case 'osuApi.beatmap':
      return client.beatmap(question.md5);
    case 'osuApi.leaderboard':
      return client.leaderboard(question.beatmapId, question.mods, question.limit);
    case 'osuApi.user':
      return client.user({ username: question.username });
    case 'osuApi.userBest':
      return client.userBest(question.userId, question.limit);
    default:
      throw new Error(`not a question of the flow: ${channel}`);
  }
}

describe('the API requests of a typical play', () => {
  it('are a token and one for each question; the pictures cost none', async () => {
    const { client, website, limiter, cache } = setupClient(path.join(root, 'osu-api'));
    website.on('GET /beatmaps/lookup', { json: fixture('beatmap-lookup') });
    website.on(`GET /beatmaps/${FLOW_BEATMAP_ID}/scores`, { json: fixture('leaderboard') });
    website.on(`GET /users/${encodeURIComponent(FLOW_PLAYER.username)}/osu`, {
      json: fixture('user'),
    });
    website.on(`GET /users/${FLOW_PLAYER.userId}/scores/best`, { json: fixture('user-best') });
    const urls = [FLOW_PLAYER.userId, ...flowRivalIds()].map(flowAvatarUrl);
    for (const [index, url] of urls.entries()) {
      website.on(`GET ${url}`, { bytes: solidPng(2, 2, [index, 0, 0, 255]) });
    }
    const pictures = new PictureStore({
      folder: path.join(root, 'osu-api', 'pictures'),
      cache,
      fetch: website.fetch,
      log: () => {},
    });

    // The widgets and the scenes ask at once; an export and a thumbnail ask again later.
    await Promise.all(
      [...FLOW_QUESTIONS, ...FLOW_QUESTIONS].map((question) => ask(client, question)),
    );
    await pictures.download(urls);
    for (const question of FLOW_QUESTIONS) await ask(client, question);
    await pictures.download([urls[0]!]);
    await Promise.all(FLOW_QUESTIONS.map((question) => ask(client, question)));

    const host = new URL(BASE_URL).host;
    const toApi = website.sent.filter((sent) => sent.url.host === host);
    expect(toApi).toHaveLength(FLOW_API_REQUESTS);
    expect(limiter.sentLastMinute()).toBe(FLOW_API_REQUESTS);
    expect(website.sent.filter((sent) => sent.url.host === 'a.ppy.sh')).toHaveLength(101);
    expect(website.apiRequests()).toContain(`GET /beatmaps/lookup?checksum=${FLOW_MD5}`);
  });
});
