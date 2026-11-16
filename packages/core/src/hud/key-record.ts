/**
 * The key overlay's record of a play: every press of the two keys, how
 * many of them are counted, and the keys' labels.
 *
 * Which presses are counted follows osu!lazer, for both clients (stable's
 * rule is not documented): a key counter counts only while it is not "break
 * time" (`Player.onBreakTimeChanged` setting `IsCounting`), and
 * `BreakTracker` makes it break time before the gameplay starts, in the
 * breaks that have an effect (`BreakPeriod.HasEffect`, at least 650 ms long)
 * up to their fade-out (`BreakOverlay.BREAK_FADE_DURATION`, half of that
 * before their end), and once the score has completed. Copyright (c) ppy Pty
 * Ltd <contact@ppy.sh>, MIT Licence; see THIRD_PARTY_NOTICES.md. A key
 * lights up whenever it is held, counted or not.
 */

import { AUTO_SOURCES } from '../game/types.ts';
import type { GameFrame } from '../game/types.ts';
import type { ProcessedBeatmap } from '../objects/types.ts';
import { REPLAY_SOURCES, dropFramesBackInTime } from '../replay/frames.ts';
import { hasMod } from '../mods.ts';
import { ReplayButton } from '../replay/types.ts';
import type { Replay } from '../replay/types.ts';
import type { InputSource } from '../types.ts';
import type { PlayRecord } from './play-record.ts';

/** The keys held at one moment. */
export interface KeyFrame {
  readonly time: number;
  /** The left key (K1 or M1) is held. */
  readonly left: boolean;
  /** The right key (K2 or M2) is held. */
  readonly right: boolean;
  /** The player uses the keyboard: the frame has stable's K1 or K2 bit. */
  readonly keyboard: boolean;
}

/** One press of a key. */
export interface KeyPress {
  /** When the key went down and up (beatmap ms); `up` is Infinity when it never does. */
  readonly down: number;
  readonly up: number;
  /**
   * The counted presses of this key up to and with this one: one more than
   * the press before when the key counter counts this press.
   */
  readonly count: number;
}

export interface KeyRecord {
  /** The presses of the left key and of the right key, each in order. */
  readonly presses: readonly [readonly KeyPress[], readonly KeyPress[]];
  /** `K1`, `K2` or `M1`, `M2`. */
  readonly labels: readonly [string, string];
}

type MutablePress = { -readonly [K in keyof KeyPress]: KeyPress[K] };

/** Gameplay starts this long before the first object, or its preempt when longer. */
const GAMEPLAY_LEAD = 2000;
/** Shorter breaks do not stop the counting (lazer's `BreakPeriod.MIN_BREAK_DURATION`). */
const MIN_BREAK_DURATION = 650;
/** A break stops counting until this long before its end (lazer's `BREAK_FADE_DURATION`). */
const BREAK_FADE_DURATION = MIN_BREAK_DURATION / 2;

/**
 * The presses in `frames` (in time order), counted by lazer's rule (see the
 * file header) for the play `play`.
 *
 * Labels are this application's: `M1` and `M2` for a stable play whose
 * frames never use the keyboard, otherwise `K1` and `K2`, as stable names
 * its keys (lazer records only the mouse bits, so its replays cannot tell;
 * lazer's own key overlay labels the two B1 and B2).
 */
export function recordKeys(
  frames: readonly KeyFrame[],
  beatmap: ProcessedBeatmap,
  play: Pick<PlayRecord, 'client' | 'endTime'>,
): KeyRecord {
  const counting = countingRule(beatmap, play.endTime);
  const presses: [KeyPress[], KeyPress[]] = [[], []];
  // The press of each key that is still down.
  const open: [MutablePress | null, MutablePress | null] = [null, null];
  const counts = [0, 0];
  let keyboard = false;

  const press = (key: 0 | 1, time: number): void => {
    if (counting(time)) counts[key]!++;
    const entry = { down: time, up: Infinity, count: counts[key]! };
    open[key] = entry;
    presses[key].push(entry);
  };

  for (const frame of frames) {
    keyboard ||= frame.keyboard;
    const held = [frame.left, frame.right] as const;
    for (const key of [0, 1] as const) {
      const down = open[key];
      if (down !== null && !held[key]) {
        down.up = frame.time;
        open[key] = null;
      }
    }
    for (const key of [0, 1] as const) {
      if (open[key] === null && held[key]) press(key, frame.time);
    }
  }

  const labels: [string, string] =
    play.client === 'stable' && !keyboard ? ['M1', 'M2'] : ['K1', 'K2'];
  return { presses, labels };
}

/** Whether a press at a time is counted. */
function countingRule(
  beatmap: ProcessedBeatmap,
  endTime: number | null,
): (time: number) => boolean {
  const first = beatmap.hitObjects[0];
  const start =
    first === undefined ? 0 : first.time - Math.max(GAMEPLAY_LEAD, beatmap.difficulty.preempt);
  const breaks = beatmap.breaks
    .filter((period) => period.endTime - period.startTime >= MIN_BREAK_DURATION)
    .map((period) => ({ start: period.startTime, end: period.endTime - BREAK_FADE_DURATION }));
  return (time) =>
    time >= start &&
    (endTime === null || time <= endTime) &&
    !breaks.some((period) => time >= period.start && time <= period.end);
}

/** The keys of a replay's recorded frames (`timeOffset` as for `replayFrames`). */
function replayKeyFrames(replay: Pick<Replay, 'frames'>, timeOffset = 0): KeyFrame[] {
  // A frame that comes back in time (stable replays have some) shows no keys of its own.
  return dropFramesBackInTime(replay.frames).map((frame) => ({
    time: frame.time + timeOffset,
    left: (frame.buttons & (ReplayButton.M1 | ReplayButton.K1)) !== 0,
    right: (frame.buttons & (ReplayButton.M2 | ReplayButton.K2)) !== 0,
    keyboard: (frame.buttons & (ReplayButton.K1 | ReplayButton.K2)) !== 0,
  }));
}

/**
 * The keys the key overlay shows for a replay: those it records
 * (`replayKeyFrames`), or, when `showAssistClicks` is on and the replay is a
 * stable Relax one, those of the frames it is played with (`frames`, from
 * `assistedFrames`), which add the clicks stable's Relax does not record.
 * The game shows no keys for those, hence the default. Lazer records the
 * keys its Relax pressed, so its replays always show what they record.
 */
export function keyOverlayFrames(
  replay: Pick<Replay, 'frames' | 'client' | 'mods'>,
  frames: readonly GameFrame[],
  options: { readonly timeOffset: number; readonly showAssistClicks: boolean },
): KeyFrame[] {
  const relaxClicks =
    options.showAssistClicks && replay.client === 'stable' && hasMod(replay.mods, 'RX');
  return relaxClicks
    ? sourceKeyFrames(frames, [REPLAY_SOURCES.left, REPLAY_SOURCES.right], false)
    : replayKeyFrames(replay, options.timeOffset);
}

/** The keys of Auto's frames; Auto plays with the keyboard. */
export function autoKeyFrames(frames: readonly GameFrame[]): KeyFrame[] {
  return sourceKeyFrames(frames, AUTO_SOURCES, true);
}

function sourceKeyFrames(
  frames: readonly GameFrame[],
  [left, right]: readonly [InputSource, InputSource],
  keyboard: boolean,
): KeyFrame[] {
  return frames.map((frame) => ({
    time: frame.time,
    left: frame.keys.includes(left),
    right: frame.keys.includes(right),
    keyboard,
  }));
}
