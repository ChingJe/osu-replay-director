/** The made-up play of the pictures that show what the osu! API adds. */

import { SAMPLE_SCENE_DATA } from '@ord/core';
import type { SceneData, ScoreLinkPreview } from '@ord/core';

export const API_SAMPLE: Readonly<SceneData> = SAMPLE_SCENE_DATA;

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
