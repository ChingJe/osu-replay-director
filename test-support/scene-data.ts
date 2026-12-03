/**
 * Made-up scene data for tests and screenshots: a play of a fictional difficulty by a fictional
 * player, with or without the osu! API, passed or failed. Every name, id and number is invented.
 */
import { DEFAULT_MODS_FILTER, effectiveModsFilter } from '../packages/core/src/index.ts';
import type { ExportOnline, OsuScore, OsuUser, SceneData } from '../packages/core/src/index.ts';
import { TEST_SAMPLE_SCENE_DATA as SAMPLE_SCENE_DATA } from './sample-play.ts';

/** A deep copy of plain data, so that tests can change the data freely. */
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** 2026-10-12 21:47 in local time. */
export const SAMPLE_PLAYED_AT = SAMPLE_SCENE_DATA.player.playedAt!;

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
  options: {
    title?: string;
    userId?: number;
    username?: string;
    beatmapId?: number;
    totalScore?: number;
    legacyTotalScore?: number | null;
    legacyScoreId?: number | null;
  } = {},
): OsuScore {
  return {
    scoreId: 1000 + Math.round(pp),
    legacyScoreId: options.legacyScoreId ?? null,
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
    totalScore: options.totalScore ?? 900_000,
    legacyTotalScore: options.legacyTotalScore ?? null,
    endedAt: SAMPLE_PLAYED_AT - 90 * 86_400_000,
    passed: true,
    hasReplay: true,
  };
}

export const SAMPLE_USER: OsuUser = {
  ...SAMPLE_SCENE_DATA.player.online!,
  avatarUrl: 'https://a.ppy.sh/1000?1700000000.png',
};

const TOP_PLAYS = SAMPLE_SCENE_DATA.online!.topPlays;

/** The names the tests' play has: the core's sample says "Sample …", the scenes' baselines were drawn with these. */
const BEATMAP_NAMES = {
  title: 'Velvet Horizon',
  artist: 'Lumen Drift',
  version: 'Crimson Insane',
  creator: 'Kaelin',
};

/** The sample play (the core's, which the style picker's thumbnails show, under the tests' names); `online` keeps the website's data, `failed` makes it fail at 70 %. */
export function sampleSceneData(options: { online: boolean; failed: boolean }): SceneData {
  const data = copy(SAMPLE_SCENE_DATA) as SceneData;
  Object.assign(data.beatmap, BEATMAP_NAMES);
  if (data.beatmap.online) Object.assign(data.beatmap.online, BEATMAP_NAMES);
  if (options.online) {
    // The tests' sample user has a picture address; the core's, which no picture is fetched for, has none.
    data.player.online = copy(SAMPLE_USER);
  } else {
    data.player.online = null;
    data.beatmap.online = null;
    data.online = null;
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
      data.online = { ...data.online, leaderboardRank: null };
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
    boards: [
      {
        filter: JSON.stringify(effectiveModsFilter(DEFAULT_MODS_FILTER)),
        order: null,
        scores: [rival, sampleScore(650, { beatmapId: 9001 })],
        incomplete: false,
        limits: [],
      },
    ],
    player: SAMPLE_USER,
    topPlays: TOP_PLAYS,
    avatars: [
      { userId: 4242, sha256: 'a'.repeat(64) },
      { userId: 77, sha256: 'b'.repeat(64) },
    ],
    pictures: [],
  });
}

/** A snapshot of a play the website told nothing of (no API). */
export const EMPTY_ONLINE: ExportOnline = Object.freeze({
  beatmap: null,
  boards: [],
  player: null,
  topPlays: null,
  avatars: [],
  pictures: [],
}) as unknown as ExportOnline;
