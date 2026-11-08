/** How the studio writes times and lengths: the video time, a ruler label, a length and an offset. */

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
  const seconds = Math.round(Math.abs(ms) / 1000);
  const sign = ms < 0 && seconds > 0 ? '-' : '';
  return `${sign}${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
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

/** A signed offset, `+0.35 s`. */
export function formatOffset(ms: number): string {
  return `${ms >= 0 ? '+' : '−'}${(Math.abs(ms) / 1000).toFixed(2)} s`;
}
