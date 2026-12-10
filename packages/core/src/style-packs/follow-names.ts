/**
 * What a leaderboard pack that declares `follow` reads besides the play's values: the window of
 * rows onto the website's scores that moves with the play's row (see `run/follow.ts`). They are
 * open to the pack of a leaderboard only, and only when its manifest declares `follow`. They
 * are part of the catalogue (`catalogue.ts`) with the values and list fields of the others.
 */

import type { NameInfo, ValueInfo } from './catalogue.ts';
import { FORMAT_VERSION_2 } from './types.ts';

/** The list value the window of a follow is cut from. */
export const FOLLOW_LIST = 'leaderboard.rows';

/** The format version that added `follow`. */
export const FOLLOW_SINCE = FORMAT_VERSION_2;

/** Where the play's row stands in the window while the list scrolls (`anchor` of `follow`). */
export const FOLLOW_ANCHORS = ['bottom', 'second', 'middle'] as const;

/** One of the anchors of {@link FOLLOW_ANCHORS}. */
export type FollowAnchor = (typeof FOLLOW_ANCHORS)[number];

function value(type: ValueInfo['type'], description: string, unit?: string): ValueInfo {
  return {
    type,
    scope: 'leaderboard',
    description,
    need: ['online', 'performance'],
    since: FOLLOW_SINCE,
    ...(unit === undefined ? {} : { unit }),
  };
}

/** The values a pack that declares `follow` reads, by name. */
export const FOLLOW_VALUES: Readonly<Record<string, ValueInfo>> = {
  'follow.rows': value(
    'list',
    'The rows in the window right now, the website’s in order and the play’s last: the fields of `leaderboard.rows` (with the place the row shows in `rank` and `rank.text`) and `slot` and `fade`. At most the window’s rows and two more.',
  ),
  'follow.height': value(
    'number',
    'How high the window is: its rows, fewer while the list is shorter; a fraction while it changes.',
    'rows',
  ),
  'follow.liveSlot': value('number', 'Where the play’s row stands in the window.', 'rows'),
  'follow.scrolled': value(
    'number',
    'How far the list is scrolled, from 0 (the first score is at the top) to 1 (a whole row or more is above the window).',
  ),
  'follow.gap.slot': value(
    'number',
    'Where the break between the last score the board lists (the first 50 or 100 the osu! API gave) and a play of unknown place goes; no value while the place is known.',
    'rows',
  ),
  'follow.gap.opacity': value(
    'number',
    'How visible the break is, from 0 to 1: it appears as the play’s place becomes unknown.',
  ),
};

/** The fields `follow.rows` has besides those of `leaderboard.rows`. */
export const FOLLOW_ROW_FIELDS: Readonly<Record<string, NameInfo>> = {
  slot: {
    type: 'number',
    description:
      'Where the row’s top is in the window, from 0 at the top of the window: a fraction while rows move, below 0 while one leaves at the top.',
    unit: 'rows',
    since: FOLLOW_SINCE,
  },
  fade: {
    type: 'number',
    description:
      'How visible the row is, from 0 to 1: rows fade out at the bottom of the window and a row passing the play’s row goes under it. It is 1 for the play’s row. A row leaving at the top is not faded here (`slot` below 0 says so).',
    since: FOLLOW_SINCE,
  },
};
