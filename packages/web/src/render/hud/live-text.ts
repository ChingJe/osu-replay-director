/**
 * The values of the text tokens (`{player}`, `{acc}`, `{pp}`…, see core's `TEXT_TOKENS`) that a
 * text of a play fills in as the play goes.
 *
 * In the gameplay the tokens take what is known at the frame's instant: the beatmap's metadata,
 * the player, the mods, the date of the play and the beatmap's page are fixed, and the skin is the one the video draws the play with at that instant; the
 * accuracy, the combo (the highest so far), the misses, the status (FC or the misses), the pp,
 * the stars, the grade and the leaderboard place are those so far. In the other scenes they are
 * the play's result. A token without a value (the pp without the calculator) writes nothing.
 */

import {
  formatAccuracy,
  gradeLetter,
  countToken,
  hasFailedBy,
  placeToken,
  ppToken,
  sliderBreaksAt,
  starsToken,
  statusToken,
} from '@ord/core';
import { DEFAULT_BOARD_QUERY } from '@ord/core';
import type {
  BoardQuery,
  PlayerOverrides,
  StatusFacts,
  TextValues,
  WidgetFrame,
  WidgetSources,
} from '@ord/core';
import type { HudState } from '../types.ts';

/**
 * The facts of the status at the frame, judged as the thumbnail judges a finished play: the
 * misses and the slider breaks so far, and whether the play has failed (`FC` only while the
 * play still is one). Without the sources the slider breaks are not known, so a play with no
 * miss is not called a full combo.
 */
function liveStatusFacts(
  state: Readonly<HudState>,
  sources: Readonly<WidgetSources> | null,
  frame: Readonly<WidgetFrame> | null,
): StatusFacts {
  const misses = state.judgements.countMiss;
  if (sources === null || frame === null) {
    return { rank: null, topPlay: null, misses: misses > 0 ? misses : null, sliderBreaks: null };
  }
  return {
    rank: null,
    topPlay: null,
    misses,
    sliderBreaks: sliderBreaksAt(sources, frame.time),
    failed: hasFailedBy(sources, frame.time),
  };
}

/**
 * The values of the text tokens at the frame of `state`; `{rank}` is the place among the board
 * `board` names (the Data of the text that is filled in), and `{player}` the name `player` gives
 * (the clip's own values for the player), else the replay's.
 */
export function liveTextValues(
  state: Readonly<HudState>,
  board: Readonly<BoardQuery> = DEFAULT_BOARD_QUERY,
  player?: Readonly<PlayerOverrides>,
): TextValues {
  const sources = state.widgetSources ?? null;
  const frame = state.widgets ?? null;
  const values: Record<string, string> = { ...sources?.playText };
  if (player?.name !== undefined) values.player = player.name;
  // The skin drawn at the frame's moment; one the library does not (yet) list keeps the name of
  // the video's first skin.
  const drawn = state.skinId === undefined ? undefined : sources?.skinNames?.get(state.skinId);
  if (drawn !== undefined) values.skin = drawn;
  values.acc = formatAccuracy(state.accuracy, state.client);
  values.combo = countToken(state.maxCombo ?? state.combo);
  values.misses = countToken(state.judgements.countMiss);
  values.status = statusToken(liveStatusFacts(state, sources, frame));
  const maxCombo = sources?.difficulty?.maxCombo;
  if (maxCombo !== undefined) values.maxcombo = countToken(maxCombo);
  if (frame !== null) {
    if (frame.stars !== null) values.stars = starsToken(frame.stars);
    if (frame.pp.current !== null) values.pp = ppToken(frame.pp.current);
    values.grade = gradeLetter(frame.grade);
    // The bare number, as the token is documented and as the thumbnail writes it; nothing where
    // the place is not known (a text that wants a `#` writes it, and may wrap both in `{?`…`?}`).
    const rank = frame.board(board)?.liveRank ?? null;
    if (rank !== null) values.rank = placeToken(rank);
  }
  // A place typed for the text is its own, with or without the website's data.
  if (player !== undefined && Object.hasOwn(player, 'place')) {
    if (player.place == null) delete values.rank;
    else values.rank = placeToken(player.place);
  }
  return values;
}
