/**
 * The key overlay's record of a play: every press of the keys, how many of
 * them are counted, and the keys' labels.
 *
 * A play has two main keys (K1 and K2, or M1 and M2) and, for a stable
 * replay played on the keyboard, the mouse buttons as a second pair: stable's
 * replay frames set K1's bit together with M1's, so a press of M1 alone is a
 * mouse click, which the game counts on its own M1 key.
 *
 * Which presses are counted, for lazer: a key counter counts only while it
 * is not "break time" (`Player.onBreakTimeChanged` setting `IsCounting`),
 * and `BreakTracker` makes it break time before the gameplay starts, in the
 * breaks that have an effect (`BreakPeriod.HasEffect`, at least 650 ms long)
 * up to their fade-out (`BreakOverlay.BREAK_FADE_DURATION`, half of that
 * before their end), and once the score has completed. Copyright (c) ppy Pty
 * Ltd <contact@ppy.sh>, MIT Licence; see THIRD_PARTY_NOTICES.md. A key
 * lights up whenever it is held, counted or not, and shows its count rather
 * than its name from its first press on, counted or not (`LegacyKeyCounter`).
 *
 * Stable's rule is not documented. Six recordings of the game (a K1, K2 and
 * mouse player; clicks during breaks and before the first object, key
 * presses at the end of the play) show: a press during a break or long before
 * the first object does not count, one a few milliseconds before the first
 * object does, and one after the last object does. Stable's counting starts
 * when the first object appears, so that is where it starts here (lazer's
 * start is earlier), does not stop at the end, and stays off until a break's
 * end (lazer resumes earlier, as the break fades out).
 */

import { AUTO_SOURCES } from '../game/types.ts';
import type { GameFrame } from '../game/types.ts';
import { MIN_BREAK_DURATION, effectiveBreaks } from '../objects/breaks.ts';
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
  /** The keyboard keys K1 and K2 are held. */
  readonly k1: boolean;
  readonly k2: boolean;
  /** The mouse buttons M1 and M2 are held (for a stable replay: without K1 or K2 pressing them). */
  readonly m1: boolean;
  readonly m2: boolean;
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

/** The presses of a left and a right key, each in order. */
export type KeyPairPresses = readonly [readonly KeyPress[], readonly KeyPress[]];

/** A key of the play that has a lane of its own where every key is shown. */
export interface UsedKey {
  /** 1 and 2: the left and the right key; 3 and 4: the other pair's. */
  readonly key: number;
  readonly label: string;
  readonly presses: readonly KeyPress[];
}

export interface KeyRecord {
  /** The presses of the play's left key and of its right key. */
  readonly presses: KeyPairPresses;
  /**
   * The presses of the other pair: the mouse buttons of a play on the keyboard (nothing
   * pressed otherwise).
   */
  readonly other: KeyPairPresses;
  /** `K1`, `K2` or `M1`, `M2`. */
  readonly labels: readonly [string, string];
  /** The keys of both pairs with a counted press; the left and the right key when none has one. */
  readonly used: readonly UsedKey[];
}

type MutablePress = { -readonly [K in keyof KeyPress]: KeyPress[K] };

/** Lazer's gameplay starts this long before the first object, or its preempt when longer. */
const LAZER_GAMEPLAY_LEAD = 2000;
/** A break stops counting until this long before its end (lazer's `BREAK_FADE_DURATION`). */
const BREAK_FADE_DURATION = MIN_BREAK_DURATION / 2;

/**
 * The presses in `frames` (in time order), counted by the rule of the play's
 * client (see the file header) for the play `play`.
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
  const keyboard = frames.some((frame) => frame.k1 || frame.k2);
  const counting = countingRule(beatmap, play);
  // Index 0 and 1: the main pair; 2 and 3: the other pair.
  const presses: KeyPress[][] = [[], [], [], []];
  // The press of each key that is still down.
  const open: (MutablePress | null)[] = [null, null, null, null];
  const counts = [0, 0, 0, 0];

  for (const frame of frames) {
    const held = keyboard
      ? [frame.k1, frame.k2, frame.m1, frame.m2]
      : [frame.m1, frame.m2, false, false];
    held.forEach((isHeld, key) => {
      const down = open[key]!;
      if (down !== null && !isHeld) {
        down.up = frame.time;
        open[key] = null;
      }
    });
    held.forEach((isHeld, key) => {
      if (open[key] !== null || !isHeld) return;
      if (counting(frame.time)) counts[key]!++;
      const entry = { down: frame.time, up: Infinity, count: counts[key]! };
      open[key] = entry;
      presses[key]!.push(entry);
    });
  }

  const labels: [string, string] =
    play.client === 'stable' && !keyboard ? ['M1', 'M2'] : ['K1', 'K2'];
  const keys = [...labels, 'M1', 'M2'].map((label, index): UsedKey => ({
    key: index + 1,
    label,
    presses: presses[index]!,
  }));
  const used = keys.filter((_, index) => counts[index]! > 0);
  return {
    presses: [presses[0]!, presses[1]!],
    other: [presses[2]!, presses[3]!],
    labels,
    used: used.length === 0 ? keys.slice(0, 2) : used,
  };
}

/** Whether a press at a time is counted. */
function countingRule(
  beatmap: ProcessedBeatmap,
  play: Pick<PlayRecord, 'client' | 'endTime'>,
): (time: number) => boolean {
  const first = beatmap.hitObjects[0];
  const { preempt } = beatmap.difficulty;
  const lead = play.client === 'stable' ? preempt : Math.max(LAZER_GAMEPLAY_LEAD, preempt);
  const start = first === undefined ? 0 : first.time - lead;
  // Stable counts the presses after the last object (the end of the replay's frames).
  const end = play.client === 'stable' ? null : play.endTime;
  // Lazer resumes counting as a break fades out; stable's recordings show it still not counting
  // a click 240 ms before a break's end.
  const fade = play.client === 'stable' ? 0 : BREAK_FADE_DURATION;
  const breaks = effectiveBreaks(beatmap.breaks).map((period) => ({
    start: period.startTime,
    end: period.endTime - fade,
  }));
  return (time) =>
    time >= start &&
    (end === null || time <= end) &&
    !breaks.some((period) => time >= period.start && time <= period.end);
}

/** The keys of a replay's recorded frames (`timeOffset` as for `replayFrames`). */
function replayKeyFrames(replay: Pick<Replay, 'frames'>, timeOffset = 0): KeyFrame[] {
  // A frame that comes back in time (stable replays have some) shows no keys of its own.
  return dropFramesBackInTime(replay.frames).map((frame) => ({
    time: frame.time + timeOffset,
    k1: (frame.buttons & ReplayButton.K1) !== 0,
    k2: (frame.buttons & ReplayButton.K2) !== 0,
    // A keyboard press sets the mouse bit as well; only the bit without it is a click.
    m1: (frame.buttons & (ReplayButton.M1 | ReplayButton.K1)) === ReplayButton.M1,
    m2: (frame.buttons & (ReplayButton.M2 | ReplayButton.K2)) === ReplayButton.M2,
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
  return frames.map((frame) => {
    const l = frame.keys.includes(left);
    const r = frame.keys.includes(right);
    return {
      time: frame.time,
      k1: keyboard && l,
      k2: keyboard && r,
      m1: !keyboard && l,
      m2: !keyboard && r,
    };
  });
}
