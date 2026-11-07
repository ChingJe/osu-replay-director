/**
 * A typical play's questions to the osu! API, as the application asks them: the playback's
 * widgets (with a leaderboard of 50 players), its scenes, an export of it, a thumbnail made from
 * another replay of the same player on the beatmap, and the YouTube text (which reads only what
 * the thumbnail has). The web side checks that its code asks nothing else of the API; the server
 * side that its client sends one request for each question (and one for a token), however often
 * and however close together they are asked, and downloads the 51 profile pictures without a
 * single API request. Together they fail when the play costs more requests.
 *
 * Every id and name is made up (the server's fixtures use the same ones).
 */

export const FLOW_MD5 = '0123456789abcdef0123456789abcdef';
export const FLOW_BEATMAP_ID = 9000001;
export const FLOW_PLAYER = { userId: 6000001, username: 'Fixture Player' } as const;
/** The players on the leaderboard, none of them the player. */
export const FLOW_RIVALS = 50;

/** Where the made-up player `userId`'s profile picture is. */
export function flowAvatarUrl(userId: number): string {
  return `https://a.ppy.sh/${userId}?1700000000.png`;
}

/** The leaderboard's players' ids, best first. */
export function flowRivalIds(): number[] {
  return Array.from({ length: FLOW_RIVALS }, (_, index) => 7000001 + index);
}

/** The questions to the API (not the picture downloads), each once, as channel and request. */
export const FLOW_QUESTIONS: readonly (readonly [string, unknown])[] = [
  ['osuApi.beatmap', { md5: FLOW_MD5 }],
  ['osuApi.leaderboard', { beatmapId: FLOW_BEATMAP_ID, mods: [], limit: 50 }],
  ['osuApi.user', { username: FLOW_PLAYER.username }],
  ['osuApi.userBest', { userId: FLOW_PLAYER.userId, limit: 100 }],
];

/**
 * The API requests the flow costs: a token and one for each question. Before the layout preset
 * pictures came from the API's answers, one more was spent on the player's picture alone (the
 * leaderboard's players had none).
 */
export const FLOW_API_REQUESTS = 1 + FLOW_QUESTIONS.length;
