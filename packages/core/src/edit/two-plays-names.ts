import type { EditTimeline } from './edit-timeline.ts';
import { NAME_LIMITS } from './limits.ts';
import type { PlayNumber } from './plays.ts';
import { STRUCTURE_IDS } from './structure-tracks.ts';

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

/** What the first play and the second are called in the names of folders and tracks. */
export type PlayNames = readonly [string, string];

type TrackOfPlay = 'playfield' | 'gameplayAudio' | 'failSound';

const TRACKS: Readonly<Record<TrackOfPlay, { readonly id: string; readonly name: string }>> = {
  playfield: { id: STRUCTURE_IDS.playfield, name: 'Playfield' },
  gameplayAudio: { id: STRUCTURE_IDS.gameplayAudio, name: 'Gameplay audio' },
  failSound: { id: `${STRUCTURE_IDS.gameplayAudio}-fail`, name: 'Fail sound' },
};

interface Named {
  readonly id: string;
  name: string;
}

/** The folder of what is of `play` in a new video of two, played by `player`. */
export function folderOf(play: PlayNumber, player: string): Named {
  return { id: `player-${play}`, name: named('', player, NAME_LIMITS.group) };
}

/** The track of `play` in a new video of two, played by `player`. The first play's has the id every time line has. */
export function trackOf(what: TrackOfPlay, play: PlayNumber, player: string): Named {
  const { id, name } = TRACKS[what];
  return {
    id: play === 1 ? id : `${id}-of-${play}`,
    name: named(`${name}${SEPARATOR}`, player, NAME_LIMITS.track),
  };
}

/** Gives the folders and tracks that are named as they were made for `was` the names for `now`. */
export function renamePlays(timeline: EditTimeline, was: PlayNames, now: PlayNames): void {
  const rename = (all: readonly Named[], from: Named, to: Named): void => {
    for (const one of all) if (one.id === from.id && one.name === from.name) one.name = to.name;
  };
  for (const [index, play] of ([1, 2] as const).entries()) {
    const [from, to] = [was[index]!, now[index]!];
    rename(timeline.groups, folderOf(play, from), folderOf(play, to));
    for (const what of Object.keys(TRACKS) as TrackOfPlay[]) {
      const tracks = [...timeline.video, ...timeline.audio];
      rename(tracks, trackOf(what, play, from), trackOf(what, play, to));
    }
  }
}
