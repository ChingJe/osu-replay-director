/** How the editors write times and lengths: the video time, a ruler label, a length and an offset. */

import { formatClockTime } from '@ord/core';
import { MAX_VIDEO_MS } from '@ord/core/edit';

/** The video time, to the tenth of a second: `1:05.3` (negative times with a minus). */
export function formatTenths(ms: number): string {
  const sign = ms < 0 ? '-' : '';
  const tenths = Math.round(Math.abs(ms) / 100);
  const minutes = Math.floor(tenths / 600);
  const rest = tenths % 600;
  return `${sign}${minutes}:${String(Math.floor(rest / 10)).padStart(2, '0')}.${rest % 10}`;
}

/** A time to the second: `1:05`. */
export function formatSeconds(ms: number): string {
  const text = formatClockTime(Math.abs(ms) / 1000, 'round');
  // A time that rounds to zero has no sign.
  return ms < 0 && text !== '0:00' ? `-${text}` : text;
}

/** A ruler label: whole seconds as `1:05`, finer ones (`label` under a second) as `1.25 s`. */
export function formatTick(ms: number, label: number): string {
  if (label >= 1000) return formatSeconds(ms);
  return `${(ms / 1000).toFixed(label < 100 ? 2 : 1)} s`;
}

/** A length: `12.5 s` under a minute, `1:05` from one. */
export function formatLength(ms: number): string {
  return Math.abs(ms) < 60_000 ? `${(ms / 1000).toFixed(1)} s` : formatSeconds(ms);
}

/**
 * A time in a file: `1:25:07.90` from an hour, `5:07.90` before it (hundredths of a second), the
 * way a source time is read and typed.
 */
export function formatClock(ms: number): string {
  const sign = ms < 0 ? '-' : '';
  const hundredths = Math.round(Math.abs(ms) / 10);
  const hours = Math.floor(hundredths / 360_000);
  const minutes = Math.floor((hundredths % 360_000) / 6000);
  const seconds = Math.floor((hundredths % 6000) / 100);
  const rest = String(hundredths % 100).padStart(2, '0');
  const mm = hours > 0 ? String(minutes).padStart(2, '0') : String(minutes);
  const ss = String(seconds).padStart(2, '0');
  return `${sign}${hours > 0 ? `${hours}:` : ''}${mm}:${ss}.${rest}`;
}

/**
 * The time a text means, in ms: `1:23:41.05` (hours, minutes, seconds), `83:41` (minutes and
 * seconds), `1:05.5`, or plain seconds (`83.5`). Null for text that is none of them, or longer
 * than the longest video.
 */
export function parseClock(text: string): number | null {
  const parts = text.trim().split(':');
  if (parts.length > 3 || parts.some((part) => !/^\d+(\.\d+)?$/.test(part))) return null;
  // Only the last part (the seconds) may have a fraction.
  if (parts.slice(0, -1).some((part) => part.includes('.'))) return null;
  let seconds = 0;
  for (const part of parts) seconds = seconds * 60 + Number(part);
  const ms = Math.round(seconds * 1000);
  // A time in a file is at most as long as the longest video: anything else is no time.
  return Number.isFinite(ms) && ms <= MAX_VIDEO_MS ? ms : null;
}
