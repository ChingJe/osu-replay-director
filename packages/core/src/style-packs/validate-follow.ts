/**
 * Checks `follow` of a leaderboard pack (the window that follows the play's row; see
 * `run/follow.ts`): which pack may declare it, from which format version, and its options. It
 * also opens what a pack that declares it may read (`follow.…`) and what it needs.
 */

import { isPlainObject } from '../field-checks.ts';
import { FOLLOW_LIST, FOLLOW_SINCE } from './follow-names.ts';
import type { PackContext } from './pack-context.ts';
import { STYLE_PACK_LIMITS } from './limits.ts';
import { checkKeyword, checkValue } from './properties.ts';

const FOLLOW_KEYS = ['rows', 'anchor', 'duration', 'places', 'stretch'];
const REQUIRED = ['rows', 'anchor', 'duration'];

/**
 * The numeric options and what a number written out may be (an expression is held to it when
 * the frame is drawn): `whole` for a whole number, `max` for the largest one allowed.
 */
const NUMBER_OPTIONS: Readonly<
  Record<string, { min: number; max: number; whole?: true; note: string }>
> = {
  rows: {
    min: 1,
    max: STYLE_PACK_LIMITS.followRows,
    whole: true,
    note: `a whole number from 1 to ${STYLE_PACK_LIMITS.followRows}`,
  },
  duration: { min: 0, max: 5000, note: 'from 0 to 5000 ms' },
  places: { min: 1, max: Number.POSITIVE_INFINITY, note: 'from 1' },
  stretch: { min: 1, max: 10, note: 'from 1 to 10' },
};

/**
 * Checks `json.follow` (the parsed `style.json`; nothing when there is none). It runs after the
 * parameters are registered, since the options read them, and before anything else reads the
 * values it opens.
 */
export function checkFollow(context: PackContext, json: Record<string, unknown>): void {
  if (!Object.hasOwn(json, 'follow')) return;
  const { follow, formatVersion } = json;
  if (json.type !== 'leaderboard') {
    context.report('follow', 'is only for the pack of a leaderboard');
    return;
  }
  if (typeof formatVersion === 'number' && formatVersion < FOLLOW_SINCE) {
    context.report(
      'follow',
      `needs formatVersion ${FOLLOW_SINCE} or later (this pack says ${formatVersion})`,
    );
  }
  if (!isPlainObject(follow)) {
    context.report('follow', 'must be { rows, anchor, duration }');
    return;
  }
  // What the window is made from: the rows of the leaderboard, with the website's answers and the
  // pp that place the play's row among them.
  context.follow = true;
  context.usage.values.add(FOLLOW_LIST);
  context.usage.needs.add('online');
  context.usage.needs.add('performance');
  for (const key of Object.keys(follow)) {
    if (!FOLLOW_KEYS.includes(key)) context.report(`follow.${key}`, 'is not a property of follow');
  }
  for (const key of REQUIRED) {
    if (!Object.hasOwn(follow, key)) context.report(`follow.${key}`, 'is required');
  }
  const scope = context.scope({ paramsOnly: true });
  for (const [key, range] of Object.entries(NUMBER_OPTIONS)) {
    if (!Object.hasOwn(follow, key)) continue;
    const written = follow[key];
    checkValue(context, `follow.${key}`, written, 'number', scope);
    if (
      typeof written === 'number' &&
      (written < range.min ||
        written > range.max ||
        (range.whole === true && !Number.isInteger(written)))
    ) {
      context.report(`follow.${key}`, `must be ${range.note}`);
    }
  }
  if (Object.hasOwn(follow, 'anchor')) {
    checkKeyword(context, 'follow.anchor', 'anchor', follow.anchor);
  }
}
