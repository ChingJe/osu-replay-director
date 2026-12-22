// A synthetic `.osr` replay of the synthetic beatmap (`synthetic-map.ts`)
// whose header states results worked out by hand from the frames below, not
// by the engine: the first circle is hit on time, the second is never
// clicked, the third is clicked 70 ms late, and the slider and the spinner
// are played by Auto's frames.
// Everything is made at test time; nothing here is a third-party replay.

import { createHash } from 'node:crypto';
import {
  framesFromInputs,
  generateAutoInputs,
  parseBeatmap,
  processBeatmap,
} from '../packages/core/src/index.ts';
import type { GameFrame, InputSource } from '../packages/core/src/index.ts';
import { LAZER_VERSION, osrFile } from '../test-support/osr.ts';
import type { ReplayFrame } from '../packages/core/src/replay/types.ts';

/** Stable's button bits: K1 (with M1) and K2 (with M2). */
const LEFT = 1 | 4;
const RIGHT = 2 | 8;

/** From this time on the frames are Auto's: after the third circle, before the slider. */
const AUTO_FROM = 2300;

/**
 * The header of the replay, counted by hand: the first circle, the slider
 * and the spinner are 300s; the third circle is 70 ms late, inside OD 6's
 * 100 window (92 ms) but outside its 300 window (44 ms); the second is a
 * miss. The miss breaks the combo after the first circle, then the third
 * circle, the slider's head, tick and tail and the spinner make 5.
 */
export const SYNTHETIC_REPLAY_RESULT = {
  counts: { n300: 3, n100: 1, n50: 0, geki: 0, katu: 0, miss: 1 },
  maxCombo: 5,
} as const;

/** MD5 of the synthetic `.osu` file as it is stored in the archive (UTF-8). */
export function syntheticBeatmapMd5(osuText: string): string {
  return createHash('md5').update(Buffer.from(osuText, 'utf-8')).digest('hex');
}

/** Where the cursor is at `time` on the hand-made part: resting on each circle around its time. */
function handCursor(time: number): { x: number; y: number } {
  const stops = [
    { time: 0, x: 100, y: 100 },
    { time: 1000, x: 100, y: 100 },
    { time: 1500, x: 220, y: 140 },
    { time: 2000, x: 340, y: 100 },
    { time: AUTO_FROM, x: 340, y: 100 },
  ];
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!;
    const b = stops[i]!;
    if (time <= b.time) {
      const t = b.time === a.time ? 1 : (time - a.time) / (b.time - a.time);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
  }
  return stops.at(-1)!;
}

function handButtons(time: number): number {
  if (time >= 1000 && time < 1040) return LEFT;
  if (time >= 2070 && time < 2110) return RIGHT;
  return 0;
}

/**
 * Auto's frames as replay frames: its two keys become K1 and K2, and a
 * frame that does not move the cursor keeps the last position.
 */
function autoReplayFrames(
  frames: readonly GameFrame[],
  start: { x: number; y: number },
): ReplayFrame[] {
  const order: InputSource[] = [];
  let position = start;
  return frames.map((frame) => {
    let buttons = 0;
    for (const key of frame.keys) {
      if (!order.includes(key)) order.push(key);
      buttons |= order.indexOf(key) % 2 === 0 ? LEFT : RIGHT;
    }
    position = frame.position ?? position;
    return { time: frame.time, x: position.x, y: position.y, buttons };
  });
}

/** The replay's frames: hand-made every 10 ms before `AUTO_FROM`, Auto's from then on. */
export function syntheticReplayFrames(osuText: string): ReplayFrame[] {
  const frames: ReplayFrame[] = [];
  for (let time = 0; time < AUTO_FROM; time += 10) {
    frames.push({ time, ...handCursor(time), buttons: handButtons(time) });
  }
  const beatmap = processBeatmap(parseBeatmap(osuText, 'stable'));
  const auto = framesFromInputs(generateAutoInputs(beatmap, { cursor: { style: 'lazer' } }));
  frames.push(
    ...autoReplayFrames(
      auto.filter((frame) => frame.time >= AUTO_FROM),
      handCursor(AUTO_FROM),
    ),
  );
  // The file stores whole milliseconds; keep the times as they will be read back.
  return frames.map((frame) => ({ ...frame, time: Math.round(frame.time) }));
}

/**
 * The `.osr` file of the synthetic replay for the beatmap `osuText`, with
 * stable's mod bits `modsBits` (none by default; mods that change neither
 * the beatmap nor the judgement keep the header right) and `timestamp`.
 */
export function syntheticReplayFile(
  osuText: string,
  options: { modsBits?: number; timestamp?: number } = {},
): Uint8Array {
  return osrFile({
    ...options,
    beatmapMd5: syntheticBeatmapMd5(osuText),
    playerName: 'Synthetic Player',
    counts: SYNTHETIC_REPLAY_RESULT.counts,
    maxCombo: SYNTHETIC_REPLAY_RESULT.maxCombo,
    score: 0,
    frames: syntheticReplayFrames(osuText),
    stableStartFrames: true,
  });
}

/**
 * A replay of the whole of the beatmap `osuText` played by Auto's frames, with a header that
 * states `objects` objects hit as 300s and `maxCombo`. For pictures that need a longer play
 * than the synthetic map's; the numbers are the caller's, not the engine's.
 */
export function autoReplayFile(
  osuText: string,
  options: { playerName: string; objects: number; maxCombo: number; timestamp: number },
): Uint8Array {
  const beatmap = processBeatmap(parseBeatmap(osuText, 'stable'));
  const auto = framesFromInputs(generateAutoInputs(beatmap, { cursor: { style: 'lazer' } }));
  const frames = autoReplayFrames(auto, { x: 256, y: 192 }).map((frame) => ({
    ...frame,
    time: Math.round(frame.time),
  }));
  return osrFile({
    timestamp: options.timestamp,
    beatmapMd5: syntheticBeatmapMd5(osuText),
    playerName: options.playerName,
    counts: { n300: options.objects, n100: 0, n50: 0, geki: 0, katu: 0, miss: 0 },
    maxCombo: options.maxCombo,
    score: 1_000_000,
    frames,
    stableStartFrames: true,
  });
}

/**
 * The same play recorded by osu!lazer: lazer's version and score
 * information, no stable start frames. Lazer's rules give it the same
 * counts and max combo (the slider's head is the 300 of the slider).
 */
export function syntheticLazerReplayFile(osuText: string, timestamp: number): Uint8Array {
  return osrFile({
    version: LAZER_VERSION,
    timestamp,
    beatmapMd5: syntheticBeatmapMd5(osuText),
    playerName: 'Synthetic Player',
    counts: SYNTHETIC_REPLAY_RESULT.counts,
    maxCombo: SYNTHETIC_REPLAY_RESULT.maxCombo,
    score: 0,
    frames: syntheticReplayFrames(osuText),
    lazer: {
      onlineId: null,
      mods: [],
      statistics: {
        great: 3,
        ok: 1,
        miss: 1,
        large_tick_hit: 1,
        slider_tail_hit: 1,
        ignore_hit: 1,
      },
      maximumStatistics: {},
      clientVersion: '',
      rank: null,
      userId: null,
      totalScoreWithoutMods: null,
      pauses: [],
    },
  });
}
