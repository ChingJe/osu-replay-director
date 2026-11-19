/**
 * Made-up scene data for tests and screenshots: a play of a fictional difficulty by a fictional
 * player, with or without the osu! API, passed or failed. Every name, id and number is invented.
 */
import type { ExportOnline, OsuScore, OsuUser, SceneData } from '../packages/core/src/index.ts';

/** A deep copy of plain data, so that tests can change the data freely. */
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** 2026-10-12 21:47 in local time. */
export const SAMPLE_PLAYED_AT = new Date(2026, 9, 12, 21, 47).getTime();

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
export function sampleScore(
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

export const SAMPLE_USER: OsuUser = {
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
  avatarUrl: 'https://a.ppy.sh/1000?1700000000.png',
  fetchedAt: SAMPLE_PLAYED_AT,
};

const TOP_PLAYS = [642, 611, 598, 571, 566, 559, 552, 548].map((pp, i) =>
  sampleScore(pp, { beatmapId: 8000 + i }),
);

const OFFLINE: SceneData = {
  player: { name: 'Sample Player', playedAt: SAMPLE_PLAYED_AT, online: null },
  beatmap: {
    title: 'Velvet Horizon',
    artist: 'Lumen Drift',
    version: 'Crimson Insane',
    creator: 'Kaelin',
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
};

const ONLINE: Pick<SceneData, 'online'> = {
  online: {
    leaderboardRank: 1,
    previousFirst: sampleScore(571.2, { userId: 77, username: 'tidepool', beatmapId: 9001 }),
    topPlays: TOP_PLAYS,
    topPlayIndex: 3,
    totalPpBefore: 9872.4,
    totalPpAfter: 9901.2,
  },
};

/** The sample play; `online` adds the website's data, `failed` makes it fail at 70 %. */
export function sampleSceneData(options: { online: boolean; failed: boolean }): SceneData {
  const data = copy(OFFLINE);
  if (options.online) {
    data.player.online = copy(SAMPLE_USER);
    data.beatmap.online = {
      beatmapId: 9001,
      beatmapsetId: 3001,
      md5: 'fedcba9876543210'.repeat(2),
      version: data.beatmap.version,
      title: data.beatmap.title,
      artist: data.beatmap.artist,
      creator: data.beatmap.creator,
      status: 'ranked',
      maxCombo: 1284,
      playCount: 1_204_331,
      passCount: 144_520,
      favouriteCount: 2931,
      rankedDate: new Date(2025, 2, 14, 12).getTime(),
    };
    data.online = copy(ONLINE.online);
  }
  if (options.failed) {
    data.play = {
      ...data.play,
      score: 18_204_551,
      accuracy: 0.914,
      maxCombo: 412,
      counts: { count300: 498, count100: 61, count50: 9, countMiss: 8 },
      grade: 'F',
      pp: null,
      fcPp: null,
      failed: { atMs: 89_880, fraction: 0.7 },
    };
    if (data.online) {
      data.online = { ...data.online, leaderboardRank: null, previousFirst: null };
      data.online.topPlayIndex = null;
      data.online.totalPpAfter = null;
    }
  }
  return data;
}

/** A job's snapshot of the website's data of the sample play (`ExportJob.online`). */
export function sampleOnline(): ExportOnline {
  const scene = sampleSceneData({ online: true, failed: false });
  const rival = sampleScore(700, { userId: 77, username: 'tidepool', beatmapId: 9001 });
  rival.user.avatarUrl = 'https://a.ppy.sh/77?1700000000.png';
  return copy({
    beatmap: scene.beatmap.online,
    leaderboard: [rival, sampleScore(650, { beatmapId: 9001 })],
    leaderboardIncomplete: false,
    player: SAMPLE_USER,
    topPlays: TOP_PLAYS,
    avatars: [
      { userId: 4242, sha256: 'a'.repeat(64) },
      { userId: 77, sha256: 'b'.repeat(64) },
    ],
  });
}

/** A snapshot of a play the website told nothing of (no API). */
export const EMPTY_ONLINE: ExportOnline = Object.freeze({
  beatmap: null,
  leaderboard: null,
  leaderboardIncomplete: false,
  player: null,
  topPlays: null,
  avatars: [],
}) as unknown as ExportOnline;
