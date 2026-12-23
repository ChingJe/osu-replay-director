/**
 * What the widgets and a job ask of the osu! website for a play (`PlayWebsite`), its leaderboards
 * aside (`BoardPool`), and the profile pictures, which are downloads and no API requests.
 */

import { MAX_PICTURES_PER_REQUEST, TOP_PLAYS_SIZE, isMd5Hex } from '@ord/core';
import type {
  AvatarRef,
  ExportLocal,
  ExportOnline,
  IpcChannel,
  IpcRequest,
  BoardQuery,
  IpcResponse,
  OrdBridge,
  OsuBeatmap,
  OsuScore,
  OsuUser,
  RulesClient,
} from '@ord/core';
import { BoardPool } from './board-pool.ts';
import { PlayWebsite, valueIn } from './play-website.ts';
import type { WebsiteRead } from './play-website.ts';

/** The name a play of Auto gives its player. */
const AUTO_NAME = 'Auto';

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

/** What a leaderboard is asked for beside the difficulty: the play's mods and client. */
export interface LeaderboardAsk {
  /** The acronyms of the play's mods ("same as replay" asks for those). */
  replayMods: readonly string[];
  /** The play's client: a stable play is ranked by stable's score. */
  client: RulesClient;
}

/** Whose play it is, on what. */
export interface OnlinePlay {
  /** The MD5 of the difficulty's `.osu`; nothing is asked of a difficulty without one. */
  md5: string;
  /** The replay's player name; "Auto" (or none) names nobody to look up. */
  playerName: string;
}

/**
 * What the website tells of a play that the widgets draw besides its leaderboards (`BoardPool`):
 * the difficulty on the website (its page, whether it has a leaderboard), the player's profile
 * and the pictures of them and of the leaderboards' players (empty until downloaded, or without
 * them).
 */
export interface OnlineParts {
  beatmap: OsuBeatmap | null;
  player: OsuUser | null;
  avatars: AvatarRef[];
}

/** No data of the website (no API, Auto, nothing known). */
export const NO_ONLINE: Readonly<ExportOnline> = Object.freeze({
  beatmap: null,
  boards: [],
  player: null,
  topPlays: null,
  avatars: [],
  pictures: [],
});

const beatmapOf = ({ md5 }: OnlinePlay) => (isMd5Hex(md5) ? { md5 } : null);

/** Auto has no account, and a replay without a player name names nobody to look up. */
const playerOf = ({ playerName }: OnlinePlay) =>
  playerName === AUTO_NAME || playerName.trim() === '' ? null : { username: playerName };

const topPlaysOf = (player: OsuUser) => ({ userId: player.userId, limit: TOP_PLAYS_SIZE });

/** What became of the questions about a play; null for one that was not asked, or not yet answered. */
export interface OnlineReads {
  readonly beatmap: WebsiteRead<OsuBeatmap> | null;
  readonly player: WebsiteRead<OsuUser> | null;
  /** The player's best scores: asked for the scenes alone. */
  readonly topPlays: WebsiteRead<readonly OsuScore[]> | null;
}

export function onlineReads(website: PlayWebsite, play: OnlinePlay): OnlineReads {
  const difficulty = beatmapOf(play);
  const who = playerOf(play);
  const player = who === null ? null : website.known('osuApi.user', who);
  const known = valueIn(player);
  return {
    beatmap: difficulty === null ? null : website.known('osuApi.beatmap', difficulty),
    player,
    topPlays: known === null ? null : website.known('osuApi.userBest', topPlaysOf(known)),
  };
}

/**
 * Asks the website for its parts of `play`, the difficulty and the player at once; without the
 * leaderboards (`BoardPool` loads those for the clips that need them) and the pictures
 * (`loadAvatars` downloads them after).
 */
export async function askOnlineParts(website: PlayWebsite, play: OnlinePlay): Promise<OnlineParts> {
  const difficulty = beatmapOf(play);
  const who = playerOf(play);
  const [beatmap, player] = await Promise.all([
    difficulty === null ? null : website.have('osuApi.beatmap', difficulty),
    who === null ? null : website.have('osuApi.user', who),
  ]);
  return { beatmap: valueIn(beatmap), player: valueIn(player), avatars: [] };
}

/**
 * The profile pictures of the player and the leaderboard's players (`osuApi.pictures`, which
 * downloads those not kept yet), each player once; none for players without one, and none at all
 * when they cannot be had.
 */
export async function loadAvatars(
  ask: Ask,
  parts: Pick<OnlineParts, 'player'> & { scores: readonly OsuScore[] },
): Promise<AvatarRef[]> {
  const addresses = new Map<number, string>();
  // The player first: never left out of a request.
  const users = [
    ...(parts.player === null ? [] : [parts.player]),
    ...parts.scores.map((score) => score.user),
  ];
  for (const { userId, avatarUrl } of users) {
    if (avatarUrl !== null && !addresses.has(userId)) addresses.set(userId, avatarUrl);
  }
  const wanted = [...addresses];
  const found: AvatarRef[] = [];
  // The boards of several clips list more players than one request takes: in batches, the
  // player's first.
  for (let from = 0; from < wanted.length; from += MAX_PICTURES_PER_REQUEST) {
    const batch = wanted.slice(from, from + MAX_PICTURES_PER_REQUEST);
    const hashes = await ask('osuApi.pictures', { urls: batch.map(([, url]) => url) });
    if (hashes === null) continue;
    batch.forEach(([userId], index) => {
      const sha256 = hashes[index];
      if (typeof sha256 === 'string') found.push({ userId, sha256 });
    });
  }
  return found;
}

/** The player's best scores; null without a player or when not had. */
export async function loadTopPlays(
  website: PlayWebsite,
  player: OsuUser | null,
): Promise<OsuScore[] | null> {
  return player === null
    ? null
    : valueIn(await website.have('osuApi.userBest', topPlaysOf(player)));
}

/**
 * Everything the website tells of the play `input` names, as an export job keeps it: its parts,
 * the boards `queries` name, the player's best scores when `topPlays` (the job shows scenes), and
 * the pictures when `avatars`; with the library's replays the boards list, as the job keeps those
 * (`replayId`: the replay being played, which is not another play of the difficulty).
 */
export async function loadPlayOnline(
  bridge: Pick<OrdBridge, 'invoke'>,
  input: OnlinePlay &
    LeaderboardAsk & {
      /** The boards to load: a list, or a function of what the website told (when which boards are needed depends on it). */
      queries:
        | readonly Readonly<BoardQuery>[]
        | ((parts: OnlineParts) => Promise<readonly Readonly<BoardQuery>[]>);
      topPlays: boolean;
      avatars: boolean;
      replayId: string | null;
    },
): Promise<{ online: ExportOnline; local: ExportLocal | null }> {
  const ask = askThrough(bridge);
  const website = new PlayWebsite(bridge);
  const parts = await askOnlineParts(website, input);
  const pool = new BoardPool(
    parts.beatmap,
    input.replayMods,
    input.client,
    website,
    isMd5Hex(input.md5) ? { md5: input.md5, playedId: input.replayId, ask } : null,
  );
  const queries = typeof input.queries === 'function' ? await input.queries(parts) : input.queries;
  await pool.ensure(queries);
  const [topPlays, avatars] = await Promise.all([
    input.topPlays ? loadTopPlays(website, parts.player) : Promise.resolve(null),
    input.avatars
      ? loadAvatars(ask, { player: parts.player, scores: pool.knownScores(queries) })
      : Promise.resolve([]),
  ]);
  return {
    online: { ...parts, boards: pool.exported(queries), topPlays, avatars, pictures: [] },
    local: pool.exportedLocal(queries),
  };
}
