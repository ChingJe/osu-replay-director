/**
 * The recorded frames of a replay: decoding the frame text, and turning the
 * frames into the engine's input (`GameFrame`).
 *
 * Frames that come back in time. Some stable replays hold a frame earlier than
 * the one before it. The clients differ, and this file is the one place that
 * says how:
 *
 * - Stable plays every frame in file order at its own time stamp.
 *   `decodeFrames` keeps them for a stable replay; `replayFrames` plays such
 *   a frame at the latest time so far, so that time never goes back, and keeps
 *   its stamp for the timing of its clicks (`GameFrame.recordedTime`).
 * - Lazer drops them while decoding (`dropFramesBackInTime`), so a lazer
 *   replay's frames never go back.
 * - What only shows the frames (the key overlay) takes them without those
 *   frames (`dropFramesBackInTime`).
 *
 * Decoding follows osu!lazer's `LegacyScoreDecoder.readLegacyReplay` (MIT
 * licence, Copyright (c) ppy Pty Ltd <contact@ppy.sh>), whose corrections of
 * the first frames reproduce those of osu! stable.
 */

import type { GameFrame } from '../game/types.ts';
import type { InputSource } from '../types.ts';
import { ReplayParseError } from './reader.ts';
import { ReplayButton } from './types.ts';
import type { Replay, ReplayFrame } from './types.ts';

/** The time field of the frame that carries the random seed instead of input. */
const SEED_FRAME_TIME = '-12345';

/** Where stable puts the cursor in the two frames it writes at the start. */
const START_FRAME_X = 256;
const START_FRAME_Y = -500;

/**
 * The most frames a replay may hold: over four hours at 60 frames a second,
 * far beyond any real play (a replay of a long map holds tens of thousands).
 */
export const MAX_FRAMES = 1_000_000;

/** Largest coordinate lazer accepts (`Parsing.MAX_COORDINATE_VALUE`). */
const MAX_COORDINATE = 131_072;

/**
 * A plain decimal number, as .NET's invariant culture parses it. The fraction is one optional
 * group (`\d+(?:\.\d*)?`, not `\d+\.?\d*`): with two adjacent digit runs a long number followed
 * by a bad character would be retried at every split, taking quadratic time.
 */
const DECIMAL = /^\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?\s*$/;
const INTEGER = /^\s*[+-]?\d+\s*$/;

function parseDecimal(text: string, limit: number, what: string): number {
  const value = DECIMAL.test(text) ? Number(text) : Number.NaN;
  if (!Number.isFinite(value) || Math.abs(value) > limit) {
    throw new ReplayParseError('corruptFrames', `A frame has an invalid ${what}: "${text}".`);
  }
  return value;
}

/**
 * A frame's time difference: an integer, or (lazer before 2021 wrote
 * fractions) a decimal rounded to the nearest integer.
 */
function parseDelta(text: string): number {
  if (INTEGER.test(text)) {
    const value = Number(text);
    if (Number.isSafeInteger(value) && Math.abs(value) <= 2 ** 31) return value;
  }
  return Math.round(parseDecimal(text, 2 ** 31, 'time'));
}

function parseButtons(text: string): number {
  const value = INTEGER.test(text) ? Number(text) : Number.NaN;
  if (!Number.isSafeInteger(value) || value < -(2 ** 31) || value >= 2 ** 31) {
    throw new ReplayParseError('corruptFrames', `A frame has invalid buttons: "${text}".`);
  }
  return value;
}

interface MutableFrame {
  time: number;
  readonly x: number;
  readonly y: number;
  readonly buttons: number;
}

function isStartFrame(frame: MutableFrame): boolean {
  return frame.x === START_FRAME_X && frame.y === START_FRAME_Y;
}

/** The decoded frames and the random seed of a replay. */
export interface DecodedFrames {
  readonly frames: ReplayFrame[];
  readonly rngSeed: number | null;
}

/**
 * Decodes the (decompressed) frame text of a replay: comma-separated
 * `delta|x|y|buttons` entries, with times accumulated from 0.
 *
 * As lazer and stable do: entries with fewer than four fields are skipped;
 * the seed frame (`-12345|0|0|seed`) is taken out; the first frames are
 * corrected (a second frame earlier than the first moves the first to time
 * 0 and the second to the first's time; a first frame later than the third
 * moves the first two to the third's time); stable's two frames at
 * (256, -500) at the start are removed; and, with `backInTime: 'drop'`
 * (lazer's way), a frame earlier than the frame kept before it is dropped;
 * with `'keep'` (stable's) it stays. Frames at the same time are all kept.
 *
 * Throws a `ReplayParseError` (`tooLarge`) for more than `MAX_FRAMES` frames.
 */
export function decodeFrames(
  text: string,
  options: { readonly backInTime: 'drop' | 'keep' },
): DecodedFrames {
  const frames: MutableFrame[] = [];
  let rngSeed: number | null = null;
  let time = 0;
  for (let start = 0; start <= text.length;) {
    const comma = text.indexOf(',', start);
    const end = comma === -1 ? text.length : comma;
    const entry = text.slice(start, end);
    start = end + 1;
    const fields = entry.split('|');
    if (fields.length < 4) continue;
    if (fields[0] === SEED_FRAME_TIME) {
      rngSeed = parseButtons(fields[3]!);
      continue;
    }
    if (frames.length === MAX_FRAMES) {
      throw new ReplayParseError('tooLarge', `A replay holds more than ${MAX_FRAMES} frames.`);
    }
    time += parseDelta(fields[0]!);
    // Both clients record positions as single-precision floats and write the
    // shortest text that reads back as the same float.
    frames.push({
      time,
      x: Math.fround(parseDecimal(fields[1]!, MAX_COORDINATE, 'x coordinate')),
      y: Math.fround(parseDecimal(fields[2]!, MAX_COORDINATE, 'y coordinate')),
      buttons: parseButtons(fields[3]!),
    });
  }

  if (frames.length >= 2 && frames[1]!.time < frames[0]!.time) {
    frames[1]!.time = frames[0]!.time;
    frames[0]!.time = 0;
  }
  if (frames.length >= 3 && frames[0]!.time > frames[2]!.time) {
    frames[0]!.time = frames[2]!.time;
    frames[1]!.time = frames[2]!.time;
  }
  if (frames.length >= 2 && isStartFrame(frames[1]!)) frames.splice(1, 1);
  if (frames.length >= 1 && isStartFrame(frames[0]!)) frames.shift();

  return {
    frames: options.backInTime === 'drop' ? dropFramesBackInTime(frames) : frames,
    rngSeed,
  };
}

/**
 * The frames without those earlier than the frame kept before them (as
 * lazer decodes them); see the top of this file.
 */
export function dropFramesBackInTime(frames: readonly ReplayFrame[]): ReplayFrame[] {
  const kept: ReplayFrame[] = [];
  for (const frame of frames) {
    const last = kept.at(-1);
    if (last && frame.time < last.time) continue;
    kept.push(frame);
  }
  return kept;
}

/**
 * The click sources of replay frames: one per action. Stable's K1 and M1
 * (and K2 and M2) are the same action, as in the game, so a frame never
 * holds more than these two.
 */
export const REPLAY_SOURCES = {
  left: 'left',
  right: 'right',
} as const satisfies Record<string, InputSource>;

function heldSources(buttons: number): InputSource[] {
  const keys: InputSource[] = [];
  if (buttons & (ReplayButton.M1 | ReplayButton.K1)) keys.push(REPLAY_SOURCES.left);
  if (buttons & (ReplayButton.M2 | ReplayButton.K2)) keys.push(REPLAY_SOURCES.right);
  return keys;
}

/**
 * The replay's frames as the engine's input: every recorded frame becomes a
 * frame with its cursor position and the sources it holds (`REPLAY_SOURCES`;
 * smoke is left out). Sources that stay held keep their order; sources that
 * go down at the same frame go down left first.
 *
 * `timeOffset` is added to every time: a beatmap's `ProcessedBeatmap.timeOffset`
 * (24 ms for files before format 5, whose objects lazer moves by as much).
 * Lazer adds it before it corrects the first frames, and so may move a first
 * frame to time 0 rather than to `timeOffset`. Such a frame is one of the two
 * stable writes at the start, which are removed anyway, so the difference
 * only shows in a hand-made replay.
 *
 * A stable replay may hold a frame earlier than the one before it. Stable
 * plays it at its own time stamp, after the earlier ones, so a click in it is
 * timed by that stamp (`GameFrame.recordedTime`); the frame's `time` is the
 * latest time so far, so that time never goes back. A key is new in a frame
 * when it was not held in the frame before it in the file.
 *
 * Before the first frame no source is held; the cursor should start at the
 * first frame's position (`GameOptions.cursor`).
 */
export function replayFrames(replay: Pick<Replay, 'frames'>, timeOffset = 0): GameFrame[] {
  const frames: GameFrame[] = [];
  let held: InputSource[] = [];
  let latest = Number.NEGATIVE_INFINITY;
  for (const frame of replay.frames) {
    const now = heldSources(frame.buttons);
    const keys = [
      ...held.filter((key) => now.includes(key)),
      ...now.filter((key) => !held.includes(key)),
    ];
    const time = frame.time + timeOffset;
    const position = { x: frame.x, y: frame.y };
    // A frame that comes back in time (stable replays have some) is played
    // where the clock is; only its clicks keep the time stamp it recorded.
    frames.push(
      time < latest
        ? { time: latest, position, keys, recordedTime: time }
        : { time, position, keys },
    );
    latest = Math.max(latest, time);
    held = keys;
  }
  return frames;
}
