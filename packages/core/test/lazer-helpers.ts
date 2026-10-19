/** Small games under lazer's rules, for the lazer rule tests. */
import { createGame } from '../src/game/game.ts';
import type { Game } from '../src/game/game.ts';
import { playFrames } from '../src/game/playback.ts';
import type { GameEvent, GameFrame } from '../src/game/types.ts';
import { createRules } from '../src/rules/create.ts';
import type { RulesOptions } from '../src/rules/create.ts';
import type { AppliedMod } from '../src/rules/mods.ts';
import type { InputSource } from '../src/types.ts';
import { judgements, makeMap } from './game-helpers.ts';
import type { MapOptions } from './game-helpers.ts';

/** A game of `map` under lazer's rules for `mods` (and what tells the release). */
export function lazerGame(
  map: MapOptions,
  mods: readonly AppliedMod[] = [],
  options: Omit<RulesOptions, 'client' | 'mods'> = {},
): Game {
  const rules = createRules({ client: 'lazer', mods, ...options });
  return createGame(makeMap(map, rules.mods), { rules });
}

export function frame(
  time: number,
  x: number,
  y: number,
  keys: readonly InputSource[] = [],
): GameFrame {
  return { time, position: { x, y }, keys };
}

/** A tap of `key` (`left` by default) at (x, y) at `time`: down at `time`, up 10 ms later. */
export function tap(time: number, x: number, y: number, key: InputSource = 'left'): GameFrame[] {
  return [frame(time, x, y, [key]), frame(time + 10, x, y)];
}

export function play(game: Game, frames: readonly GameFrame[]): GameEvent[] {
  return playFrames(game, frames);
}

/** The object judgements of `events` as [object index, result]. */
export function results(events: readonly GameEvent[]): [number, unknown][] {
  return judgements(events).map((event) => [event.objectIndex, event.result]);
}
