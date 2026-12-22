/**
 * The values of the HUD widgets at a time, from the records of the whole
 * play worked out in advance (`recordPlay`, `recordKeys`): the same at a
 * time however the playback got there.
 */

import {
  countsAt,
  hitBinsAt,
  hitErrorAverageAt,
  keyStateAt,
  recentHits,
  unstableRate,
} from '@ord/core';
import type { KeyRecord, PlayRecord } from '@ord/core';
import {
  HIT_ERROR_ARROW_MS,
  HIT_ERROR_FADE_MS,
  MAX_HIT_ERROR_MARKS,
} from '../render/hud/hit-error-timing.ts';
import { buildComboTrack, comboViewAt, createComboView } from '../render/anim/combo-view.ts';
import type { ComboTrack } from '../render/anim/combo-view.ts';
import { buildScoreRoll, scoreRollAt } from '../render/anim/rolling-counter.ts';
import type { ScoreRoll } from '../render/anim/rolling-counter.ts';
import type { HitErrorMark, HudState } from '../render/types.ts';

export interface HudRecords {
  readonly play: PlayRecord;
  readonly keys: KeyRecord;
  /** How the skin's score counter rolls over the play. */
  readonly scoreRoll: ScoreRoll;
  /** What the skin's combo counter shows over the play. */
  readonly comboTrack: ComboTrack;
}

/** The records of a play and the keys' record. */
export function createHudRecords(play: PlayRecord, keys: KeyRecord): HudRecords {
  const rate = play.clockRate > 0 ? play.clockRate : 1;
  return {
    play,
    keys,
    scoreRoll: buildScoreRoll(play.scores, play.client, rate),
    comboTrack: buildComboTrack(play.combos, play.client, rate),
  };
}

/** Sets the widgets' part of `hud` to the values at beatmap time `time`. */
export function applyHudRecords(
  records: HudRecords,
  time: number,
  hud: Pick<HudState, 'keys' | 'hitError' | 'judgements' | 'counters'>,
): void {
  const { play } = records;
  // The marks fade and the arrow moves in real time, whatever the speed of the mods.
  const rate = play.clockRate > 0 ? play.clockRate : 1;
  const fadeMs = HIT_ERROR_FADE_MS * rate;
  const marks: HitErrorMark[] = recentHits(play, time, fadeMs, MAX_HIT_ERROR_MARKS).map((hit) => ({
    offset: hit.offset,
    result: hit.result,
    fade: (time - hit.time) / fadeMs,
  }));
  hud.hitError = {
    unstableRate: unstableRate(play, time),
    marks,
    bins: hitBinsAt(play, time),
    average: hitErrorAverageAt(play, time, HIT_ERROR_ARROW_MS * rate),
  };
  hud.judgements = countsAt(play, time);
  const keys = keyStateAt(records.keys, time);
  hud.keys = { labels: records.keys.labels, ...keys };
  hud.counters ??= { score: 0, combo: createComboView() };
  const counters = hud.counters;
  counters.score = scoreRollAt(records.scoreRoll, time);
  comboViewAt(records.comboTrack, time, counters.combo);
}
