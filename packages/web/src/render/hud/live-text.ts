/**
 * The values of the text tokens (`{player}`, `{acc}`, `{pp}`…, see core's `TEXT_TOKENS`) that a
 * text of a play fills in as the play goes.
 *
 * In the gameplay the tokens take what is known at the frame's instant: the beatmap's metadata,
 * the player, the mods, the date of the play, the skin and the beatmap's page are fixed; the
 * accuracy, the combo (the highest so far), the misses, the status (FC or the misses), the pp,
 * the stars, the grade and the leaderboard place are those so far. In the other scenes they are
 * the play's result. A token without a value (the pp without the calculator) writes nothing.
 */

import { formatAccuracy, formatStars, gradeLetter, statusToken } from '@ord/core';
import type { TextValues } from '@ord/core';
import type { HudState } from '../types.ts';

/** The values of the text tokens at the frame of `state`. */
export function liveTextValues(state: Readonly<HudState>): TextValues {
  const sources = state.widgetSources ?? null;
  const frame = state.widgets ?? null;
  const values: Record<string, string> = { ...sources?.playText };
  values.acc = formatAccuracy(state.accuracy, state.client);
  values.combo = String(state.maxCombo ?? state.combo);
  values.misses = String(state.judgements.countMiss);
  // As the thumbnail's: FC, or the misses so far.
  values.status = statusToken({
    rank: null,
    topPlay: null,
    misses: state.judgements.countMiss,
    sliderBreaks: null,
  });
  const maxCombo = sources?.difficulty?.maxCombo;
  if (maxCombo !== undefined) values.maxcombo = String(maxCombo);
  if (frame !== null) {
    if (frame.stars !== null) values.stars = formatStars(frame.stars);
    if (frame.pp.current !== null) values.pp = String(Math.round(frame.pp.current));
    values.grade = gradeLetter(frame.grade);
    if (frame.leaderboard !== null) {
      // The bare number, as the token is documented and as the thumbnail writes it; nothing where
      // the place is not known (a text that wants a `#` writes it, and may wrap both in `{?`…`?}`).
      const rank = frame.leaderboard.liveRank;
      if (rank !== null) values.rank = String(rank);
    }
  }
  return values;
}
