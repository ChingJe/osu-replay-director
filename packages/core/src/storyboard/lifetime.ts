/**
 * When a storyboard object is alive, by the rules of osu!lazer's `StoryboardSprite` (MIT license;
 * see THIRD_PARTY_NOTICES.md): it appears when it first becomes visible, and it goes when its
 * last command, counting every pass of a loop, has ended. Commands that only run when a trigger
 * fires do not count.
 */

import { COMMAND_HEADER, PROPERTY_INDEX } from './types.ts';
import type { CommandGroup, CommandList, LoopGroup } from './types.ts';

export interface Lifetime {
  readonly startTime: number;
  readonly endTime: number;
  readonly endTimeForDisplay: number;
  readonly earliestTransformTime: number;
}

const ALPHA = PROPERTY_INDEX.alpha;
const ALPHA_STRIDE = COMMAND_HEADER + 2;

/**
 * The first alpha command that starts earliest (the first of equals), of all and of the visible
 * ones, among the alpha commands of each list up to and including its first visible one.
 */
interface AlphaSearch {
  found: boolean;
  start: number;
  from: number;
  visibleFound: boolean;
  visibleStart: number;
}

/** Adds the alpha commands of `list` to `search`, without making an object per command. */
function visitAlpha(list: CommandList | null, search: AlphaSearch): void {
  if (list === null) return;
  const data = list.data;
  for (let i = 0; i < list.count; i++) {
    const at = i * ALPHA_STRIDE;
    const start = data[at]!;
    const from = data[at + 3]!;
    const visible = from > 0 || data[at + 4]! > 0;
    if (!search.found || start < search.start) {
      search.found = true;
      search.start = start;
      search.from = from;
    }
    if (visible) {
      if (!search.visibleFound || start < search.visibleStart) {
        search.visibleFound = true;
        search.visibleStart = start;
      }
      break;
    }
  }
}

export function objectLifetime(main: CommandGroup, loops: readonly LoopGroup[]): Lifetime {
  let earliestTransformTime = main.startTime;
  let endTime = main.endTime;
  let endTimeForDisplay = main.endTime;
  for (const loop of loops) {
    earliestTransformTime = Math.min(earliestTransformTime, loop.startTime);
    endTime = Math.max(endTime, loop.endTime);
    endTimeForDisplay = Math.max(
      endTimeForDisplay,
      loop.startTime + loop.duration * loop.totalIterations,
    );
  }

  // Alpha commands written long before a sprite is meant to show must not start its life, so the
  // first one that is visible counts; a fade from 0 to 0 only says it starts invisible.
  const search: AlphaSearch = {
    found: false,
    start: 0,
    from: 0,
    visibleFound: false,
    visibleStart: 0,
  };
  visitAlpha(main.lists[ALPHA] ?? null, search);
  for (const loop of loops) visitAlpha(loop.lists[ALPHA] ?? null, search);
  let startTime = earliestTransformTime;
  if (search.found && search.from === 0 && search.visibleFound) startTime = search.visibleStart;
  return { startTime, endTime, endTimeForDisplay, earliestTransformTime };
}
