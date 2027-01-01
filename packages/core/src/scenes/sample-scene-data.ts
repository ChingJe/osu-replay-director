/**
 * A made-up play of a fictional difficulty by a fictional player, with the website's data: what
 * a card's thumbnail in the style picker shows, so that no real player, beatmap or score is ever
 * drawn there. Every name, id and number is invented. It has no pictures: nothing is downloaded
 * for it, so the cards show what they draw without a cover, a badge or a thumbnail.
 */

import type { OsuScore, OsuUser } from '../api-osu.ts';
import type { ReplayGrade } from '../api-library.ts';
import type { AppliedMod } from '../mods.ts';
import type { SceneData } from './scene-data.ts';

/** 2026-10-12 21:47 in local time. */
const SAMPLE_PLAYED_AT = new Date(2026, 9, 12, 21, 47).getTime();

const DAY_MS = 86_400_000;

const STATISTICS = {
  great: 0,
  ok: 0,
  meh: 0,
  miss: 0,
  largeTickHit: 0,
  largeTickMiss: 0,
  smallTickHit: 0,
  smallTickMiss: 0,
  sliderTailHit: 0,
};

/** A website score of the sample player (or another one) on some beatmap. */
function sampleScore(
  pp: number,
  options: {
    userId?: number;
    username?: string;
    beatmapId?: number;
    rank?: ReplayGrade;
    mods?: AppliedMod[];
    daysAgo?: number;
    accuracy?: number;
    beatmap?: { title: string; version: string };
  } = {},
): OsuScore {
  return {
    scoreId: 1000 + Math.round(pp),
    legacyScoreId: null,
    user: {
      userId: options.userId ?? 4242,
      username: options.username ?? 'nightwhisk',
      countryCode: 'FI',
      avatarUrl: null,
    },
    beatmapId: options.beatmapId ?? 7000 + Math.round(pp),
    ...(options.beatmap === undefined ? {} : { beatmap: { ...options.beatmap, coverUrl: null } }),
    mods: options.mods ?? [{ acronym: 'HD' }, { acronym: 'DT' }],
    statistics: { ...STATISTICS, great: 900, ok: 20 },
    maxCombo: 1200,
    accuracy: options.accuracy ?? 0.9821,
    rank: options.rank ?? 'SH',
    pp,
    totalScore: 900_000,
    legacyTotalScore: null,
    endedAt: SAMPLE_PLAYED_AT - (options.daysAgo ?? 92) * DAY_MS,
    passed: true,
    hasReplay: true,
  };
}

/** The next number of a fixed random sequence (a small linear congruential generator). */
function randomSequence(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

/**
 * The plays per month, 96 months ending with the play's: a rise to a peak, then a slower climb, with
 * the noise of a fixed random sequence, so that every run of the program draws the same chart.
 */
function monthlyPlayCounts(): OsuUser['monthlyPlayCounts'] {
  const months = 96;
  const random = randomSequence(3);
  const counts = Array.from({ length: months }, (_, i) => {
    const x = i / (months - 1);
    const level = 260 + 2100 * Math.exp(-(((x - 0.34) / 0.16) ** 2)) + 520 * x;
    return Math.max(80, level * (0.8 + random() * 0.32));
  });
  const peak = counts.indexOf(Math.max(...counts));
  return counts.map((count, i) => ({
    month: `${2018 + Math.floor((10 + i) / 12)}-${String(((10 + i) % 12) + 1).padStart(2, '0')}`,
    // The highest month is 2,410 and no other reaches it.
    count: i === peak ? 2410 : Math.min(2409, Math.round(count)),
  }));
}

const BADGE_FOLDER = 'https://assets.ppy.sh/profile-badges/';

const SAMPLE_USER: OsuUser = {
  userId: 4242,
  username: 'nightwhisk',
  countryCode: 'FI',
  countryName: 'Finland',
  globalRank: 1284,
  countryRank: 42,
  pp: 9872.4,
  accuracy: 0.98413,
  playCount: 84_231,
  playTimeSeconds: 4_330_800,
  level: 102.64,
  badges: 4,
  badgeList: [
    { imageUrl: `${BADGE_FOLDER}sample-1@2x.png`, description: 'Aurora Open champion' },
    { imageUrl: `${BADGE_FOLDER}sample-2@2x.png`, description: 'Midwinter Cup finalist' },
    { imageUrl: `${BADGE_FOLDER}sample-3@2x.png`, description: 'Lantern Festival winner' },
    { imageUrl: `${BADGE_FOLDER}sample-4@2x.png`, description: 'Beatmap spotlight 2025' },
  ],
  coverUrl: null,
  monthlyPlayCounts: monthlyPlayCounts(),
  avatarUrl: null,
  fetchedAt: SAMPLE_PLAYED_AT,
};

/** The player's best scores before this play: title, difficulty, grade, mods, pp, days ago. */
const TOP_PLAYS: readonly {
  title: string;
  version: string;
  rank: ReplayGrade;
  mods: string[];
  pp: number;
  daysAgo: number;
}[] = [
  {
    title: 'Glass Cathedral',
    version: 'Splinters',
    rank: 'SH',
    mods: ['HD', 'DT'],
    pp: 642,
    daysAgo: 92,
  },
  {
    title: 'Paper Lanterns',
    version: 'Wildfire',
    rank: 'SH',
    mods: ['HD', 'HR'],
    pp: 611,
    daysAgo: 400,
  },
  { title: 'Northbound Echo', version: 'Aurora', rank: 'A', mods: ['DT'], pp: 598, daysAgo: 152 },
  {
    title: 'Cinder & Salt',
    version: 'Ember',
    rank: 'A',
    mods: ['HD', 'DT'],
    pp: 571,
    daysAgo: 245,
  },
  { title: 'Tidal Clockwork', version: 'Spring Tide', rank: 'S', mods: [], pp: 566, daysAgo: 800 },
  {
    title: 'Starlight Cascade',
    version: "Velvetine's Extra",
    rank: 'S',
    mods: ['HR'],
    pp: 559,
    daysAgo: 92,
  },
  { title: 'Hollow Orbit', version: 'Orbit', rank: 'A', mods: ['HD', 'DT'], pp: 552, daysAgo: 400 },
  { title: 'Ember Signal', version: 'Signal Fire', rank: 'A', mods: ['DT'], pp: 548, daysAgo: 186 },
];

/**
 * The best scores the website lists for the player. The play (584pp) is better than the fourth
 * and worse than the third, so that it takes the fourth place (index 3) and pushes the rest down.
 */
const BEST_SCORES = TOP_PLAYS.map((play, i) =>
  sampleScore(play.pp, {
    beatmapId: 8000 + i,
    rank: play.rank,
    mods: play.mods.map((acronym) => ({ acronym })),
    daysAgo: play.daysAgo,
    beatmap: { title: play.title, version: play.version },
  }),
);

/**
 * The strain of the play's 321 sections (400 ms of play time each, 600 ms of beatmap time at the
 * rate of DT): aim and speed rise and fall in waves with a hard stretch each, and reading builds
 * towards the end. A fixed random sequence puts the noise in, as in the monthly plays.
 */
function sampleStrains(): NonNullable<SceneData['beatmap']['strains']> {
  const sections = 321;
  const random = randomSequence(11);
  const aim: number[] = [];
  const speed: number[] = [];
  const reading: number[] = [];
  for (let i = 0; i < sections; i++) {
    const x = i / (sections - 1);
    // The first and last sections are easy.
    const edge = x < 0.04 || x > 0.97 ? -1 : 0;
    const hardAim = x > 0.62 && x < 0.8 ? 0.3 : 0;
    const hardSpeed = x > 0.3 && x < 0.44 ? 0.24 : 0;
    const hardReading = x > 0.5 && x < 0.66 ? 0.14 : 0;
    aim.push(
      Math.max(
        0.03,
        0.34 +
          0.16 * Math.sin(x * 19) +
          0.1 * Math.sin(x * 47 + 1) +
          hardAim +
          0.25 * edge +
          random() * 0.12,
      ),
    );
    speed.push(
      Math.max(0.03, 0.22 + 0.13 * Math.sin(x * 13 + 2) + hardSpeed + 0.18 * edge + random() * 0.1),
    );
    reading.push(
      Math.max(
        0.02,
        0.1 + 0.06 * Math.sin(x * 29 + 0.5) + 0.12 * x + hardReading + 0.1 * edge + random() * 0.06,
      ),
    );
  }
  return { sectionMs: 600, startTime: 0, skills: { aim, speed, reading } };
}

const BASE: SceneData = {
  player: { name: 'nightwhisk', playedAt: SAMPLE_PLAYED_AT, online: null },
  beatmap: {
    title: 'Velvet Horizon',
    artist: 'Lumen Drift',
    version: 'Crimson Insane',
    creator: 'Kaelin',
    base: { cs: 4, ar: 9, od: 8, hp: 6, bpm: { main: 180, min: 180, max: 180 }, lengthMs: 192_600 },
    cs: 4,
    ar: 10.333,
    od: 9.778,
    hp: 6,
    arMs: 400,
    odMs: 21.33,
    csPx: 36.48,
    bpm: { main: 270, min: 270, max: 270 },
    lengthMs: 128_400,
    stars: 7.214,
    maxCombo: 1284,
    strains: sampleStrains(),
    backgroundUrl: null,
    online: null,
  },
  play: {
    client: 'stable',
    mods: [{ acronym: 'HD' }, { acronym: 'DT' }],
    auto: false,
    score: 52_418_270,
    accuracy: 0.98714,
    maxCombo: 1201,
    counts: { count300: 912, count100: 18, count50: 0, countMiss: 0 },
    grade: 'SH',
    pp: 584.3,
    fcPp: 597.4,
    ssPp: 702.9,
    sliderBreaks: 0,
    unstableRate: 98.2,
    calculator: 'official calculator, 2026.718.0',
    failed: null,
  },
  online: null,
  pictures: {},
};

const WEBSITE: NonNullable<SceneData['online']> = {
  leaderboardRank: 1,
  leaderboardFilter: null,
  previousFirst: null,
  topPlays: BEST_SCORES,
  topPlayIndex: 3,
  topPlayIsNew: true,
  totalPpBefore: 9872.4,
  totalPpAfter: 9901.2,
};

/** The sample play, passed, with the website's data. */
export const SAMPLE_SCENE_DATA: Readonly<SceneData> = Object.freeze({
  ...BASE,
  player: { ...BASE.player, online: SAMPLE_USER },
  beatmap: {
    ...BASE.beatmap,
    online: {
      beatmapId: 9001,
      beatmapsetId: 3001,
      md5: 'fedcba9876543210'.repeat(2),
      version: BASE.beatmap.version,
      title: BASE.beatmap.title,
      artist: BASE.beatmap.artist,
      creator: BASE.beatmap.creator,
      status: 'ranked' as const,
      maxCombo: 1284,
      playCount: 1_204_331,
      passCount: 144_520,
      favouriteCount: 2931,
      rankedDate: new Date(2025, 2, 14, 12).getTime(),
    },
  },
  online: WEBSITE,
});

/** Another made-up play of the same beatmap, which a card of two plays shows beside the first. */
export const SAMPLE_SECOND_SCENE_DATA: Readonly<SceneData> = Object.freeze({
  ...SAMPLE_SCENE_DATA,
  player: {
    name: 'quillmoss',
    playedAt: SAMPLE_PLAYED_AT + 2 * DAY_MS,
    online: {
      ...SAMPLE_USER,
      userId: 4243,
      username: 'quillmoss',
      countryCode: 'CA',
      countryName: 'Canada',
      globalRank: 2156,
      countryRank: 97,
      pp: 9120.7,
    },
  },
  play: {
    ...BASE.play,
    mods: [{ acronym: 'DT' }],
    score: 41_306_950,
    accuracy: 0.97362,
    maxCombo: 864,
    counts: { count300: 894, count100: 33, count50: 1, countMiss: 2 },
    grade: 'A' as const,
    pp: 498.6,
    fcPp: 552.1,
    unstableRate: 111.4,
  },
  online: null,
});
