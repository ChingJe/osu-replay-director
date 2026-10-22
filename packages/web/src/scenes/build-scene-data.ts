/**
 * Builds a play's `SceneData` (see `@ord/core`): from the replay header (player, date, mods,
 * counts, score, combo), the beatmap (metadata, difficulty under the mods and what it means at
 * the play's rate, BPM range, length, background), the engine's run (the counts at the end or
 * the fail, the grade by the play's rules), the pp (`pp.difficulty`, `pp.play`) and, with the API,
 * the website (`osuApi.user`, `osuApi.beatmap`, `osuApi.leaderboard`, `osuApi.userBest`).
 * Online parts that cannot be fetched stay null.
 */

import type { SceneData, WidgetSources } from '@ord/core';

export interface SceneDataInput {
  /** The widgets' sources of the same play (pp, leaderboard, profile are shared). */
  widgets: WidgetSources;
  /** What the rest of the play contributes; filled in by the player or the export. */
  play: Omit<SceneData['play'], 'pp' | 'fcPp' | 'ssPp' | 'calculator'>;
  beatmap: Omit<SceneData['beatmap'], 'stars' | 'maxCombo' | 'strains' | 'online'>;
  playedAt: number | null;
}

export function buildSceneData(input: SceneDataInput): Promise<SceneData> {
  void input;
  return Promise.reject(new Error('not implemented'));
}
