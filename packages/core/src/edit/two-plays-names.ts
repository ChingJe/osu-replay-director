import { NAME_LIMITS } from './limits.ts';

const SEPARATOR = ' · ';

/**
 * `what` and `player`, cut to `limit` characters. What tells two plays of one player apart comes
 * last in `player` (`Ostrelle · HD · 98.52%`), so the cut is before it.
 */
function named(what: string, player: string, limit: number): string {
  const name = what + player;
  const mark = player.lastIndexOf(SEPARATOR);
  if (name.length <= limit || mark < 0) return name.slice(0, limit);
  const end = player.slice(mark);
  return `${name.slice(0, Math.max(0, limit - end.length - 1))}…${end}`.slice(-limit);
}

/** The name of the folder of what is of `player`. */
export function groupNameOf(player: string): string {
  return named('', player, NAME_LIMITS.group);
}

/** The name of the track with `what` of `player`. */
export function trackNameOf(what: string, player: string): string {
  return named(`${what}${SEPARATOR}`, player, NAME_LIMITS.track);
}
