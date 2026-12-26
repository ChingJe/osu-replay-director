/**
 * What a leaderboard that follows the play draws (`follow` in a style pack): a window of a few
 * rows onto the whole list that moves with the play's row. The list is the website's scores in
 * their fixed order with the play's row somewhere among them; only two numbers move, how many
 * scores rank above the play's row (`P`) and how far its place is from being known (`U`), so the
 * place of every row, the scroll and the fades follow from those two (see `PlaceTimeline` for how
 * they are smoothed from the times the place changed).
 *
 * All positions are in rows, 0 being the top of the window. The window is `rows` rows high: the
 * play's row stands at its anchor row while the list can scroll, and walks up from the bottom
 * when the list is shorter than the window or the play's row is near its top. A frame is a
 * function of the list, the time and the options alone.
 */

import { clamp } from '../../math.ts';
import { rankOfPlace, rankText } from '../../widgets/leaderboard-rank.ts';
import { FOLLOW_ANCHORS } from '../follow-names.ts';
import type { FollowAnchor } from '../follow-names.ts';
import { STYLE_PACK_LIMITS } from '../../styles/style-pack-limits.ts';
import type { PackPlayData } from './play-data.ts';
import type { CompiledFollow } from './program.ts';
import type { EvalScope } from './scope.ts';
import type { Item, Value } from './values.ts';

/** Marks the item of a row that is `alone`. A symbol, so that no expression of a style can read it. */
export const ALONE = Symbol('leaderboard row alone');

/** The options of a follow, as the pack's parameters give them for one element. */
export interface FollowOptions {
  /** The window's height, in rows. */
  readonly rows: number;
  readonly anchor: FollowAnchor;
  /** The length of a change of up to `places` places, real ms. */
  readonly duration: number;
  readonly places: number;
  readonly stretch: number;
}

/** What a frame of a follow gives the pack to read (`follow.*`). */
export interface FollowFrame {
  /** The rows in the window, the website's in order and the play's last. */
  readonly rows: readonly Item[];
  /** The window's height in rows: fewer than `rows` while the list is shorter. */
  readonly height: number;
  /** Where the play's row stands in the window. */
  readonly liveSlot: number;
  /** 0 to 1: how far the list is scrolled (1 once a whole row is above the window). */
  readonly scrolled: number;
  /** Where the break in the list is (before the play's row); null while there is none. */
  readonly gapSlot: number | null;
  readonly gapOpacity: number;
}

const DEFAULT_PLACES = 4;
const DEFAULT_STRETCH = 3;
const MAX_DURATION = 5000;
const MAX_STRETCH = 10;

/** 0 up to `low`, 1 from `high`, and smooth between. */
function smoothstep(low: number, high: number, value: number): number {
  const t = clamp((value - low) / (high - low), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * The options of `follow` read from the parameters in `scope` (what its expressions read), held
 * to what a window can be; null when one is not a usable value (the pack's data is missing).
 */
export function followOptions(follow: CompiledFollow, scope: EvalScope): FollowOptions | null {
  const rows = follow.rows(scope);
  const anchor = follow.anchor(scope);
  const duration = follow.duration(scope);
  const places = follow.places === null ? DEFAULT_PLACES : follow.places(scope);
  const stretch = follow.stretch === null ? DEFAULT_STRETCH : follow.stretch(scope);
  if (
    typeof rows !== 'number' ||
    typeof anchor !== 'string' ||
    typeof duration !== 'number' ||
    typeof places !== 'number' ||
    typeof stretch !== 'number' ||
    ![rows, duration, places, stretch].every(Number.isFinite)
  ) {
    return null;
  }
  return {
    rows: clamp(Math.trunc(rows), 1, STYLE_PACK_LIMITS.followRows),
    anchor: FOLLOW_ANCHORS.find((candidate) => candidate === anchor) ?? 'bottom',
    duration: clamp(duration, 0, MAX_DURATION),
    places: Math.max(1, places),
    stretch: clamp(stretch, 1, MAX_STRETCH),
  };
}

/** The window row the play's row stands at while the list scrolls. */
function anchorRow(anchor: FollowAnchor, rows: number): number {
  if (anchor === 'second') return Math.max(0, rows - 2);
  if (anchor === 'middle') return Math.floor((rows - 1) / 2);
  return rows - 1;
}

/**
 * How many scores rank above the play's row and how unknown its place is, at `time`: smoothed
 * from the play's record where there is one, else straight from the list as it is now (a still
 * picture has no play to look at; rows that were not moving anyway).
 */
function placeOf(
  items: readonly Item[],
  liveIndex: number,
  count: number,
  options: FollowOptions,
  play: PackPlayData | null,
  time: number,
): { place: number; unknown: number } {
  const timeline = play?.places() ?? null;
  const smoothed =
    play === null || timeline === null
      ? null
      : timeline.smoothed(
          time,
          {
            duration: options.duration * play.clockRate,
            places: options.places,
            stretch: options.stretch,
          },
          count,
        );
  if (smoothed !== null) return { place: smoothed.place, unknown: smoothed.unknown };
  return { place: liveIndex, unknown: items[liveIndex]!.rank === null ? 1 : 0 };
}

/**
 * The frame of a follow at `time`: the window onto `items` (the rows of `leaderboard.rows` as the
 * frame has them, the play's row among the website's). Null without a list or without the
 * play's row in it.
 */
export function followFrame(
  options: FollowOptions,
  items: readonly Item[],
  play: PackPlayData | null,
  time: number,
): FollowFrame | null {
  const liveIndex = items.findIndex((item) => item.live === true);
  if (liveIndex < 0) return null;
  const live = items[liveIndex]!;
  const count = items.length - 1;
  const { rows: n } = options;
  const alone = (live as { [ALONE]?: true })[ALONE] === true;
  const { place: P, unknown } = placeOf(items, liveIndex, count, options, play, time);
  // A row that is alone has no place, and yet nothing is above it that a break would stand for.
  const U = alone ? 0 : unknown;
  const total = count + 1 + U;
  const length = P + U;
  const scroll = clamp(length - anchorRow(options.anchor, n), 0, Math.max(0, total - n));
  const liveSlot = length - scroll;
  const rows: Item[] = [];
  let seen = 0;
  for (const item of items) {
    if (item.live === true) continue;
    const j = seen++;
    // 0 while the row is above the play's row, 1 below it, between while the play passes it.
    const below = clamp(j + 1 - P, 0, 1);
    const slot = j + below * (1 + U) - scroll;
    if (slot >= n) break;
    if (slot <= -1) continue;
    const rank = j + 1 + (below >= 0.5 && U < 0.5 ? 1 : 0);
    rows.push({
      ...item,
      rank,
      'rank.text': rankText(rank),
      slot,
      // A row passing the play's row goes under it rather than through it.
      fade: clamp(n - slot, 0, 1) * smoothstep(0.4, 1, Math.abs(slot - liveSlot)),
    });
  }
  const at = Math.round(P);
  // Below every row in the list, rows the board's size cut off can rank above the play's row too.
  const below = at >= count && typeof live.rank === 'number' ? live.rank - 1 : at;
  const rank = rankOfPlace(Math.max(at, below), unknown < 0.5);
  rows.push({
    ...live,
    rank,
    'rank.text': rankText(rank),
    slot: liveSlot,
    fade: 1,
  });
  const gapSlot = P - scroll;
  return {
    rows,
    height: Math.min(n, total),
    liveSlot,
    scrolled: clamp(scroll, 0, 1),
    gapSlot: U > 0 ? gapSlot : null,
    gapOpacity: U > 0 ? U * clamp(n - gapSlot, 0, 1) * smoothstep(0.3, 1, U) : 0,
  };
}

/** The value `follow.<name>` has in `frame` (null where there is no frame). */
export function followValue(frame: FollowFrame | null, name: string): Value {
  if (frame === null) return null;
  switch (name) {
    case 'follow.rows':
      return frame.rows;
    case 'follow.height':
      return frame.height;
    case 'follow.liveSlot':
      return frame.liveSlot;
    case 'follow.scrolled':
      return frame.scrolled;
    case 'follow.gap.slot':
      return frame.gapSlot;
    case 'follow.gap.opacity':
      return frame.gapOpacity;
    default:
      return null;
  }
}
