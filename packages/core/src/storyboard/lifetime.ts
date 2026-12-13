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

interface AlphaCommand {
  readonly start: number;
  readonly from: number;
  readonly to: number;
}

const visibleAtStartOrEnd = (command: AlphaCommand): boolean => command.from > 0 || command.to > 0;

/** The alpha commands of a list up to and including the first that is visible. */
function collectAlpha(list: CommandList | null, into: AlphaCommand[]): void {
  if (list === null) return;
  const stride = COMMAND_HEADER + 2;
  for (let i = 0; i < list.count; i++) {
    const at = i * stride;
    const command = { start: list.data[at]!, from: list.data[at + 3]!, to: list.data[at + 4]! };
    into.push(command);
    if (visibleAtStartOrEnd(command)) break;
  }
}

/** The first command of the list that starts earliest (the first of equals). */
function earliest(commands: readonly AlphaCommand[]): AlphaCommand | null {
  let best: AlphaCommand | null = null;
  for (const command of commands) if (best === null || command.start < best.start) best = command;
  return best;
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
  const alpha: AlphaCommand[] = [];
  collectAlpha(main.lists[ALPHA] ?? null, alpha);
  for (const loop of loops) collectAlpha(loop.lists[ALPHA] ?? null, alpha);
  let startTime = earliestTransformTime;
  if (alpha.length > 0) {
    const first = earliest(alpha);
    const firstVisible = earliest(alpha.filter(visibleAtStartOrEnd));
    if (first!.from === 0 && firstVisible !== null) startTime = firstVisible.start;
  }
  return { startTime, endTime, endTimeForDisplay, earliestTransformTime };
}
