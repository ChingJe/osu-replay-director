/**
 * Builds a play's `SceneData` (see `@ord/core`): from the replay header (player, date, mods,
 * counts, score, combo), the beatmap (metadata, difficulty under the mods and what it means at
 * the play's rate, BPM range, length, background), the engine's run (the counts at the end or
 * the fail, the grade by the play's rules), the pp and, with the API, what the website gave.
 *
 * Nothing is fetched here: the widgets' sources carry the pp, the player's profile and the
 * beatmap's leaderboard, and the caller passes the website's beatmap and the player's best
 * scores. Online parts the caller does not have stay null, and what depends on them is not shown.
 */

import type { OsuBeatmap, OsuScore, SceneData, WidgetSources } from '@ord/core';
import { sceneOnline } from './scene-online.ts';

export interface SceneDataInput {
  /** The widgets' sources of the same play (pp, leaderboard, layout preset are shared). */
  widgets: WidgetSources;
  /** What the rest of the play contributes; filled in by the player or the export. */
  play: Omit<SceneData['play'], 'pp' | 'fcPp' | 'ssPp' | 'calculator' | 'failed'>;
  beatmap: Omit<SceneData['beatmap'], 'stars' | 'maxCombo' | 'strains' | 'online'>;
  playedAt: number | null;
  /**
   * The website's beatmap (`osuApi.beatmap`): its favourites, plays and ranked date, and the id
   * the player's best scores are matched by. Null without the API or when the website does not
   * know the beatmap.
   */
  onlineBeatmap: OsuBeatmap | null;
  /**
   * The player's best scores, best first (`osuApi.userBest`). Null when not known (no API, Auto,
   * or not fetched): the top plays and the change of total pp are then not shown. An empty list
   * means the player has no best scores.
   */
  topPlays: readonly OsuScore[] | null;
}

export function buildSceneData(input: SceneDataInput): Promise<SceneData> {
  const { widgets } = input;
  // Marked failed (grade F): where the play stopped, or where health ran out in a play that went on.
  const failedAt = failedPlay(widgets);
  const failed = failedAt !== null;
  const difficulty = widgets.difficulty;
  const performance = widgets.performance;
  // The website gives a failed play no pp, and no grade but F.
  const pp = failed ? null : (performance?.finalPp ?? null);
  const leaderboard = widgets.leaderboard?.scores ?? null;
  return Promise.resolve({
    player: { name: widgets.playerName, playedAt: input.playedAt, online: widgets.player },
    beatmap: {
      ...input.beatmap,
      stars: difficulty?.starRating ?? null,
      maxCombo: difficulty?.maxCombo ?? null,
      strains: difficulty?.strains ?? null,
      online: input.onlineBeatmap,
    },
    play: {
      ...input.play,
      failed: failedAt,
      grade: failed ? 'F' : input.play.grade,
      pp,
      fcPp: failed ? null : (performance?.fcPp ?? null),
      ssPp: performance?.ssPp ?? difficulty?.ssPp ?? null,
      calculator: performance?.calculatorVersion ?? difficulty?.calculatorVersion ?? null,
    },
    online: sceneOnline({
      player: widgets.player,
      leaderboard,
      topPlays: input.topPlays,
      beatmap: input.onlineBeatmap,
      pp,
      failed,
    }),
  });
}

/**
 * When a play marked failed failed (real ms into the play) and how much of it was played
 * (0–1), by the widgets' sources; null for a play that is not marked failed.
 */
function failedPlay(widgets: WidgetSources): SceneData['play']['failed'] {
  const at = widgets.markedFailTime;
  if (at === null) return null;
  const { firstObjectTime: first, lastObjectEnd: last, clockRate } = widgets;
  const rate = clockRate > 0 ? clockRate : 1;
  return {
    atMs: Math.max(0, at - first) / rate,
    fraction: last > first ? Math.min(1, Math.max(0, (at - first) / (last - first))) : 0,
  };
}
