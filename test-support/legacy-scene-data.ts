/**
 * The sample play the first built-in cards (the Classic and Compact player and beatmap cards)
 * were drawn from, kept as it was so that their frame snapshots stay what they were while the
 * public sample (`SAMPLE_SCENE_DATA`) follows the new cards' design. Made up like it: every name,
 * id and number is invented.
 */

import type { OsuScore, OsuUser, SceneData } from '../packages/core/src/index.ts';

/** 2026-10-12 21:47 in local time. */
const SAMPLE_PLAYED_AT = new Date(2026, 9, 12, 21, 47).getTime();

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
  options: { title?: string; userId?: number; username?: string; beatmapId?: number } = {},
): OsuScore {
  return {
    scoreId: 1000 + Math.round(pp),
    legacyScoreId: null,
    user: {
      userId: options.userId ?? 4242,
      username: options.username ?? 'Sample Player',
      countryCode: 'FI',
      avatarUrl: null,
    },
    beatmapId: options.beatmapId ?? 7000 + Math.round(pp),
    mods: [{ acronym: 'HD' }, { acronym: 'DT' }],
    statistics: { ...STATISTICS, great: 900, ok: 20 },
    maxCombo: 1200,
    accuracy: 0.9821,
    rank: 'SH',
    pp,
    totalScore: 900_000,
    legacyTotalScore: null,
    endedAt: SAMPLE_PLAYED_AT - 90 * 86_400_000,
    passed: true,
    hasReplay: true,
  };
}

const SAMPLE_USER: OsuUser = {
  userId: 4242,
  username: 'Sample Player',
  countryCode: 'FI',
  globalRank: 1284,
  countryRank: 42,
  pp: 9872.4,
  accuracy: 0.98413,
  playCount: 84_231,
  playTimeSeconds: 4_331_000,
  level: 102.64,
  badges: 3,
  monthlyPlayCounts: Array.from({ length: 96 }, (_, i) => ({
    month: `${2018 + Math.floor((10 + i) / 12)}-${String(((10 + i) % 12) + 1).padStart(2, '0')}`,
    count: Math.round(260 + 2100 * Math.exp(-(((i / 95 - 0.4) / 0.2) ** 2)) + 500 * (i / 95)),
  })),
  avatarUrl: null,
  coverUrl: null,
  countryName: 'Finland',
  badgeList: [],
  fetchedAt: SAMPLE_PLAYED_AT,
};

const TOP_PLAYS = [642, 611, 598, 571, 566, 559, 552, 548].map((pp, i) =>
  sampleScore(pp, { beatmapId: 8000 + i }),
);

const BASE: SceneData = {
  player: { name: 'Sample Player', playedAt: SAMPLE_PLAYED_AT, online: null },
  beatmap: {
    title: 'Sample Beatmap',
    artist: 'Sample Artist',
    version: 'Sample Difficulty',
    creator: 'Sample Mapper',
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
    strains: {
      sectionMs: 400,
      startTime: 0,
      skills: {
        aim: Array.from({ length: 480 }, (_, i) => 2 + Math.sin(i / 17) + Math.sin(i / 5) * 0.4),
        speed: Array.from({ length: 480 }, (_, i) => 1.5 + Math.cos(i / 23)),
      },
    },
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
    fcPp: 617.4,
    ssPp: 702.9,
    calculator: 'official calculator, 2026.718.0',
    failed: null,
  },
  online: null,
  pictures: {},
};

const WEBSITE: NonNullable<SceneData['online']> = {
  leaderboardRank: 1,
  previousFirst: sampleScore(571.2, { userId: 77, username: 'Sample Rival', beatmapId: 9001 }),
  topPlays: TOP_PLAYS,
  topPlayIndex: 3,
  totalPpBefore: 9872.4,
  totalPpAfter: 9901.2,
};

/** The sample play, passed, with the website's data. */
export const LEGACY_SAMPLE_SCENE_DATA: Readonly<SceneData> = Object.freeze({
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
