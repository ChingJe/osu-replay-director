/**
 * The pure parts of the player controls: keyboard shortcuts, playback
 * speeds, the span of the timeline and where a jump or a frame step goes.
 * Kept apart from the DOM so that they can be tested.
 */

import { PLAYER_SHORTCUTS, matchShortcut } from '../help/shortcuts.ts';
import type { KeyPress, PlayerAction } from '../help/shortcuts.ts';

/** One frame of the frame step: 1/60 s. */
export const FRAME_STEP_MS = 1000 / 60;

/**
 * The action of a key in the player, null for a key that is none of its own. The keys are
 * those of `PLAYER_SHORTCUTS`, the table the shortcut list shows, so the two cannot drift:
 *
 * | Key | Action |
 * | --- | --- |
 * | Space | play / pause |
 * | ← / → | 1 s back / on |
 * | Shift + ← / → | 5 s back / on |
 * | `,` / `.` | one frame back / on (while paused) |
 * | 1 – 6 | playback speed |
 * | H | hide or show the HUD |
 * | N / Shift + N | next / previous timeline marker of the kinds shown |
 * | F | fullscreen on / off |
 * | Esc | back to the library (in fullscreen: leaves fullscreen) |
 *
 * Nothing with Ctrl, Alt or Meta, which stay the system's.
 */
export function playerKey(press: KeyPress): PlayerAction | null {
  return matchShortcut(PLAYER_SHORTCUTS, press)?.action ?? null;
}

/** The span of the timeline: from where the playback starts to where everything is judged. */
export interface TimelineRange {
  readonly start: number;
  readonly end: number;
}

/** `time` brought into the timeline. */
export function clampToTimeline(time: number, range: TimelineRange): number {
  return Math.min(range.end, Math.max(range.start, time));
}

/** Where a jump or a frame step goes from `time`, within the timeline. */
export function stepTarget(
  time: number,
  action: Extract<PlayerAction, { type: 'jump' | 'frame' }>,
  range: TimelineRange,
): number {
  const step = action.type === 'jump' ? action.ms : action.frames * FRAME_STEP_MS;
  return clampToTimeline(time + step, range);
}

/** A position on the timeline as a fraction 0–1 of its span. */
export function timelineFraction(time: number, range: TimelineRange): number {
  const span = range.end - range.start;
  if (!(span > 0)) return 0;
  return (clampToTimeline(time, range) - range.start) / span;
}

/** The time at a fraction 0–1 of the timeline (a click or drag on the track). */
export function timeAtFraction(fraction: number, range: TimelineRange): number {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
  return range.start + clamped * (range.end - range.start);
}

/** A time as the player shows it, to the hundredth: `1:23.45`, `-0:01.50`. */
export function formatPlayerTime(ms: number): string {
  const sign = ms < 0 ? '-' : '';
  const total = Math.round(Math.abs(ms) / 10);
  const minutes = Math.floor(total / 6000);
  const seconds = Math.floor((total % 6000) / 100);
  const hundredths = total % 100;
  return `${sign}${minutes}:${String(seconds).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

/** A playback speed as the player shows it: `0.25×`, `1×`. */
export function formatSpeed(speed: number): string {
  return `${speed}×`;
}
