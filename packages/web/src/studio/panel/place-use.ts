/**
 * Whether a clip draws the play's place on the map, for the inspector: the Data section (which
 * board the place is among) and the Place row of the Player section change nothing for a card
 * whose look draws no place, so they are greyed out with a tip that says why. What the settings
 * hold stays on the clip: nothing here edits a clip, and the place comes back with its values
 * when it is drawn again.
 *
 * The card's look draws a place when two drawings of it at the moment its entrance is done, one
 * with the place worked out as 1 and one as 2, differ (`PlaceCheck`): a test every card style
 * passes alike, built in or installed. A play that failed has no place on the map whatever the
 * look draws, so its Data section is off too; the Place row is not (a place typed in is drawn).
 * A clip that is not a card (a leaderboard, a text with `{rank}`) always draws its place, and
 * what cannot be known (the play's data is not there yet, a style that is not installed) does
 * not grey anything out.
 */

import { PLAYER_FIELDS } from '@ord/core';
import type { FrameShape, PlayerField, SceneData } from '@ord/core';
import type { ElementClip, SceneClip } from '@ord/core/edit';
import { drawsPlace } from '../../scenes/card-places.ts';

/** What the tip of the Data section and of the Place row says when the card's look draws no place. */
const NO_PLACE_TIP =
  'This clip’s look draws no place on the map, so these settings change nothing. They stay with the clip for when it does.';

/** What the tip of the Data section says when the play failed. */
const FAILED_TIP = 'A failed play has no place on the map.';

/**
 * The tip that says why the Data section of `clips` (the ones it is shown for) cannot be used, or
 * null when it can: when at least one of them draws a place (an edit is written to every one of
 * them, those that draw none included, so that their values are there when they draw it).
 */
export function dataOffTip(
  clips: readonly (ElementClip | SceneClip)[],
  data: SceneData | null,
  shape: FrameShape,
): string | null {
  if (clips.length === 0) return null;
  const failed = data?.play.failed != null;
  let onlyFailed = true;
  for (const clip of clips) {
    if (clip.kind !== 'scene') return null;
    if (!drawsPlace(clip, data, shape)) onlyFailed = false;
    else if (!failed) return null;
  }
  return onlyFailed ? FAILED_TIP : NO_PLACE_TIP;
}

/**
 * The tip that says why the Place row of `clips` (the ones that show it) cannot be used, or null
 * when it can: when at least one of them draws a place. A failed play does not matter here.
 */
export function placeOffTip(
  clips: readonly (ElementClip | SceneClip)[],
  data: SceneData | null,
  shape: FrameShape,
): string | null {
  return clips.some((clip) => drawsPlace(clip, data, shape)) ? null : NO_PLACE_TIP;
}

/**
 * The fields the Player section's reset puts back on its clips: all of them, but the place while
 * its row is greyed (`withPlace`: the clips that show it). A greyed row cannot be changed, so the
 * place typed in stays for when it is drawn again.
 */
export function fieldsToReset(
  withPlace: readonly (ElementClip | SceneClip)[],
  data: SceneData | null,
  shape: FrameShape,
): PlayerField[] {
  return withPlace.length > 0 && placeOffTip(withPlace, data, shape) !== null
    ? PLAYER_FIELDS.filter((field) => field !== 'place')
    : [...PLAYER_FIELDS];
}
