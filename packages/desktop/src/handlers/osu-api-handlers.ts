/**
 * The `osuApi.*` channels: the API service answers most of them as they are, the picture store
 * the profile pictures, the API cache the players looked up before; a pasted link is parsed and checked against the library, and a
 * downloaded replay is imported into it.
 */
import { parseScoreLink } from '@ord/core';
import type { OsuApiChannels, OsuScore } from '@ord/core';
import { OrdError } from '@ord/server';
import type { IpcHandlers } from '../ipc/dispatcher.ts';
import type { HandlerContext } from './handlers.ts';

/** The name a downloaded replay is listed under, as if it had been a file. */
export function downloadedReplayName(score: OsuScore): string {
  return `score-${score.scoreId}.osr`;
}

export function createOsuApiHandlers(
  context: Pick<HandlerContext, 'osuApi' | 'pictures' | 'knownPlayers' | 'library' | 'emit'>,
): Pick<IpcHandlers, keyof OsuApiChannels> {
  const { osuApi, pictures, knownPlayers, library } = context;
  return {
    'osuApi.status': () => osuApi.status(),
    'osuApi.connect': (credentials) => osuApi.connect(credentials),
    'osuApi.test': () => osuApi.test(),
    'osuApi.disconnect': () => osuApi.disconnect(),
    'osuApi.beatmap': ({ md5, ...terms }) => osuApi.beatmap(md5, terms),
    'osuApi.cachedBeatmap': ({ md5 }) => osuApi.cachedBeatmap(md5),
    'osuApi.leaderboard': ({ beatmapId, mods, limit, ...terms }) =>
      osuApi.leaderboard(beatmapId, mods, limit, terms),
    'osuApi.cachedLeaderboard': ({ beatmapId, mods, limit }) =>
      osuApi.cachedLeaderboard(beatmapId, mods, limit),
    'osuApi.user': ({ allowExpired, withinMs, refresh, group, ...who }) =>
      osuApi.user(who, { allowExpired, withinMs, refresh, group }),
    'osuApi.userBest': ({ userId, limit, ...terms }) => osuApi.userBest(userId, limit, terms),
    'osuApi.dropReads': ({ group }) => osuApi.dropReads(group),
    'osuApi.pictures': ({ urls, withinMs }) => pictures.download(urls, withinMs),
    'osuApi.knownPlayers': ({ kept }) => knownPlayers.list(kept),
    'osuApi.copyPlayer': ({ userId, pictures: wanted, kept }) =>
      knownPlayers.copy(userId, wanted, kept),
    'osuApi.scoreLink': async ({ link: text }) => {
      const link = parseScoreLink(text);
      if (link === null) throw new OrdError('BAD_REQUEST', 'This is not a link to an osu! score.');
      const { score, beatmap } = await osuApi.score(link);
      let libraryBeatmap: { setId: string; md5: string } | null = null;
      if (beatmap.md5 !== null) {
        const md5 = beatmap.md5;
        const set = (await library.listBeatmapSets()).find((candidate) =>
          candidate.difficulties.some((difficulty) => difficulty.md5 === md5),
        );
        if (set) libraryBeatmap = { setId: set.id, md5 };
      }
      return { link, score, beatmap, libraryBeatmap };
    },
    'osuApi.downloadReplay': async ({ score: link }) => {
      // A score already downloaded is answered from the library, without asking the website
      // (an old score id needs its score looked up first; that answer is cached for the download).
      const scoreId = link.kind === 'score' ? link.id : (await osuApi.score(link)).score.scoreId;
      const downloaded = (await library.listReplays()).find(
        (replay) => replay.apiScoreId === scoreId,
      );
      if (downloaded !== undefined) {
        return {
          path: downloaded.fileName,
          ok: true,
          type: 'replay',
          id: downloaded.id,
          change: 'unchanged',
        };
      }
      const { score, data } = await osuApi.downloadReplay(link);
      const result = await library.importDownloadedReplay(data, {
        fileName: downloadedReplayName(score),
        apiScoreId: score.scoreId,
      });
      if (result.ok) context.emit('library.changed', { kinds: ['replays'] });
      return result;
    },
  };
}
