/**
 * What the osu! website tells of a replay of the library that a thumbnail shows: the replay's
 * place on its beatmap's leaderboard and whether it is among its player's best scores (which the
 * status says: `#1`, `NEW TOP PLAY`), and the player's profile picture. Asked for only once the
 * user has chosen the replay as the thumbnail's source (never for the list's rows), and with as
 * few API requests as can be, each one an answer the API client keeps and other parts share:
 *
 * - the difficulty as an earlier lookup by its MD5 kept it (a playback of it looks it up), which
 *   tells whether it has a leaderboard at all; else by the id its `.osu` gives (`BeatmapID`),
 *   and looked up by its MD5 (`osuApi.beatmap`) only without one;
 * - its leaderboard (`osuApi.leaderboard`, of the size the playback's widgets ask for), where the
 *   replay's player is found by name: their row gives their place, their id and their picture;
 * - only for a player who is not on it, their layout preset by name (`osuApi.user`, as the playback of
 *   their replay asks for it);
 * - their best scores (`osuApi.userBest`, as many as the scenes ask for) only when the status
 *   needs them: not when the replay is first on the beatmap, which is what its status says then.
 *
 * The picture is downloaded from the image host (`osuApi.avatars`: no API request). Without the
 * API, nothing is asked and nothing is known.
 */

import { LEADERBOARD_SIZE, TOP_PLAYS_SIZE } from '@ord/core';
import type { OsuScore, OsuUserSummary, ReplayInfo } from '@ord/core';
import { call } from '../ipc.ts';
import { AUTO_NAME, hasLeaderboard } from '../playback/online-play.ts';
import { avatarPictureUrl } from '../render/media/avatars.ts';

/** What the website tells of the replay; null where it does not tell. */
export interface ReplayOnline {
  /** Its place on the beatmap's leaderboard (when its score is the one listed for its player). */
  readonly rank: number | null;
  /** Whether it is among its player's best scores. */
  readonly topPlay: boolean | null;
  /** Where its player's profile picture is (`ord://avatar/…`). */
  readonly avatarUrl: string | null;
}

/** Whether the website's `score` is the play of `replay`: the same counts and combo. */
export function isReplayScore(score: OsuScore, replay: Readonly<ReplayInfo>): boolean {
  const { statistics } = score;
  const { counts } = replay;
  return (
    statistics.great === counts.n300 &&
    statistics.ok === counts.n100 &&
    statistics.meh === counts.n50 &&
    statistics.miss === counts.miss &&
    score.maxCombo === replay.maxCombo
  );
}

/** The leaderboard's score of the replay's player (by name, ignoring case), with its place. */
export function playerOnBoard(
  scores: readonly OsuScore[],
  replay: Readonly<ReplayInfo>,
): { score: OsuScore; rank: number } | null {
  const name = replay.playerName?.trim().toLowerCase() ?? '';
  if (name === '') return null;
  const index = scores.findIndex((score) => score.user.username.toLowerCase() === name);
  return index < 0 ? null : { score: scores[index]!, rank: index + 1 };
}

/** Whether the best scores `best` have the replay's play of the difficulty `beatmapId`. */
export function isTopPlay(
  best: readonly OsuScore[],
  beatmapId: number,
  replay: Readonly<ReplayInfo>,
): boolean {
  return best.some((score) => score.beatmapId === beatmapId && isReplayScore(score, replay));
}

const NOTHING: ReplayOnline = { rank: null, topPlay: null, avatarUrl: null };

/**
 * The replay's player name as the playback of the replay looks them up (so that both share the
 * one answer), or null when it names nobody to look up (none, or Auto).
 */
function lookUpName(replay: Readonly<ReplayInfo>): string | null {
  const name = replay.playerName ?? '';
  return name.trim() === '' || name === AUTO_NAME ? null : name;
}

/**
 * What the website tells of `replay` (played on the difficulty `md5`, whose `.osu` gives the id
 * `beatmapId`, or none); nothing without the API or when it cannot be had.
 */
export async function loadReplayOnline(
  replay: Readonly<ReplayInfo>,
  md5: string,
  beatmapId: number | null,
): Promise<ReplayOnline> {
  const name = lookUpName(replay);
  if (name === null) return NOTHING;
  try {
    const status = await call('osuApi.status', {});
    if (status.state !== 'connected') return NOTHING;
    // The difficulty as a playback of it kept it (no request); looked up only without the id.
    const website =
      (await call('osuApi.beatmap', { md5, cachedOnly: true })) ??
      (beatmapId === null ? await call('osuApi.beatmap', { md5 }) : null);
    const id = website?.beatmapId ?? beatmapId;
    if (id === null) return NOTHING;
    // A difficulty without a leaderboard (not ranked) still has the player's picture and best;
    // one whose state is not known is asked by the id its `.osu` gives.
    const listed = website === null || hasLeaderboard(website.status);
    const board = listed
      ? await call('osuApi.leaderboard', {
          beatmapId: id,
          mods: [],
          limit: LEADERBOARD_SIZE,
        }).catch(() => null)
      : null;
    const found = board === null ? null : playerOnBoard(board.scores, replay);
    const rank = found !== null && isReplayScore(found.score, replay) ? found.rank : null;
    const player: OsuUserSummary | null =
      found?.score.user ?? (await call('osuApi.user', { username: name }).catch(() => null));
    if (player === null) return { ...NOTHING, rank };
    const { userId, avatarUrl } = player;
    const [topPlay, avatar] = await Promise.all([
      rank === 1
        ? Promise.resolve(null)
        : call('osuApi.userBest', { userId, limit: TOP_PLAYS_SIZE }).then(
            (best) => isTopPlay(best, id, replay),
            () => null,
          ),
      avatarUrl === null
        ? Promise.resolve(null)
        : call('osuApi.avatars', { urls: [avatarUrl] }).then(
            ([sha256 = null]) => sha256,
            () => null,
          ),
    ]);
    return { rank, topPlay, avatarUrl: avatar === null ? null : avatarPictureUrl(avatar) };
  } catch {
    // Not on the website, offline, too many requests: the thumbnail shows what the replay says.
    return NOTHING;
  }
}
