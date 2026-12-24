/**
 * What the widgets and a job ask of the osu! website for a play (`PlayWebsite`), its leaderboards
 * aside (`BoardPool`), and the profile pictures, which are downloads and no API requests.
 */

import { MAX_PICTURES_PER_REQUEST, TOP_PLAYS_SIZE, isMd5Hex } from '@ord/core';
import type {
  AvatarRef,
  ExportOnline,
  IpcChannel,
  IpcRequest,
  IpcResponse,
  OrdBridge,
  OsuBeatmap,
  OsuScore,
  OsuUser,
} from '@ord/core';
import { valueIn } from './play-website.ts';
import type { PlayWebsite, Question, WebsiteRead } from './play-website.ts';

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

/**
 * `ask`, which keeps in `lost` the addresses of the pictures that could not be had when last asked
 * for, and calls `found` when one of them is had after all.
 */
export function notingLost(ask: Ask, lost: Set<string>, found: () => void = () => {}): Ask {
  return async (channel, request) => {
    const answer = await ask(channel, request);
    if (channel === 'osuApi.pictures') {
      const { urls } = request as IpcRequest<'osuApi.pictures'>;
      const hashes = answer as IpcResponse<'osuApi.pictures'> | null;
      let isFound = false;
      urls.forEach((url, index) => {
        if ((hashes?.[index] ?? null) === null) lost.add(url);
        else if (lost.delete(url)) isFound = true;
      });
      if (isFound) found();
    }
    return answer;
  };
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

/** With `taken` as `answered`, without what is being asked again (`PlayWebsite.answered`). */
export function onlineReads(
  website: PlayWebsite,
  play: OnlinePlay,
  taken: 'known' | 'answered' = 'known',
): OnlineReads {
  const difficulty = beatmapOf(play);
  const who = playerOf(play);
  const player = who === null ? null : website[taken]('osuApi.user', who);
  // Whose best scores are asked for is known also while the player is asked again.
  const known = who === null ? null : valueIn(website.known('osuApi.user', who));
  return {
    beatmap: difficulty === null ? null : website[taken]('osuApi.beatmap', difficulty),
    player,
    topPlays: known === null ? null : website[taken]('osuApi.userBest', topPlaysOf(known)),
  };
}

type PartChannel = 'osuApi.beatmap' | 'osuApi.user' | 'osuApi.userBest';

/** The questions about the parts of `play` that can be asked now, as `of` answers each. */
function ofParts<T>(
  website: PlayWebsite,
  play: OnlinePlay,
  of: <C extends PartChannel>(channel: C, question: Question<C>) => T,
): T[] {
  const difficulty = beatmapOf(play);
  const who = playerOf(play);
  const known = who === null ? null : valueIn(website.known('osuApi.user', who));
  return [
    ...(difficulty === null ? [] : [of('osuApi.beatmap', difficulty)]),
    ...(who === null ? [] : [of('osuApi.user', who)]),
    ...(known === null ? [] : [of('osuApi.userBest', topPlaysOf(known))]),
  ];
}

export function isPartDue(website: PlayWebsite, play: OnlinePlay): boolean {
  return ofParts(website, play, (channel, question) => website.isDue(channel, question)).includes(
    true,
  );
}

export function isPartPending(website: PlayWebsite, play: OnlinePlay): boolean {
  return ofParts(website, play, (channel, question) =>
    website.isPending(channel, question),
  ).includes(true);
}

/** `PlayWebsite.renew` for each part of `play`. */
export async function renewParts(website: PlayWebsite, play: OnlinePlay): Promise<void> {
  await Promise.all(
    ofParts(website, play, (channel, question) => website.renew(channel, question)),
  );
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
