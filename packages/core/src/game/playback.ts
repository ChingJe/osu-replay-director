/**
 * Playing a fixed input sequence (Auto's, or later a replay's) through the
 * engine, and the times that takes.
 */

import type { ProcessedBeatmap, Slider } from '../objects/types.ts';
import type { AppliedMod } from '../rules/mods.ts';
import { stableRules } from '../rules/stable/rules.ts';
import type { RuleSet } from '../rules/types.ts';
import type { Game } from './game.ts';
import type { GameEvent, GameInput } from './types.ts';

/**
 * The last scoring point of `slider`: the later of its tail judgement and
 * every tick and repeat. A tick of the last span (at least 10 ms before the
 * end) and the repeat of a span shorter than 36 ms come after the tail
 * judgement.
 */
export function sliderLastPoint(slider: Slider): number {
  let last = slider.tailJudgeTime;
  for (const event of slider.events) last = Math.max(last, event.time);
  return last;
}

/**
 * Time by which every object of `beatmap` has certainly been judged under
 * `rules` with `mods` (default: stable's rules without mods).
 */
export function beatmapEndTime(
  beatmap: ProcessedBeatmap,
  rules: RuleSet = stableRules,
  mods: readonly AppliedMod[] = [],
): number {
  let end = 0;
  for (const object of beatmap.hitObjects) end = Math.max(end, object.endTime);
  return end + rules.hitWindows(beatmap.difficulty, mods).hit50;
}

/**
 * Feeds `inputs` to `game` in order, then advances to `endTime` (default: the
 * time by which everything has been judged). Returns all events in order.
 */
export function playInputs(
  game: Game,
  inputs: readonly GameInput[],
  endTime: number = beatmapEndTime(game.beatmap, game.rules, game.mods),
): GameEvent[] {
  const events: GameEvent[] = [];
  for (const input of inputs) {
    for (const event of game.applyInput(input)) events.push(event);
  }
  for (const event of game.advance(endTime)) events.push(event);
  return events;
}
