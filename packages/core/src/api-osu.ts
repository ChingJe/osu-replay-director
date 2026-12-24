/**
 * The osu! API over IPC: the payloads of the `osuApi.*` channels of `IpcContract` (see
 * `api.ts`). The API is optional. Each user registers their own OAuth application on the osu!
 * website and gives the application its client id and secret; the main process keeps the
 * secret in the system's keychain, asks for tokens with the client-credentials grant (no osu!
 * login), limits itself to {@link OSU_API_REQUESTS_PER_MINUTE} requests a minute and caches
 * the answers. Without it, everything but online data (player cards, leaderboards, score links)
 * works.
 *
 * The types here are the application's own, mapped from the API's JSON (osu! API v2,
 * `x-api-version: 20240529`), so that the renderer never depends on the website's field names.
 * Times are milliseconds since 1970-01-01 UTC.
 */

import type { AssetInfo } from './api-assets.ts';
import type { ApiErrorCode, EmptyRequest } from './api.ts';
import type { ImportResult, ReplayGrade } from './api-library.ts';
import type { ScoreStatistics } from './api-performance.ts';
import type { AppliedMod } from './mods.ts';
import { MAX_PICTURES } from './asset-refs.ts';
import type { KeptPlayer } from './export/kept-website.ts';

/**
 * Most requests the application sends in any 60 seconds, all kinds together: half of the 60 the
 * API's terms ask for, so that the user's other tools keep room. Requests over the limit wait
 * their turn (up to 60 seconds, else `API_RATE_LIMITED`).
 */
export const OSU_API_REQUESTS_PER_MINUTE = 30;

/**
 * Shortest time between two replay downloads, ms: the website allows about ten a minute and
 * answers 429 beyond that. Downloads also count towards the overall limit.
 */
export const OSU_API_DOWNLOAD_INTERVAL_MS = 6500;

/**
 * - `notConfigured`: no client id and secret stored.
 * - `connected`: the stored credentials gave a token the last time one was asked for.
 * - `invalidCredentials`: the website refused them (wrong, or the application was deleted).
 * - `unreachable`: the website could not be reached the last time (offline, blocked).
 * - `keychainUnavailable`: the system offers no keychain to keep the secret in (some Linux
 *   desktops); the API cannot be set up.
 * - `newerFile`: a newer version of the application stored the credentials; they are left as they
 *   are, so the API cannot be set up either.
 */
export type OsuApiState =
  | 'notConfigured'
  | 'connected'
  | 'invalidCredentials'
  | 'unreachable'
  | 'keychainUnavailable'
  | 'newerFile';

/** The answer of `osuApi.status`, and the payload of the `osuApi.changed` event. */
export interface OsuApiStatus {
  state: OsuApiState;
  /** The stored client id; null when none is stored. */
  clientId: number | null;
  /** Requests sent in the last 60 seconds (the settings show "4 / 30"). */
  requestsLastMinute: number;
  /** {@link OSU_API_REQUESTS_PER_MINUTE}. */
  requestsPerMinute: number;
  /**
   * Where the secret is kept, for the settings' note: "Windows data protection (DPAPI)", or the Linux secret store Electron found ("GNOME Keyring", "KWallet").
   */
  keychain: string;
  /** When a token was last asked for, successfully or not; null if never. */
  checkedAt: number | null;
}

/** What the setup wizard sends: the OAuth application's id and secret, as the website shows them. */
export interface OsuApiCredentials {
  clientId: number;
  /** 1–200 characters. Never sent back to the renderer, never logged. */
  clientSecret: string;
}

/** What the website told of a beatmap, a leaderboard, a player or their best scores, and when. */
export interface OsuApiAnswer<T> {
  value: T;
  fetchedAt: number;
  /** Why the website could not be asked for a newer one, for an answer that had expired; else null. */
  expired: ApiErrorCode | null;
}

/** What a caller takes as the answer of a read, and how long it waits. */
export interface ReadTerms {
  /** Whether an expired answer is taken where the website gives none; false when absent. */
  allowExpired?: boolean | undefined;
  /**
   * How long the caller waits, ms (0–{@link MAX_READ_WITHIN_MS}): at the end of it the website
   * counts as not reached. Absent: until it answers or asking it has failed.
   */
  withinMs?: number | undefined;
  /** Whether the website is asked even where a fresh answer is kept; false when absent. */
  refresh?: boolean | undefined;
  /**
   * The reads of one group wait for the request limit as long as it takes, and
   * `osuApi.dropReads` takes back those not sent yet.
   */
  group?: string | undefined;
}

/** The longest name of a group of reads. */
export const MAX_READ_GROUP_LENGTH = 64;

export const MAX_READ_WITHIN_MS = 120_000;

/** The website's beatmap states. */
export type OsuRankStatus =
  'graveyard' | 'wip' | 'pending' | 'ranked' | 'approved' | 'qualified' | 'loved';

/** A difficulty on the website (`GET /beatmaps/lookup`, `GET /beatmaps/{id}`). */
export interface OsuBeatmap {
  beatmapId: number;
  beatmapsetId: number;
  /** MD5 of the website's `.osu`, lower-case hex; null when the website gives none. */
  md5: string | null;
  /** Difficulty name. */
  version: string;
  title: string;
  artist: string;
  /** The set's mapper. */
  creator: string;
  status: OsuRankStatus;
  maxCombo: number | null;
  /** Plays and passes of this difficulty (the beatmap card shows the pass rate). */
  playCount: number;
  passCount: number;
  /** The set's favourites. */
  favouriteCount: number;
  /** When the set was ranked (or loved, qualified); null for the others. */
  rankedDate: number | null;
}

/** A player as a score or leaderboard names them. */
export interface OsuUserSummary {
  userId: number;
  username: string;
  /** ISO 3166-1 alpha-2, upper case; null when unknown. */
  countryCode: string | null;
  /**
   * Where the player's profile picture is, on the website's image host (`isWebsitePictureUrl`); null
   * when they have none (the website's stand-in picture) or the website named another host.
   */
  avatarUrl: string | null;
}

/**
 * The beatmap of a score as the website names it when it sends the score with the beatmap (a
 * player's best scores do; a beatmap's leaderboard does not).
 */
export interface OsuScoreBeatmap {
  title: string;
  /** Difficulty name. */
  version: string;
  /** The set's card cover (`isWebsitePictureUrl`); null when the website names none. */
  coverUrl: string | null;
}

/** A badge a player was awarded, as the profile lists it. */
export interface OsuBadge {
  /** The badge's picture (`isWebsitePictureUrl`): the 2x one when the website has it. */
  imageUrl: string;
  description: string;
}

/** A score on the website (osu!standard only). */
export interface OsuScore {
  /** The website's score id (`/scores/{id}`). */
  scoreId: number;
  /** stable's score id for a score set on stable (`/scores/osu/{id}`); null for lazer scores. */
  legacyScoreId: number | null;
  user: OsuUserSummary;
  beatmapId: number;
  /** The beatmap's title, difficulty and cover, when the website sent them with the score. */
  beatmap?: OsuScoreBeatmap;
  /** As a replay of the score would carry them (a stable score's include `CL`). */
  mods: AppliedMod[];
  statistics: ScoreStatistics;
  maxCombo: number;
  /** 0–1. */
  accuracy: number;
  rank: ReplayGrade;
  /** null for a score the website gives no pp (unranked beatmap, failed). */
  pp: number | null;
  /** The website's total score (standardised). */
  totalScore: number;
  /** stable's score (ScoreV1) for a stable score; null for lazer scores. */
  legacyTotalScore: number | null;
  /** When the play ended. */
  endedAt: number;
  passed: boolean;
  /** Whether the website keeps its replay (`osuApi.downloadReplay` works). */
  hasReplay: boolean;
}

/** A difficulty's global leaderboard (`GET /beatmaps/{id}/scores`), best first. */
export interface OsuLeaderboard {
  beatmapId: number;
  /** The mods filtered on (acronyms; empty for all), as asked. */
  mods: string[];
  scores: OsuScore[];
  /** When the website gave it (it may come from the cache). */
  fetchedAt: number;
}

/** A player's profile in osu!standard (`GET /users/{id}/osu`). */
export interface OsuUser extends OsuUserSummary {
  /** Global and country rank; null for inactive players. */
  globalRank: number | null;
  countryRank: number | null;
  /** The profile's pp; null when the website gave none (not a 0). */
  pp: number | null;
  /** 0–1; null when the website gave none (not a 0). */
  accuracy: number | null;
  playCount: number;
  playTimeSeconds: number;
  /** Level with its progress, e.g. 102.64. */
  level: number;
  /** How many badges the player has. */
  badges: number;
  /** The first {@link MAX_BADGE_LIST} of them, in the website's order. */
  badgeList: OsuBadge[];
  /** The picture on top of the profile (`isWebsitePictureUrl`); null when the website names none. */
  coverUrl: string | null;
  /** The player's country by name (`Finland`); null when unknown. */
  countryName: string | null;
  /** Plays per month, oldest first; `month` is `YYYY-MM`. */
  monthlyPlayCounts: { month: string; count: number }[];
  fetchedAt: number;
}

/** Most badges {@link OsuUser.badgeList} keeps: as many as a card shows. */
export const MAX_BADGE_LIST = 8;

/**
 * How many scores the application asks of a difficulty's leaderboard (`osuApi.leaderboard`),
 * wherever it asks (the widgets, the library's tab, the thumbnail): one size, so that they all
 * share the one cached answer.
 */
export const LEADERBOARD_SIZE = 100;

/**
 * How many of a player's best scores the application asks for (`osuApi.userBest`): the ones the
 * website counts for the player's total pp, and one size, so that every caller shares the one
 * cached answer.
 */
export const TOP_PLAYS_SIZE = 100;

/** A picture's SHA-256; false: the website has none there; null: it could not be had. */
export type PictureAnswer = string | false | null;

/** Most pictures one `osuApi.pictures` request asks for: as many as a play shows. */
export const MAX_PICTURES_PER_REQUEST = MAX_PICTURES;

/**
 * A score link as the user pastes it: `https://osu.ppy.sh/scores/{id}` (any score), or
 * `https://osu.ppy.sh/scores/osu/{id}` (a stable score by its old id).
 */
export type ScoreLink = { kind: 'score'; id: number } | { kind: 'legacy'; id: number };

/**
 * The score a link names, before its replay is downloaded: enough for the paste dialog to show
 * what it is and whether its beatmap is in the library.
 */
export interface ScoreLinkPreview {
  link: ScoreLink;
  score: OsuScore;
  beatmap: OsuBeatmap;
  /** The difficulty of the library with the score's MD5, if any (the replay plays only then). */
  libraryBeatmap: { setId: string; md5: string } | null;
}

/** The `osuApi.*` channels; part of `IpcContract`. */
export interface OsuApiChannels {
  'osuApi.status': { request: EmptyRequest; response: OsuApiStatus };
  /**
   * Tests `credentials` by asking for a token; only when that works, stores them (the secret in
   * the keychain) in place of any stored before. Fails with API_UNAUTHORIZED (the website
   * refused them), API_UNREACHABLE, KEYCHAIN_UNAVAILABLE, or NEWER_VERSION.
   */
  'osuApi.connect': { request: OsuApiCredentials; response: OsuApiStatus };
  /** Asks for a fresh token with the stored credentials (the "Test again" button). */
  'osuApi.test': { request: EmptyRequest; response: OsuApiStatus };
  /** Forgets the credentials and the token. Cached answers and downloaded replays stay. */
  'osuApi.disconnect': { request: EmptyRequest; response: OsuApiStatus };
  /** The difficulty with this `.osu` MD5 on the website; a null value when the website has none. */
  'osuApi.beatmap': {
    request: { md5: string } & ReadTerms;
    response: OsuApiAnswer<OsuBeatmap | null>;
  };
  /** What an earlier `osuApi.beatmap` kept and is still fresh; null for none. Nothing is sent. */
  'osuApi.cachedBeatmap': { request: { md5: string }; response: OsuBeatmap | null };
  /**
   * The global leaderboard of a difficulty, best first, at most `limit` (1–100) scores; only
   * scores with exactly these mods when `mods` (acronyms) is not empty. NOT_FOUND for an unknown
   * beatmap.
   */
  'osuApi.leaderboard': {
    request: { beatmapId: number; mods: string[]; limit: number } & ReadTerms;
    response: OsuApiAnswer<OsuLeaderboard>;
  };
  /**
   * What an earlier `osuApi.leaderboard` with the same arguments kept and is still fresh; null
   * when there is none. Nothing is sent to the website, so it never counts towards the request
   * limit (the library screen shows a leaderboard that is already known without asking).
   */
  'osuApi.cachedLeaderboard': {
    request: { beatmapId: number; mods: string[]; limit: number };
    response: OsuLeaderboard | null;
  };
  /** The reads of `group` that have not been sent yet fail, and are not sent. */
  'osuApi.dropReads': { request: { group: string }; response: null };
  /**
   * A player's profile, by id, or by name (a replay only names its player; 1–32 characters,
   * matched as the website does, ignoring case). NOT_FOUND for an unknown or restricted player.
   */
  'osuApi.user': {
    request: ({ userId: number } | { username: string }) & ReadTerms;
    response: OsuApiAnswer<OsuUser>;
  };
  /** A player's best scores (pp order), at most `limit` (1–100). */
  'osuApi.userBest': {
    request: { userId: number; limit: number } & ReadTerms;
    response: OsuApiAnswer<OsuScore[]>;
  };
  /**
   * Downloads pictures of the website (profile pictures, covers, badges, beatmap covers: the
   * addresses the API's answers carry, `isWebsitePictureUrl`; at most
   * {@link MAX_PICTURES_PER_REQUEST}) from the image hosts, a few at a time, and keeps them in
   * the cache folder: for each address in order, the SHA-256 of the picture (lower-case hex),
   * which the page reads at `ord://picture/<sha256>`; false for one the website has no picture
   * at; null for one that is not an address the application downloads from, could not be
   * downloaded or is not a picture taken. The
   * downloads are not API requests: they need no token and do not count towards the limit.
   * Pictures already kept are not downloaded again. One that has not come within `withinMs`
   * ({@link ReadTerms}) is null too.
   */
  'osuApi.pictures': {
    request: { urls: string[] } & Pick<ReadTerms, 'withinMs'>;
    response: PictureAnswer[];
  };
  /**
   * What a pasted link names. BAD_REQUEST when `link` is not a score link (`parseScoreLink`),
   * NOT_FOUND for a score the website does not have (or not an osu!standard one).
   */
  'osuApi.scoreLink': { request: { link: string }; response: ScoreLinkPreview };
  /**
   * Downloads the replay of a score and imports it into the library (as dropping the `.osr`
   * would; the replay is listed with `ReplayInfo.apiScoreId`). REPLAY_UNAVAILABLE when the
   * website keeps no replay for it. Sends `library.changed` for replays.
   */
  'osuApi.downloadReplay': { request: { score: ScoreLink }; response: ImportResult };
  /**
   * The players the API cache holds, expired answers included, and the project's `kept` one, the
   * most recently looked up first, the newer answer of the two for one player. Nothing is sent to
   * the website, and no credentials are needed.
   */
  'osuApi.knownPlayers': { request: { kept?: KeptPlayer }; response: OsuKnownPlayer[] };
  /**
   * The cached profile of one of those players, with those of its kept pictures that `pictures`
   * names copied into the asset folder. Nothing is downloaded. NOT_FOUND when the cache holds
   * the player no more.
   */
  'osuApi.copyPlayer': {
    request: { userId: number; pictures: PlayerCopyPicture[]; kept?: KeptPlayer };
    response: OsuPlayerCopy;
  };
}

/** A player an earlier look-up left in the API cache, as the list to fill from shows them. */
export interface OsuKnownPlayer {
  userId: number;
  username: string;
  countryCode: string | null;
  globalRank: number | null;
  /** The SHA-256 of their profile picture when it is kept; null: the initial is drawn. */
  avatar: string | null;
  /** When they were last looked up, ms since 1970. */
  lookedUpAt: number;
}

/** The pictures of a player a fill can ask for. */
export const PLAYER_COPY_PICTURES = ['avatar', 'cover', 'badges'] as const;
export type PlayerCopyPicture = (typeof PLAYER_COPY_PICTURES)[number];

/** A player looked up before, with their kept pictures copied into the asset folder. */
export interface OsuPlayerCopy {
  user: OsuUser;
  /** Null: not asked for, not kept, or not a picture that can be read. */
  avatar: AssetInfo | null;
  cover: AssetInfo | null;
  /** The badges whose picture was had, in the website's order. */
  badges: { picture: AssetInfo; description: string }[];
  /** The kept pictures that cannot be read, as a message names them (`cover`, `badge 2`). */
  unread: string[];
}

/** The names of {@link OsuApiChannels}; `IPC_CHANNELS` includes them. */
export const OSU_API_IPC_CHANNELS = [
  'osuApi.status',
  'osuApi.connect',
  'osuApi.test',
  'osuApi.disconnect',
  'osuApi.beatmap',
  'osuApi.cachedBeatmap',
  'osuApi.leaderboard',
  'osuApi.cachedLeaderboard',
  'osuApi.user',
  'osuApi.userBest',
  'osuApi.dropReads',
  'osuApi.pictures',
  'osuApi.scoreLink',
  'osuApi.downloadReplay',
  'osuApi.knownPlayers',
  'osuApi.copyPlayer',
] as const satisfies readonly (keyof OsuApiChannels)[];

/** The `osuApi.*` events; part of `IpcEvents`. */
export interface OsuApiEvents {
  /** The API's state or credentials changed (connected, refused, disconnected, unreachable). */
  'osuApi.changed': OsuApiStatus;
}
