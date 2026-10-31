/**
 * What the osu! website has of a play, through the application's osu! API client (which keeps
 * its answers and limits its requests): the difficulty's page (`osuApi.beatmap` by its MD5), its
 * leaderboard when it has one (`osuApi.leaderboard`, top {@link LEADERBOARD_SIZE}), the player's
 * profile (`osuApi.user` by name) and the profile pictures of them all (`osuApi.avatars`, which
 * downloads them from the website's image host: no API request). Each part is null (the pictures
 * empty) when it cannot be had: no API, offline, Auto, a beatmap the website does not have.
 */

import { LEADERBOARD_SIZE, MAX_AVATARS_PER_REQUEST, isMd5Hex } from '@ord/core';
import type {
  AvatarRef,
  IpcChannel,
  IpcRequest,
  IpcResponse,
  LeaderboardOrder,
  LeaderboardSource,
  OrdBridge,
  OsuBeatmap,
  OsuRankStatus,
  OsuUser,
} from '@ord/core';

/** The website's states whose difficulties have a leaderboard. */
const LISTED: ReadonlySet<OsuRankStatus> = new Set(['ranked', 'approved', 'qualified', 'loved']);

/** Whether a difficulty in the website's state `status` has a leaderboard. */
export function hasLeaderboard(status: OsuRankStatus): boolean {
  return LISTED.has(status);
}

/** The name a play of Auto gives its player. */
export const AUTO_NAME = 'Auto';

/** A channel's answer; null when the call fails, whatever the reason. */
export type Ask = <C extends IpcChannel>(
  channel: C,
  request: IpcRequest<C>,
) => Promise<IpcResponse<C> | null>;

/** Asks through `bridge`, answering null for a call that fails. */
export function askThrough(bridge: Pick<OrdBridge, 'invoke'>): Ask {
  return async (channel, request) => {
    try {
      const result = await bridge.invoke(channel, request);
      return result.ok ? result.value : null;
    } catch {
      return null;
    }
  };
}

/** Whose play it is, on what. */
export interface OnlinePlayInput {
  /** The MD5 of the difficulty's `.osu`; nothing is asked of a difficulty without one. */
  md5: string;
  /** The replay's player name; "Auto" (or none) names nobody to look up. */
  playerName: string;
  /** Whether the osu! API is connected (`osuApi.status`); nothing is asked without it. */
  online: boolean;
  /** How the leaderboard ranks the play; by pp when absent. */
  leaderboardOrder?: LeaderboardOrder;
}

/** The website's parts of a play, each asked for at once and given as it comes. */
export interface OnlinePlay {
  readonly website: Promise<OsuBeatmap | null>;
  readonly leaderboard: Promise<LeaderboardSource | null>;
  readonly player: Promise<OsuUser | null>;
}

/** Asks the website for its parts of the play `input` names. */
export function askOnlinePlay(ask: Ask, input: OnlinePlayInput): OnlinePlay {
  const website =
    input.online && isMd5Hex(input.md5)
      ? ask('osuApi.beatmap', { md5: input.md5 })
      : Promise.resolve(null);
  const name = input.playerName;
  return {
    website,
    leaderboard: website.then((beatmap) =>
      loadLeaderboard(ask, beatmap, input.leaderboardOrder ?? 'pp'),
    ),
    // Auto has no account, and a replay without a player name names nobody to look up.
    player:
      input.online && name !== AUTO_NAME && name.trim() !== ''
        ? ask('osuApi.user', { username: name })
        : Promise.resolve(null),
  };
}

/**
 * The leaderboard of `online` (the difficulty on the website), to be ranked in `order`; null when
 * it has none. Ranking by score needs every score's total; a leaderboard without them is ranked
 * by pp, with a warning.
 */
async function loadLeaderboard(
  ask: Ask,
  online: OsuBeatmap | null,
  order: LeaderboardOrder,
): Promise<LeaderboardSource | null> {
  if (online === null || !hasLeaderboard(online.status)) return null;
  const board = await ask('osuApi.leaderboard', {
    beatmapId: online.beatmapId,
    mods: [],
    limit: LEADERBOARD_SIZE,
  });
  if (board === null) return null;
  if (order === 'score' && !board.scores.every((score) => Number.isFinite(score.totalScore))) {
    console.warn('The leaderboard has scores without a total: it is ranked by pp.');
    return { scores: board.scores, order: 'pp' };
  }
  return { scores: board.scores, order };
}

/**
 * The profile pictures of the player and the leaderboard's players (`osuApi.avatars`, which
 * downloads those not kept yet), each player once; none for players without one, and none at all
 * when they cannot be had.
 */
export async function loadAvatars(
  ask: Ask,
  leaderboard: LeaderboardSource | null,
  player: OsuUser | null,
): Promise<AvatarRef[]> {
  const addresses = new Map<number, string>();
  // The player first: never left out of a request.
  const users = [...(player === null ? [] : [player]), ...(leaderboard?.scores ?? [])];
  for (const user of users) {
    const { userId, avatarUrl } = 'user' in user ? user.user : user;
    if (avatarUrl !== null && !addresses.has(userId)) addresses.set(userId, avatarUrl);
  }
  const wanted = [...addresses].slice(0, MAX_AVATARS_PER_REQUEST);
  if (wanted.length === 0) return [];
  const hashes = await ask('osuApi.avatars', { urls: wanted.map(([, url]) => url) });
  if (hashes === null) return [];
  return wanted.flatMap(([userId], index) => {
    const sha256 = hashes[index];
    return typeof sha256 === 'string' ? [{ userId, sha256 }] : [];
  });
}

/**
 * The profile pictures a playback of the play `input` names shows (as the playback has them),
 * for a job made without one: the command line's.
 */
export async function playAvatars(
  bridge: Pick<OrdBridge, 'invoke'>,
  input: OnlinePlayInput,
): Promise<AvatarRef[]> {
  const ask = askThrough(bridge);
  const play = askOnlinePlay(ask, input);
  const [leaderboard, player] = await Promise.all([play.leaderboard, play.player]);
  return loadAvatars(ask, leaderboard, player);
}
