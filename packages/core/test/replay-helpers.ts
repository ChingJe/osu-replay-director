/**
 * Whole synthetic replays for tests: frame lists written as `.osr` files,
 * read back and played on synthetic beatmaps the way real replays are.
 */
import { osrFile } from '../../../test-support/osr.ts';
import { osuFile } from '../../../test-support/osu-file.ts';
import type { OsuFileOptions } from '../../../test-support/osu-file.ts';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { createGame } from '../src/game/game.ts';
import { playFrames } from '../src/game/playback.ts';
import type { GameEvent } from '../src/game/types.ts';
import type { Slider } from '../src/objects/types.ts';
import { processBeatmap } from '../src/objects/process.ts';
import { createRules } from '../src/rules/create.ts';
import { assistedFrames } from '../src/assist/assist.ts';
import { legacyBitsFromMods } from '../src/replay/legacy-mods.ts';
import { replayFrames } from '../src/replay/frames.ts';
import { parseOsr } from '../src/replay/osr.ts';
import { ReplayButton } from '../src/replay/types.ts';
import type { ReplayFrame } from '../src/replay/types.ts';
import type { Vec2 } from '../src/types.ts';
import { applied } from './mods.ts';

export const K1 = ReplayButton.M1 | ReplayButton.K1;
export const K2 = ReplayButton.M2 | ReplayButton.K2;
export const NONE = 0;

/** A frame list built in time order. */
export class Frames {
  readonly list: ReplayFrame[] = [];

  at(time: number, position: Readonly<Vec2>, buttons: number): this {
    this.list.push({ time, x: position.x, y: position.y, buttons });
    return this;
  }

  /** Frames every `step` ms in [from, to) at `position(time)`. */
  span(
    from: number,
    to: number,
    position: (time: number) => Readonly<Vec2>,
    buttons: number,
    step = 16,
  ): this {
    for (let time = from; time < to; time += step) this.at(time, position(time), buttons);
    return this;
  }
}

export interface Played {
  readonly events: GameEvent[];
  readonly counts: { count300: number; count100: number; count50: number; countMiss: number };
  readonly maxCombo: number;
  readonly score: number;
  readonly failed: boolean;
}

/** Writes a replay of `frames`, reads it back and plays it on the beatmap of `map`. */
export function play(
  map: OsuFileOptions,
  frames: Frames,
  options: { mods?: string[]; version?: number } = {},
): Played {
  const bytes = osrFile({
    frames: frames.list,
    modsBits: legacyBitsFromMods(applied(...(options.mods ?? []))),
    stableStartFrames: true,
    ...(options.version !== undefined ? { version: options.version } : {}),
  });
  const replay = parseOsr(bytes);
  const rules = createRules({
    client: 'stable',
    mods: replay.mods,
    replayVersion: replay.version,
  });
  const beatmap = processBeatmap(parseBeatmap(osuFile(map), rules.client), { mods: rules.mods });
  const gameFrames = assistedFrames(
    replayFrames(replay, beatmap.timeOffset),
    beatmap,
    rules,
    replay.client,
  );
  const game = createGame(beatmap, {
    rules,
    ...(gameFrames[0]?.position ? { cursor: gameFrames[0].position } : {}),
  });
  const events = playFrames(game, gameFrames);
  return {
    events,
    counts: game.counts,
    maxCombo: game.maxCombo,
    score: game.score,
    failed: game.failed,
  };
}

/** The beatmap's slider `index` for computing where its ball is. */
export function sliderOf(map: OsuFileOptions, index = 0, mods: string[] = []): Slider {
  const object = processBeatmap(parseBeatmap(osuFile(map), 'stable'), { mods: applied(...mods) })
    .hitObjects[index]!;
  if (object.kind !== 'slider') throw new Error('not a slider');
  return object;
}

export const AWAY = { x: 500, y: 380 };
