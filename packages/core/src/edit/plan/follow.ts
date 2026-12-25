/**
 * Where a background that follows the cursor is at a video time. It depends on the time alone, so
 * that an export started anywhere and the subframes of a motion blur agree.
 */

import { smoothstep } from '../../auto/natural/interpolate.ts';
import type { Vec2 } from '../../types.ts';
import { clipEnd, TIME_EPSILON } from '../clips.ts';
import { cursorAt } from '../cursor-path.ts';
import type { EditTimeline, FailClip, PlayfieldClip } from '../edit-timeline.ts';
import type { PlayFacts } from '../play-facts.ts';
import { replayTime } from '../replay.ts';

/** The cursor is averaged this far to each side of the time, video ms. */
const HALF_WINDOW_MS = 350;
const SAMPLES_EACH_SIDE = 32;
/** The shift comes in over this much of a stretch of play, and goes over as much, video ms. */
const EASE_MS = 500;

interface Shown {
  readonly clip: PlayfieldClip | FailClip;
  readonly end: number;
}

/** The clips that show a play, those of the lowest track first. */
function playClips(timeline: Readonly<EditTimeline>): Shown[] {
  return timeline.video.flatMap((track) =>
    (track.disabled ? [] : track.clips).flatMap((clip) =>
      !clip.disabled && (clip.kind === 'playfield' || clip.kind === 'fail')
        ? [{ clip, end: clipEnd(clip, timeline.clockRate) }]
        : [],
    ),
  );
}

/** The stretch around `time` with a play on screen all along; null when none is at `time`. */
function stretchAt(shown: readonly Shown[], time: number): { start: number; end: number } | null {
  let start = Number.NaN;
  let end = Number.NEGATIVE_INFINITY;
  for (const each of shown.toSorted((a, b) => a.clip.start - b.clip.start)) {
    if (each.clip.start > end + TIME_EPSILON) {
      if (time < end) break;
      start = each.clip.start;
    }
    end = Math.max(end, each.end);
  }
  return time >= start && time < end ? { start, end } : null;
}

/** The beatmap time of the play that `shown` draws at video time `time`; a fail holds it. */
function playTimeAt(
  { clip }: Shown,
  time: number,
  timeline: Readonly<EditTimeline>,
  facts: Readonly<PlayFacts>,
): number {
  const range = timeline.playExtent;
  const own =
    clip.kind === 'fail'
      ? range.end
      : replayTime(clip.inPoint, clip.start, time, timeline.clockRate, range);
  return Math.min(own, facts.play.failTime ?? own);
}

/**
 * How far to the cursor's side the picture is at video time `time`: -1 to 1 each way, the cursor's
 * path averaged around the time, of the play on the lowest track where several are on screen.
 */
export function cursorShiftAt(
  timeline: Readonly<EditTimeline>,
  facts: Readonly<PlayFacts>,
  time: number,
): Vec2 {
  const still = { x: 0, y: 0 };
  const path = facts.cursor;
  if (path === undefined) return still;
  const shown = playClips(timeline);
  const stretch = stretchAt(shown, time);
  if (stretch === null) return still;
  let x = 0;
  let y = 0;
  let total = 0;
  for (let k = -SAMPLES_EACH_SIDE; k <= SAMPLES_EACH_SIDE; k += 1) {
    const u = k / (SAMPLES_EACH_SIDE + 1);
    const at = time + u * HALF_WINDOW_MS;
    if (at < stretch.start || at >= stretch.end) continue;
    const play = shown.find((each) => at >= each.clip.start && at < each.end);
    if (play === undefined) continue;
    const cursor = cursorAt(path, playTimeAt(play, at, timeline, facts));
    if (cursor === null) return still;
    const weight = 0.5 + 0.5 * Math.cos(Math.PI * u);
    x += weight * cursor.x;
    y += weight * cursor.y;
    total += weight;
  }
  if (total === 0) return still;
  const eased = smoothstep(Math.min(time - stretch.start, stretch.end - time) / EASE_MS) / total;
  return { x: x * eased, y: y * eased };
}
