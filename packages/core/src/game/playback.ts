/**
 * Playing a fixed sequence of frames (Auto's, or a replay's) through the
 * engine, and the times that takes.
 */

import type { ProcessedBeatmap, Slider } from '../objects/types.ts';
import { createRules } from '../rules/create.ts';
import type { RuleSet } from '../rules/types.ts';
import { framesFromInputs } from './frames.ts';
import type { Game } from './game.ts';
import type { GameEvent, GameFrame, GameInput } from './types.ts';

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

/** The length of a play in beatmap ms: from the first object's time to the end of the last. */
export function playableLength(firstObjectTime: number, lastEnd: number): number {
  return Math.max(0, lastEnd - firstObjectTime);
}

/** The end of the last object (a slider's or spinner's end, a circle's time); 0 without any. */
export function lastObjectEnd(objects: readonly { readonly endTime: number }[]): number {
  return objects.reduce((end, object) => Math.max(end, object.endTime), 0);
}

/**
 * Time by which every object of `beatmap` has certainly been judged under
 * `rules` (default: stable's rules without mods), once no frame follows:
 * the last end or scoring point, plus the 50 hit window.
 */
export function beatmapEndTime(
  beatmap: ProcessedBeatmap,
  rules: RuleSet = createRules({ client: 'stable' }),
): number {
  let end = 0;
  for (const object of beatmap.hitObjects) {
    end = Math.max(end, object.endTime);
    if (object.kind !== 'slider') continue;
    for (const event of object.events) {
      if (event.kind !== 'head') end = Math.max(end, rules.slider.pointTiming(object, event).time);
    }
  }
  return end + rules.hitWindows(beatmap.difficulty).missAfter;
}

/**
 * Feeds `frames` to `game` in order, says that no frame follows, then
 * advances to `endTime` (default: the time by which everything has been
 * judged). Returns all events in order. `afterStep`, when given, is called after every frame
 * has been applied and after the final steps, for a caller that samples the game as it goes.
 */
export function playFrames(
  game: Game,
  frames: Iterable<GameFrame>,
  endTime: number = beatmapEndTime(game.beatmap, game.rules),
  afterStep?: () => void,
): GameEvent[] {
  const events: GameEvent[] = [];
  for (const frame of frames) {
    for (const event of game.applyFrame(frame)) events.push(event);
    afterStep?.();
  }
  for (const event of game.endInput()) events.push(event);
  afterStep?.();
  for (const event of game.advance(endTime)) events.push(event);
  afterStep?.();
  return events;
}

/**
 * `playFrames` with the frames of `inputs` (see `framesFromInputs`).
 *
 * @internal Only tests call it so far: the application turns inputs into
 * frames once and plays those.
 */
export function playInputs(
  game: Game,
  inputs: readonly GameInput[],
  endTime: number = beatmapEndTime(game.beatmap, game.rules),
): GameEvent[] {
  return playFrames(game, framesFromInputs(inputs, game.keys), endTime);
}
