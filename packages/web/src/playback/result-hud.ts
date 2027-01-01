/**
 * The HUD's state at the result of a play: what the layout's elements show in the scenes (the pp
 * and the leaderboard of the results, the tokens of the text the user adds), as the scenes' own
 * fields show the play's result. It is the run of the whole play at its end, or at the fail,
 * so it is the same in the preview and in every export of the play.
 */

import { NO_KEYS, widgetFrameAt } from '@ord/core';
import type { Game, ValueEntry, WidgetSources } from '@ord/core';
import type { HudState } from '../render/types.ts';

/**
 * The HUD at `result` (the engine of the whole play), whose widgets show beatmap time `time`
 * (the play's end, or its fail) from `sources` (null: they show nothing). The parts that only
 * the gameplay draws (the keys, the hit error, the skip button…) are at rest.
 */
export function resultHud(
  result: Readonly<Game>,
  sources: Readonly<WidgetSources> | null,
  time: number,
  standardisedScores: () => readonly ValueEntry[],
): HudState {
  const live = {
    score: result.score,
    accuracy: result.accuracy,
    combo: result.combo,
    maxCombo: result.maxCombo,
    misses: result.counts.countMiss,
    health: result.health,
    grade: result.grade,
  };
  return {
    score: live.score,
    combo: live.combo,
    maxCombo: live.maxCombo,
    accuracy: live.accuracy,
    client: result.rules.client,
    health: live.health,
    showSkip: false,
    countdown: null,
    songProgress: null,
    keys: { labels: ['K1', 'K2'], ...NO_KEYS },
    hitError: { unstableRate: null, marks: [], average: 0 },
    judgements: { ...result.counts },
    widgets: sources === null ? null : widgetFrameAt(sources, live, time),
    widgetSources: sources,
    standardisedScores,
  };
}
