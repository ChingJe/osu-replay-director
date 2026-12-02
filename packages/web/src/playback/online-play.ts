/**
 * What the osu! website has of a play, through the application's osu! API client (which keeps
 * its answers and limits its requests): the difficulty's page (`osuApi.beatmap` by its MD5), its
 * leaderboard when it has one (`osuApi.leaderboard`, top {@link LEADERBOARD_SIZE}), the player's
 * profile (`osuApi.user` by name), their best scores for the scenes (`osuApi.userBest`) and the
 * profile pictures of them all (`osuApi.pictures`, which downloads them from the website's image
 * host: no API request). Each part is null (the pictures empty) when it cannot be had: no API,
 * offline, Auto, a beatmap the website does not have. The preview asks once; an export job keeps
 * what it was told (`ExportJob.online`), so that the video asks nothing again.
 */

import {
  DEFAULT_MODS_FILTER,
  LEADERBOARD_SIZE,
  DEFAULT_LEADERBOARD_ORDER,
  DEFAULT_LEADERBOARD_SIZE,
  MAX_PICTURES_PER_REQUEST,
  TOP_PLAYS_SIZE,
  isMd5Hex,
  isUploadedScore,
  leaderboardRequests,
  fullBoardLimits,
  mergeLeaderboards,
  rankingOrder,
  uploadedValueFloor,
} from '@ord/core';
import type {
  AvatarRef,
  ExportOnline,
  IpcChannel,
  IpcRequest,
  IpcResponse,
  LeaderboardModsFilter,
  LeaderboardOrder,
  LeaderboardSize,
  LeaderboardSource,
  OrdBridge,
  OsuBeatmap,
  OsuRankStatus,
  OsuScore,
  OsuUser,
  PlayIdentity,
  RulesClient,
} from '@ord/core';

/** The website's states whose difficulties have a leaderboard. */
const LISTED: ReadonlySet<OsuRankStatus> = new Set(['ranked', 'approved', 'qualified', 'loved']);

/** Whether a difficulty in the website's state `status` has a leaderboard. */
function hasLeaderboard(status: OsuRankStatus): boolean {
  return LISTED.has(status);
}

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

/** Which scores the leaderboard lists and how it ranks them (the layout's leaderboard elements). */
export interface LeaderboardQuery {
  order: LeaderboardOrder;
  /** How many of the scores the API gave the board lists. */
  size: LeaderboardSize;
  mods: LeaderboardModsFilter;
}

/** The global leaderboard ranked by pp: what a layout without a leaderboard asks for. */
export const DEFAULT_LEADERBOARD_QUERY: Readonly<LeaderboardQuery> = Object.freeze({
  order: DEFAULT_LEADERBOARD_ORDER,
  size: DEFAULT_LEADERBOARD_SIZE,
  mods: DEFAULT_MODS_FILTER,
});

/** What a leaderboard is asked for beside the difficulty: the play's mods and client, and the query. */
export interface LeaderboardAsk {
  /** The acronyms of the play's mods ("same as replay" asks for those). */
  replayMods: readonly string[];
  /** The play's client: a stable play is ranked by stable's score. */
  client: RulesClient;
  /** Absent: the global leaderboard ranked by score. */
  query?: Readonly<LeaderboardQuery>;
}

/** Whose play it is, on what. */
export interface OnlinePlayInput extends LeaderboardAsk {
  /** The MD5 of the difficulty's `.osu`; nothing is asked of a difficulty without one. */
  md5: string;
  /** The replay's player name; "Auto" (or none) names nobody to look up. */
  playerName: string;
  /** Whether the osu! API is connected (`osuApi.status`); nothing is asked without it. */
  online: boolean;
}

/**
 * What the website tells of a play that the widgets draw: the difficulty on the website (its
 * page, whether it has a leaderboard), its leaderboard's scores (null when it has none), the
 * player's profile and the pictures of them all (empty until downloaded, or without them).
 */
export interface OnlineParts {
  beatmap: OsuBeatmap | null;
  leaderboard: OsuScore[] | null;
  /** Whether some requests of a filtered leaderboard failed, so that it lists less than it should. */
  leaderboardIncomplete: boolean;
  /** The lowest score of every request that came back full; see `LeaderboardSource.limits`. */
  leaderboardLimits: OsuScore[];
  player: OsuUser | null;
  avatars: AvatarRef[];
}

/** No data of the website (no API, Auto, nothing known). */
export const NO_ONLINE: Readonly<ExportOnline> = Object.freeze({
  beatmap: null,
  leaderboard: null,
  leaderboardIncomplete: false,
  leaderboardLimits: [],
  player: null,
  topPlays: null,
  avatars: [],
  pictures: [],
});

/**
 * Asks the website for its parts of the play `input` names, the difficulty and the player at
 * once, then the leaderboard; without the pictures (`loadAvatars` downloads them after).
 */
export async function askOnlineParts(ask: Ask, input: OnlinePlayInput): Promise<OnlineParts> {
  const website =
    input.online && isMd5Hex(input.md5)
      ? ask('osuApi.beatmap', { md5: input.md5 })
      : Promise.resolve(null);
  const name = input.playerName;
  const [beatmap, board, player] = await Promise.all([
    website,
    website.then((found) => loadLeaderboard(ask, found, input)),
    // Auto has no account, and a replay without a player name names nobody to look up.
    input.online && name !== AUTO_NAME && name.trim() !== ''
      ? ask('osuApi.user', { username: name })
      : Promise.resolve(null),
  ]);
  return {
    beatmap,
    leaderboard: board.scores,
    leaderboardIncomplete: board.incomplete,
    leaderboardLimits: board.limits,
    player,
    avatars: [],
  };
}

/** A leaderboard as loaded: its scores, and whether some of the requests behind it failed. */
export interface LoadedLeaderboard {
  /** Null without a leaderboard, or when none of the requests could be answered. */
  scores: OsuScore[] | null;
  /** Some (or all) requests of a filtered leaderboard failed: it lists less than it should. */
  incomplete: boolean;
  /** The lowest score of every request that came back full; see `LeaderboardSource.limits`. */
  limits: OsuScore[];
}

/**
 * The scores of the leaderboard of `online` (the difficulty on the website) that `play`'s query
 * names. The website ignores SD and PF when it filters, so the query's switches for them are
 * applied here, when the answers are merged.
 */
export async function loadLeaderboard(
  ask: Ask,
  online: OsuBeatmap | null,
  play: LeaderboardAsk,
): Promise<LoadedLeaderboard> {
  if (online === null || !hasLeaderboard(online.status))
    return { scores: null, incomplete: false, limits: [] };
  const query = play.query ?? DEFAULT_LEADERBOARD_QUERY;
  const request = (mods: string[]) => ({
    beatmapId: online.beatmapId,
    mods,
    limit: LEADERBOARD_SIZE,
  });
  if (query.mods.mode === 'global') {
    const board = await ask('osuApi.leaderboard', request([]));
    const scores = board?.scores ?? null;
    return { scores, incomplete: false, limits: scores === null ? [] : fullBoardLimits([scores]) };
  }
  const requests = leaderboardRequests(query.mods, play.replayMods);
  // A custom filter without a combination lists nothing: no request to send.
  if (requests.length === 0) return { scores: [], incomplete: false, limits: [] };
  const boards: (readonly OsuScore[] | null)[] = [];
  // What the API client kept first: it answers at once, whatever the limit has left.
  for (const mods of requests) {
    boards.push((await ask('osuApi.cachedLeaderboard', request(mods)))?.scores ?? null);
  }
  // The rest in turn, as the client's limit of requests per minute lets them through.
  for (const [index, mods] of requests.entries()) {
    if (boards[index] === null)
      boards[index] = (await ask('osuApi.leaderboard', request(mods)))?.scores ?? null;
  }
  const answered = boards.filter((board): board is readonly OsuScore[] => board !== null);
  const incomplete = answered.length < requests.length;
  if (incomplete) {
    console.warn(
      `The leaderboard is incomplete: ${requests.length - answered.length} of ${requests.length} requests failed.`,
    );
  }
  if (answered.length === 0) return { scores: null, incomplete, limits: [] };
  const merged = mergeLeaderboards(answered, query.order, play.client, query.mods);
  return { scores: merged.scores, incomplete, limits: merged.limits };
}

/** What the ranking of a leaderboard depends on besides the scores: the play it is drawn for. */
export interface RankedPlay {
  /** The play's client: a stable play is ranked by stable's score. */
  client: RulesClient;
  /**
   * Whether the play's own pp is known (the pp calculation ran and gave it). Without it the play
   * cannot be placed among scores ranked by pp, so the board is ranked by score.
   */
  hasPp: boolean;
  /**
   * Who the play is and its pp and mods, so that the player's own score on the website that is
   * this very play is left off the board: the play takes its place instead of ranking beside
   * itself. Absent: the board keeps every score.
   */
  uploaded?: PlayIdentity;
}

/**
 * The leaderboard the widgets draw of `scores`, ranked in `order` for `play`; null without scores.
 * Ranking by score needs every score's total; a leaderboard without them is ranked by pp, with a
 * warning. Ranking by pp needs some score to have pp (a leaderboard that has none, a map that is
 * not ranked, is ranked by score) and the play's own pp to be known (see {@link rankingOrder}).
 * The order is decided here once, from what the sources are made of, so that a preview and an
 * export of the same play rank the same.
 */
export function leaderboardSource(
  scores: readonly OsuScore[] | null,
  order: LeaderboardOrder,
  play: RankedPlay,
  filter = '',
  limits: readonly OsuScore[] = [],
  size: LeaderboardSize = DEFAULT_LEADERBOARD_SIZE,
): LeaderboardSource | null {
  if (scores === null) return null;
  const ranked = rankingOrder(scores, order, play.client, play.hasPp);
  // Without pp (a map that is not ranked) the board is by score, which is not a surprise.
  if (ranked !== order && ranked === 'pp')
    console.warn('The leaderboard has scores without a total: it is ranked by pp.');
  const own = play.uploaded;
  const taken = own === undefined ? [] : scores.filter((score) => isUploadedScore(score, own));
  const listed = scores.filter((score) => !taken.includes(score));
  // A score of the play taken off the board that was the lowest one listed (the limit of a full
  // board): the play takes that place, which is known from there up (see `knownFrom`).
  const last = taken.find((score) => limits.some((limit) => limit.scoreId === score.scoreId));
  const floor =
    last === undefined || own === undefined ? null : uploadedValueFloor(last, own, ranked);
  return {
    scores: [...listed],
    limits: [...limits],
    size,
    order: ranked,
    filter,
    ...(floor === null ? {} : { knownFrom: floor }),
  };
}

/**
 * The profile pictures of the player and the leaderboard's players (`osuApi.pictures`, which
 * downloads those not kept yet), each player once; none for players without one, and none at all
 * when they cannot be had.
 */
export async function loadAvatars(
  ask: Ask,
  parts: Pick<OnlineParts, 'leaderboard' | 'player'>,
): Promise<AvatarRef[]> {
  const addresses = new Map<number, string>();
  // The player first: never left out of a request.
  const users = [
    ...(parts.player === null ? [] : [parts.player]),
    ...(parts.leaderboard ?? []).map((score) => score.user),
  ];
  for (const { userId, avatarUrl } of users) {
    if (avatarUrl !== null && !addresses.has(userId)) addresses.set(userId, avatarUrl);
  }
  const wanted = [...addresses].slice(0, MAX_PICTURES_PER_REQUEST);
  if (wanted.length === 0) return [];
  const hashes = await ask('osuApi.pictures', { urls: wanted.map(([, url]) => url) });
  if (hashes === null) return [];
  return wanted.flatMap(([userId], index) => {
    const sha256 = hashes[index];
    return typeof sha256 === 'string' ? [{ userId, sha256 }] : [];
  });
}

/** The player's best scores (`osuApi.userBest`); null without a player or when not had. */
export function loadTopPlays(ask: Ask, player: OsuUser | null): Promise<OsuScore[] | null> {
  if (player === null) return Promise.resolve(null);
  return ask('osuApi.userBest', { userId: player.userId, limit: TOP_PLAYS_SIZE });
}

/**
 * Everything the website tells of the play `input` names, as an export job keeps it: its parts,
 * the player's best scores when `topPlays` (the job shows scenes), and the pictures when
 * `avatars`.
 */
export async function loadPlayOnline(
  ask: Ask,
  input: OnlinePlayInput & { topPlays: boolean; avatars: boolean },
): Promise<ExportOnline> {
  const parts = await askOnlineParts(ask, input);
  const [topPlays, avatars] = await Promise.all([
    input.topPlays ? loadTopPlays(ask, parts.player) : Promise.resolve(null),
    input.avatars ? loadAvatars(ask, parts) : Promise.resolve([]),
  ]);
  return { ...parts, topPlays, avatars, pictures: [] };
}
