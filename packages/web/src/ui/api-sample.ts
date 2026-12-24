/**
 * The play of the pictures that show what the osu! API adds: made up, by the author of this
 * project, whose name, numbers and picture are shown with their consent.
 */

import { SAMPLE_SCENE_DATA } from '@ord/core';
import type { OsuUser, SceneData, ScoreLinkPreview } from '@ord/core';

const FIRST_MONTH = { year: 2021, month: 7 } as const;
const MONTHLY_PLAYS: readonly number[] = [
  453, 4026, 2639, 2224, 2702, 1793, 2731, 2121, 3369, 3317, 3973, 2595, 3245, 3351, 1753, 2447,
  1953, 2164, 981, 1255, 3219, 3051, 2021, 1698, 2294, 2782, 1796, 1358, 942, 1033, 982, 969, 1224,
  971, 1182, 588, 733, 523, 463, 791, 1273, 758, 745, 787, 708, 479, 374, 163, 257, 143, 403, 416,
  393, 155, 110, 139, 94, 164, 148, 75, 83, 98, 131, 27,
];

function monthName(index: number): string {
  const months = FIRST_MONTH.month - 1 + index;
  const month = String((months % 12) + 1).padStart(2, '0');
  return `${FIRST_MONTH.year + Math.floor(months / 12)}-${month}`;
}

const NAME = 'x81u';

const USER: OsuUser = {
  userId: 0,
  username: NAME,
  countryCode: 'TW',
  countryName: 'Taiwan',
  globalRank: 20_177,
  countryRank: 294,
  pp: 8245.78,
  accuracy: 0.9883,
  playCount: 85_826,
  playTimeSeconds: 5_220_328,
  level: 101,
  badges: 0,
  badgeList: [],
  coverUrl: null,
  monthlyPlayCounts: MONTHLY_PLAYS.map((count, index) => ({ month: monthName(index), count })),
  avatarUrl: null,
  fetchedAt: 0,
};

export const API_SAMPLE: Readonly<SceneData> = Object.freeze({
  ...SAMPLE_SCENE_DATA,
  player: { ...SAMPLE_SCENE_DATA.player, name: NAME, online: USER },
});

export function sampleScoreLink(): ScoreLinkPreview {
  const { player, beatmap, play } = API_SAMPLE;
  const online = beatmap.online!;
  return {
    link: { kind: 'score', id: 0 },
    score: {
      scoreId: 0,
      legacyScoreId: null,
      user: {
        userId: 0,
        username: player.name,
        countryCode: player.online?.countryCode ?? null,
        avatarUrl: null,
      },
      beatmapId: online.beatmapId,
      mods: play.mods,
      statistics: {
        great: play.counts.count300,
        ok: play.counts.count100,
        meh: play.counts.count50,
        miss: play.counts.countMiss,
        largeTickHit: 0,
        largeTickMiss: 0,
        smallTickHit: 0,
        smallTickMiss: 0,
        sliderTailHit: 0,
      },
      maxCombo: play.maxCombo,
      accuracy: play.accuracy,
      rank: play.grade ?? 'S',
      pp: play.pp,
      totalScore: play.score,
      legacyTotalScore: play.score,
      endedAt: new Date(2026, 11, 20, 12).getTime(),
      passed: true,
      hasReplay: true,
    },
    beatmap: online,
    libraryBeatmap: null,
  };
}
