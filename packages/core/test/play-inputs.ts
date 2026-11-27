import { framesFromInputs } from '../src/game/frames.ts';
import type { Game } from '../src/game/game.ts';
import { beatmapEndTime, playFrames } from '../src/game/playback.ts';
import type { GameEvent, GameInput } from '../src/game/types.ts';

/** `playFrames` with the frames of `inputs` (see `framesFromInputs`). */
export function playInputs(
  game: Game,
  inputs: readonly GameInput[],
  endTime: number = beatmapEndTime(game.beatmap, game.rules),
): GameEvent[] {
  return playFrames(game, framesFromInputs(inputs, game.keys), endTime);
}
