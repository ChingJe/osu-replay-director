/**
 * The input that stable leaves out of the replays of its automation mods,
 * rebuilt from the beatmap: the clicks of Relax (RX), whose replays hold no
 * keys, and the cursor of Autopilot (AP), whose recorded cursor the game
 * does not use. Lazer's replays record both (the keys its Relax pressed and
 * the cursor its Autopilot moved), so they are played as they are.
 *
 * Relax follows osu!lazer's `OsuModRelax`, which plays stable's Relax
 * replays the same way (Copyright (c) ppy Pty Ltd <contact@ppy.sh>, MIT
 * Licence). Autopilot's path in stable is not documented; Auto's cursor
 * stands in for it, so AP replays are judged only approximately.
 */

import { generateAutoInputs } from '../auto/auto.ts';
import { createGame } from '../game/game.ts';
import type { Game } from '../game/game.ts';
import type { GameFrame } from '../game/types.ts';
import { distanceSquared } from '../math.ts';
import type { ProcessedBeatmap, Slider } from '../objects/types.ts';
import { sliderBallPositionAt } from '../objects/slider.ts';
import { hasMod } from '../mods.ts';
import type { RuleSet } from '../rules/types.ts';
import { REPLAY_SOURCES } from '../replay/frames.ts';
import type { InputSource, RulesClient, Vec2 } from '../types.ts';

/** Relax clicks an object this many milliseconds before its time at the earliest. */
export const RELAX_LENIENCY = 12;

/**
 * Relax lets go of a key this long after its last change once nothing needs
 * it held (as lazer's Auto does).
 */
export const RELAX_KEY_UP_DELAY = 50;

/**
 * The frames to play for a replay recorded by `client` with `rules.mods`:
 * `frames` unchanged unless the replay is stable's and RX or AP is among
 * the mods. With AP the cursor of every frame is replaced by Auto's (see
 * `autopilotFrames`); with RX the keys are replaced by Relax's (see
 * `relaxFrames`).
 */
export function assistedFrames(
  frames: readonly GameFrame[],
  beatmap: ProcessedBeatmap,
  rules: RuleSet,
  client: RulesClient,
): GameFrame[] {
  let assisted = [...frames];
  if (client !== 'stable') return assisted;
  if (hasMod(rules.mods, 'AP')) assisted = autopilotFrames(assisted, beatmap);
  if (hasMod(rules.mods, 'RX')) assisted = relaxFrames(assisted, beatmap, rules);
  return assisted;
}

/** One Auto cursor sample. */
interface CursorSample {
  readonly time: number;
  readonly position: Vec2;
}

/** Auto's cursor samples for `beatmap`, in time order (the last of equal times wins). */
function autoCursorPath(beatmap: ProcessedBeatmap): CursorSample[] {
  const samples: CursorSample[] = [];
  for (const input of generateAutoInputs(beatmap)) {
    if (input.type !== 'move') continue;
    const sample = { time: input.time, position: { x: input.x, y: input.y } };
    if (samples.at(-1)?.time === input.time) samples[samples.length - 1] = sample;
    else samples.push(sample);
  }
  return samples;
}

/**
 * The frames with the cursor where Auto's would be at each frame's time
 * (linear between Auto's samples; before the first and after the last, at
 * those). The keys stay the replay's.
 */
export function autopilotFrames(
  frames: readonly GameFrame[],
  beatmap: ProcessedBeatmap,
): GameFrame[] {
  const path = autoCursorPath(beatmap);
  if (path.length === 0) return [...frames];
  let next = 0;
  return frames.map((frame) => {
    while (next < path.length && path[next]!.time <= frame.time) next++;
    const after = path[next];
    const before = path[next - 1];
    let position: Vec2;
    if (!before) position = { ...after!.position };
    else if (!after) position = { ...before.position };
    else {
      const t = (frame.time - before.time) / (after.time - before.time);
      position = {
        x: before.position.x + (after.position.x - before.position.x) * t,
        y: before.position.y + (after.position.y - before.position.y) * t,
      };
    }
    return { ...frame, position };
  });
}

/** What Relax needs at a frame: a new click, or a key held. */
interface RelaxNeeds {
  hit: boolean;
  hold: boolean;
}

/**
 * Relax's keys at a frame at `time` with the cursor at `cursor`, from the
 * game's state before the frame. Objects are looked at from index `from`
 * (every earlier one has its result) in order: one not yet within
 * `RELAX_LENIENCY` of its time stops the search. A circle or an unjudged
 * slider head under the cursor that can still be hit needs a click; a
 * slider whose follow area holds the cursor, or a spinner that needs
 * turning, needs a key held.
 */
function relaxNeeds(game: Game, time: number, cursor: Readonly<Vec2>, from: number): RelaxNeeds {
  const { beatmap, objects, hitWindows } = game;
  const radius = beatmap.difficulty.radius;
  const needs: RelaxNeeds = { hit: false, hold: false };
  const underCursor = (position: Readonly<Vec2>, scale = 1): boolean =>
    distanceSquared(cursor, position) <= (radius * scale) ** 2;
  const canClick = (objectTime: number, position: Readonly<Vec2>): boolean =>
    time - objectTime <= hitWindows.hit50 && underCursor(position);
  for (let i = from; i < beatmap.hitObjects.length; i++) {
    const object = beatmap.hitObjects[i]!;
    if (time < object.time - RELAX_LENIENCY) break;
    const state = objects[object.index]!;
    // Circles stay clickable until their 50 window has passed (below).
    if (state.result !== null || (object.kind !== 'circle' && time > object.endTime)) continue;
    switch (object.kind) {
      case 'circle':
        if (canClick(object.time, object.stackedPosition)) needs.hit = true;
        break;
      case 'slider': {
        const slider = state.kind === 'slider' ? state : null;
        if (slider?.headJudgedTime === null && canClick(object.time, object.stackedPosition)) {
          needs.hit = true;
        }
        const scale = slider?.tracking ? game.rules.slider.followScale : 1;
        if (underCursor(ballPosition(game.rules, object, time), scale)) needs.hold = true;
        break;
      }
      case 'spinner':
        if (state.kind === 'spinner' && state.requiredSpins > 0) needs.hold = true;
        break;
    }
  }
  return needs;
}

function ballPosition(rules: RuleSet, slider: Slider, time: number): Vec2 {
  return rules.slider.ballPosition?.(slider, time) ?? sliderBallPositionAt(slider, time);
}

/**
 * The frames with Relax's keys instead of the recorded ones (stable's Relax
 * replays hold none). At every frame, before it is played: when an object
 * needs a click (see `relaxNeeds`), the key held goes up and the other one
 * goes down, alternating right and left from the right (as lazer does);
 * when something needs a key held, a key goes down unless one is down
 * already; otherwise it goes up once `RELAX_KEY_UP_DELAY` has passed since
 * the last change. Which object needs what depends on what earlier clicks
 * hit, so the frames are played on a game of their own as they are built.
 */
export function relaxFrames(
  frames: readonly GameFrame[],
  beatmap: ProcessedBeatmap,
  rules: RuleSet,
): GameFrame[] {
  const first = frames.find((frame) => frame.position !== null)?.position;
  const game = createGame(beatmap, { rules, ...(first ? { cursor: first } : {}) });
  const keys = [REPLAY_SOURCES.right, REPLAY_SOURCES.left] as const;
  let nextKey = 0;
  let held: InputSource | null = null;
  let lastChange = Number.NEGATIVE_INFINITY;
  let from = 0;
  const output: GameFrame[] = [];
  for (const frame of frames) {
    while (from < game.objects.length && game.objects[from]!.result !== null) from++;
    const cursor = frame.position ?? game.cursor;
    const needs = relaxNeeds(game, frame.time, cursor, from);
    if (needs.hit || (needs.hold && held === null)) {
      held = keys[nextKey]!;
      nextKey = 1 - nextKey;
      lastChange = frame.time;
    } else if (!needs.hold && held !== null && frame.time - lastChange > RELAX_KEY_UP_DELAY) {
      held = null;
      lastChange = frame.time;
    }
    // Relax decides at the frame's time, so a frame's recorded time stamp (see
    // `GameFrame.recordedTime`) means nothing to it.
    const { recordedTime: _recorded, ...rest } = frame;
    const relaxed: GameFrame = { ...rest, keys: held === null ? [] : [held] };
    output.push(relaxed);
    if (!game.failed) game.applyFrame(relaxed);
  }
  return output;
}
