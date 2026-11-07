/**
 * How the HUD shows on a track across its transitions (`HudBlend`): its opacity and the carry of
 * its numbers from the clip before. The frame plan's element layers and `hudBlendAt` share it.
 */

import type { GameplayClip } from '../edit-timeline.ts';
import type { HudContinuity, PlayExtent } from '../play-facts.ts';
import { playEnd } from '../play-facts.ts';
import type { HudBlend } from '../play-facts.ts';
import { cardMix } from './card-mix.ts';
import type { Incoming, Presence } from './presence.ts';
import {
  clamp,
  ease,
  fadeBlack,
  fraction,
  HUD_CARRY_AFTER_CUT_MS,
  HUD_FADE_MS,
  timeJumpDim,
} from './window-math.ts';

/** The HUD with no play on the track: it is not shown. */
const NO_HUD: Readonly<HudBlend> = Object.freeze({ opacity: 0, carry: null });

/** The beatmap time the numbers run from after a cut: where the clip before it ended, within the play. */
function carryFrom(leftOutPoint: number, play: Readonly<PlayExtent>): number {
  return clamp(leftOutPoint, play.start, playEnd(play));
}

/** The HUD after the join `incoming` into a gameplay clip has ended (and while it is still settling). */
function afterJoin(
  incoming: Incoming,
  continuity: HudContinuity,
  t: number,
  play: Readonly<PlayExtent>,
): HudBlend {
  const { join, left } = incoming;
  // A join with a card hides and carries nothing: the HUD of the play it leads into already
  // faded in with the window itself (`cardMix`).
  if (join.join.kind === 'card' || left.kind !== 'gameplay') return { opacity: 1, carry: null };
  const x = Math.max(0, t - join.end);
  if (continuity === 'hide') {
    // A time skip's dimming already fades the HUD back in.
    if (join.kind === 'timeJump') return { opacity: 1, carry: null };
    return { opacity: fraction(x, HUD_FADE_MS), carry: null };
  }
  // After a transition with a length the numbers have already run to their new values.
  if (join.duration > 0 || x >= HUD_CARRY_AFTER_CUT_MS) return { opacity: 1, carry: null };
  return {
    opacity: 1,
    carry: {
      from: carryFrom(left.outPoint, play),
      amount: ease(fraction(x, HUD_CARRY_AFTER_CUT_MS)),
    },
  };
}

/**
 * The HUD of a track showing `presence` at video time `t`. Only a play has a HUD: any other
 * presence (a card, a failure effect, empty time) gives opacity 0.
 *
 * - Outside windows: a clip after a join settles after it. `continue`: after a cut the numbers
 *   run from the clip before's last values over `HUD_CARRY_AFTER_CUT_MS`; after a transition with a
 *   length they already have. `hide`: the HUD fades back in over `HUD_FADE_MS` after the cut or
 *   the window (a time skip's dimming does that itself).
 * - A fade multiplies the HUD by one minus its black (and `hide` fades it out over the first
 *   `HUD_FADE_MS` of the window, so that it is gone until the window ends); a crossfade and a
 *   fast-forward keep it (`hide`: faded out for the window); a time skip multiplies it by one minus
 *   its dimming. `continue` has the numbers of a fade or crossfade run from the left clip's last
 *   values to the right clip's over the second half of the window.
 */
export function hudBlendOf(
  presence: Readonly<Presence> | null,
  continuity: HudContinuity,
  t: number,
  play: Readonly<PlayExtent>,
): HudBlend {
  if (presence === null || (presence.kind === 'clip' && presence.clip.kind !== 'gameplay')) {
    return { ...NO_HUD };
  }
  if (presence.kind === 'clip') {
    return presence.incoming === null
      ? { opacity: 1, carry: null }
      : afterJoin(presence.incoming, continuity, t, play);
  }
  const { join, left, leftIncoming } = presence;
  const length = join.duration;
  const half = length / 2;
  // The left clip may still be settling from the join before it.
  const settling = leftIncoming === null ? 1 : afterJoin(leftIncoming, continuity, t, play).opacity;
  if (join.join.kind === 'card') {
    // Only the play of the join has a HUD; it takes the play side's share of the window.
    const side = join.join.card;
    const shown = side === 'left' ? presence.right : side === 'right' ? presence.left : null;
    if (shown?.kind !== 'gameplay') return { ...NO_HUD };
    const mix = cardMix(join, t);
    return { opacity: (side === 'left' ? mix.right : mix.left) * settling, carry: null };
  }
  const u = fraction(t - join.start, length);
  const hidden = continuity === 'hide';
  const fadedOut = 1 - fraction(t - join.start, Math.min(HUD_FADE_MS, half));
  let opacity = 1;
  let carry: HudBlend['carry'] = null;
  switch (join.kind) {
    case 'fade':
    case 'crossfade':
      if (join.kind === 'fade') opacity = 1 - fadeBlack(u);
      if (hidden) {
        opacity = join.kind === 'fade' ? opacity * fadedOut : fadedOut;
      } else if (t >= join.cut) {
        carry = {
          from: carryFrom((left as GameplayClip).outPoint, play),
          amount: ease(fraction(t - join.cut, half)),
        };
      }
      break;
    case 'fastForward':
      if (hidden) opacity = fadedOut;
      break;
    case 'timeJump':
      opacity = 1 - timeJumpDim(u);
      break;
    case 'cut':
      break;
  }
  return { opacity: opacity * settling, carry };
}
