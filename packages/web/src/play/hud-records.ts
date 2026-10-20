/**
 * The values of the HUD widgets at a time, from the records of the whole
 * play worked out in advance (`recordPlay`, `recordKeys`): the same at a
 * time however the playback got there.
 */

import { countsAt, keyStateAt, recentHits, unstableRate } from '@ord/core';
import type { KeyRecord, PlayRecord } from '@ord/core';
import { MAX_HIT_ERROR_MARKS } from '../render/hud/widget-hit-error.ts';
import type { HitErrorMark, HudState } from '../render/types.ts';

/** How long a mark of the hit error bar takes to fade out, in real ms. */
export const HIT_ERROR_FADE_MS = 8000;

export interface HudRecords {
  readonly play: PlayRecord;
  readonly keys: KeyRecord;
}

/** Sets the widgets' part of `hud` to the values at beatmap time `time`. */
export function applyHudRecords(
  records: HudRecords,
  time: number,
  hud: Pick<HudState, 'keys' | 'hitError' | 'judgements'>,
): void {
  const { play } = records;
  // The marks fade in real time, whatever the speed of the mods.
  const fadeMs = HIT_ERROR_FADE_MS * (play.clockRate > 0 ? play.clockRate : 1);
  const marks: HitErrorMark[] = recentHits(play, time, fadeMs, MAX_HIT_ERROR_MARKS).map((hit) => ({
    offset: hit.offset,
    result: hit.result,
    fade: (time - hit.time) / fadeMs,
  }));
  hud.hitError = { unstableRate: unstableRate(play, time), marks };
  hud.judgements = countsAt(play, time);
  const keys = keyStateAt(records.keys, time);
  hud.keys = { labels: records.keys.labels, down: keys.down, counts: keys.counts };
}
