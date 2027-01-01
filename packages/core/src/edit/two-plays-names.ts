import type { EditTimeline, Group } from './edit-timeline.ts';
import { NAME_LIMITS } from './limits.ts';
import type { PlayNumber } from './plays.ts';
import { idOfPlay, STRUCTURE_IDS } from './structure-tracks.ts';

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

/** `what` with whose it is, where that is known. */
export function ofPlayer(players: PlayNames | undefined, play: PlayNumber, what: string): string {
  return players === undefined ? what : `${players[play - 1]!}: ${what}`;
}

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

export const PLAYER_FOLDERS: readonly string[] = ([1, 2] as const).map(
  (play) => folderOf(play, '').id,
);

/** The track of `play` in a new video of two, played by `player`. The first play's has the id every time line has. */
export function trackOf(what: TrackOfPlay, play: PlayNumber, player: string): Named {
  const { id, name } = TRACKS[what];
  return {
    id: idOfPlay(id, play),
    name: named(`${name}${SEPARATOR}`, player, NAME_LIMITS.track),
  };
}

/** When a play was made is written in the time of the computer that named it, which may be another. */
const timeless = (name: string): string =>
  name.replace(/ · \d+-\d\d-\d\d \d\d:\d\d$/u, `${SEPARATOR}played at`);

const sameName = (one: string, other: string): boolean => timeless(one) === timeless(other);

type NameNow = (one: Readonly<Named>) => string;

/**
 * The names of folders and tracks that were made for `was`, as they are made for `now`. A track laid
 * beside one of its id has a number after it (`uniqueId`), or more when that one had one.
 */
function namesFor(was: PlayNames, now: PlayNames): { folder: NameNow; track: NameNow } {
  const made = ([1, 2] as const).map((play) => ({
    folder: [folderOf(play, was[play - 1]!), folderOf(play, now[play - 1]!)] as const,
    tracks: (Object.keys(TRACKS) as TrackOfPlay[]).map(
      (what) => [trackOf(what, play, was[play - 1]!), trackOf(what, play, now[play - 1]!)] as const,
    ),
  }));
  const folders = made.map(({ folder }) => folder);
  const tracks = made.flatMap((of) => of.tracks);
  const numbered = (id: string, of: string): boolean =>
    id.startsWith(of) && /^(-\d+)+$/u.test(id.slice(of.length));
  return {
    folder: ({ id, name }) =>
      folders.find(([from]) => from.id === id && sameName(from.name, name))?.[1].name ?? name,
    track: ({ id, name }) =>
      tracks.find(
        ([from]) => sameName(from.name, name) && (from.id === id || numbered(id, from.id)),
      )?.[1].name ?? name,
  };
}

interface WithNames {
  readonly groups: readonly Readonly<Group>[];
  readonly video: readonly object[];
  readonly audio: readonly object[];
}

function renamed<T extends WithNames>(from: T, was: PlayNames, now: PlayNames): T {
  const { folder, track } = namesFor(was, now);
  const named = (one: object): object =>
    'name' in one ? { ...one, name: track(one as Named) } : one;
  return {
    ...from,
    groups: from.groups.map((group) => ({ ...group, name: folder(group) })),
    video: from.video.map(named),
    audio: from.audio.map(named),
  };
}

const NOBODY: PlayNames = ['', ''];

/**
 * `from` with the names of folders and tracks that say who plays as they are made for players
 * without a name; one that the user gave stays.
 */
export function withoutPlayerNames<T extends WithNames>(from: T, names: PlayNames): T {
  return renamed(from, names, NOBODY);
}

/** `from` with the names of these players in what `withoutPlayerNames` took them out of. */
export function withPlayerNames<T extends WithNames>(from: T, names: PlayNames): T {
  return renamed(from, NOBODY, names);
}

/** Gives the folders and tracks that are named as they were made for `was` the names for `now`. */
export function renamePlays(timeline: EditTimeline, was: PlayNames, now: PlayNames): void {
  const { folder, track } = namesFor(was, now);
  for (const group of timeline.groups) group.name = folder(group);
  for (const one of [...timeline.video, ...timeline.audio]) one.name = track(one);
}
