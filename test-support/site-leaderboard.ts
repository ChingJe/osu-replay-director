// The made-up online data of the manual site pictures: one beatmap's website record and its
// global leaderboard. No name can be a real osu! account, no id is within the range osu! hands out, and no
// player has a picture, so the app draws its letter tiles.
import type { OsuBeatmap, OsuLeaderboard, OsuScore } from '../packages/core/src/index.ts';

/**
 * The players of the leaderboard: a common first name and a last-name initial with a period. The
 * period is a character osu! names cannot contain, so no real player can be named by one.
 */
export const SITE_LEADERBOARD_NAMES: readonly string[] = [
  'Emma W.',
  'Peter S.',
  'Mike T.',
  'Karen K.',
  'David L.',
  'Lucy P.',
  'Tom H.',
  'Anna B.',
  'James R.',
  'Olivia M.',
  'Chris D.',
  'Laura F.',
];

/** What osu! allows in a username: 2–15 of letters, digits, space, `-`, `_`, `[` and `]`. */
export function isPossibleOsuUsername(name: string): boolean {
  return /^[A-Za-z0-9 _[\]-]{2,15}$/.test(name);
}

/**
 * Ids of the made-up records, above 9 trillion: far beyond the ids osu! has given out, so none
 * of them names a real beatmap, score or player. The row shape needs them; they stay safe
 * integers.
 */
export const SITE_ID_FLOOR = 9_000_000_000_000;
const BEATMAP_ID = SITE_ID_FLOOR + 1;
const FIRST_SCORE_ID = SITE_ID_FLOOR + 1_000;
const FIRST_USER_ID = SITE_ID_FLOOR + 2_000;

/** Share of the best play's pp and accuracy of each row, best first. */
const ROWS = [
  { share: 0.97, accuracy: 0.995, mods: [], rank: 'S', misses: 0 },
  { share: 0.93, accuracy: 0.989, mods: ['HD'], rank: 'S', misses: 0 },
  { share: 0.88, accuracy: 0.981, mods: [], rank: 'S', misses: 1 },
  { share: 0.84, accuracy: 0.975, mods: ['HR'], rank: 'A', misses: 1 },
  { share: 0.79, accuracy: 0.968, mods: [], rank: 'A', misses: 2 },
  { share: 0.74, accuracy: 0.961, mods: ['HD'], rank: 'A', misses: 2 },
  { share: 0.69, accuracy: 0.954, mods: [], rank: 'A', misses: 3 },
  { share: 0.64, accuracy: 0.947, mods: [], rank: 'A', misses: 4 },
  { share: 0.58, accuracy: 0.936, mods: ['HR'], rank: 'B', misses: 5 },
  { share: 0.52, accuracy: 0.925, mods: [], rank: 'B', misses: 6 },
  { share: 0.47, accuracy: 0.914, mods: [], rank: 'B', misses: 8 },
  { share: 0.41, accuracy: 0.902, mods: ['HD'], rank: 'B', misses: 9 },
] as const;

export interface SiteBeatmapFacts {
  /** The played difficulty's `.osu` MD5, lower-case hex. */
  md5: string;
  /** The difficulty's name, and its set's title, artist and mapper as the library shows them. */
  version: string;
  title: string;
  artist: string;
  creator: string;
  /** Hit objects and the max combo of a full combo. */
  objects: number;
  maxCombo: number;
  /** The difficulty's star rating, to scale the pp of the rows. */
  stars: number;
}

/** The website's record of the beatmap. */
export function siteBeatmap(facts: SiteBeatmapFacts): OsuBeatmap {
  return {
    beatmapId: BEATMAP_ID,
    beatmapsetId: BEATMAP_ID,
    md5: facts.md5,
    version: facts.version,
    title: facts.title,
    artist: facts.artist,
    creator: facts.creator,
    status: 'ranked',
    maxCombo: facts.maxCombo,
    playCount: 48_210,
    passCount: 17_930,
    favouriteCount: 612,
    rankedDate: Date.UTC(2024, 5, 1),
  };
}

/** The pp of a clean play, roughly what ranked maps of this star rating give. */
function topPp(stars: number): number {
  return 5.3 * stars * stars;
}

/** The global leaderboard of the beatmap: made-up players, all below a full-combo Auto play. */
export function siteLeaderboard(facts: SiteBeatmapFacts, now: number): OsuLeaderboard {
  const scores: OsuScore[] = ROWS.map((row, index) => {
    const misses = Math.min(row.misses, facts.objects);
    const meh = Math.round((1 - row.accuracy) * facts.objects * 0.15);
    const ok = Math.round((1 - row.accuracy) * facts.objects * 0.8);
    return {
      scoreId: FIRST_SCORE_ID + index,
      legacyScoreId: null,
      user: {
        userId: FIRST_USER_ID + index,
        username: SITE_LEADERBOARD_NAMES[index]!,
        countryCode: null,
        avatarUrl: null,
      },
      beatmapId: BEATMAP_ID,
      mods: row.mods.map((acronym) => ({ acronym })),
      statistics: {
        great: Math.max(0, facts.objects - misses - ok - meh),
        ok,
        meh,
        miss: misses,
        largeTickHit: 0,
        largeTickMiss: 0,
        smallTickHit: 0,
        smallTickMiss: 0,
        sliderTailHit: 0,
      },
      maxCombo: Math.max(1, Math.round(facts.maxCombo * (1 - 0.045 * (index + 1)))),
      accuracy: row.accuracy,
      rank: row.rank,
      pp: Math.round(topPp(facts.stars) * row.share * 10) / 10,
      totalScore: 985_000 - index * 28_000,
      legacyTotalScore: null,
      endedAt: now - (index + 2) * 86_400_000,
      passed: true,
      hasReplay: false,
    };
  });
  return { beatmapId: BEATMAP_ID, mods: [], scores, fetchedAt: now };
}
