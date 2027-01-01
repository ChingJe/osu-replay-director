/**
 * The tracks every new time line has: the background (the beatmap's picture under each scene), the
 * playfield (the play, then the failure effect), the cards, the gameplay audio and the cards'
 * music. Each is a track like any other: it can be renamed, moved, deleted, and hold any clip. What
 * makes it special is only that a new time line lays its clips out by the time line rules, and a
 * layout preset saves its place among the other tracks, not its clips. Every other track holds what
 * the user added (element clips, sound files), and those a layout preset can carry
 * (`replaceableTrack`).
 */

import type { AudioTrack, EditTimeline, VideoTrack } from './edit-timeline.ts';
import type { PlayNumber } from './plays.ts';

/** The ids of the structure every new time line has. */
export const STRUCTURE_IDS = Object.freeze({
  background: 'background',
  playfield: 'playfield',
  cards: 'cards',
  gameplayAudio: 'gameplay-audio',
  cardMusic: 'card-music',
});

/** The id of a track every time line has one of for each play; the first's is that of a time line of one. */
export function idOfPlay(id: string, play: PlayNumber): string {
  return play === 1 ? id : `${id}-of-${play}`;
}

/** The ids of the structure tracks a time line has; null for one it lacks (the user deleted it). */
export interface StructureTracks {
  background: string | null;
  playfield: string | null;
  cards: string | null;
  gameplayAudio: string | null;
  cardMusic: string | null;
  /** Of the second of two plays. */
  secondPlayfield: string | null;
  secondGameplayAudio: string | null;
}

/** The id `structure` has for the track of `role` (of `play`, where each play has one); null without one. */
export function structureTrackOf(
  structure: Readonly<StructureTracks>,
  role: keyof typeof STRUCTURE_IDS,
  play: PlayNumber,
): string | null {
  if (play === 1) return structure[role];
  if (role === 'playfield') return structure.secondPlayfield;
  return role === 'gameplayAudio' ? structure.secondGameplayAudio : null;
}

/** The structure tracks of `timeline`, found by their ids. */
export function structureTracks(timeline: Readonly<EditTimeline>): StructureTracks {
  const has = (tracks: readonly { id: string }[], id: string): string | null =>
    tracks.some((track) => track.id === id) ? id : null;
  const second = (tracks: readonly { id: string }[], id: string): string | null =>
    timeline.others === undefined ? null : has(tracks, idOfPlay(id, 2));
  return {
    background: has(timeline.video, STRUCTURE_IDS.background),
    playfield: has(timeline.video, STRUCTURE_IDS.playfield),
    cards: has(timeline.video, STRUCTURE_IDS.cards),
    gameplayAudio: has(timeline.audio, STRUCTURE_IDS.gameplayAudio),
    cardMusic: has(timeline.audio, STRUCTURE_IDS.cardMusic),
    secondPlayfield: second(timeline.video, STRUCTURE_IDS.playfield),
    secondGameplayAudio: second(timeline.audio, STRUCTURE_IDS.gameplayAudio),
  };
}

/**
 * Whether a layout preset replaces `track`: it is not a structure track, and holds nothing but
 * element clips (video) or the user's sound clips (audio), or nothing at all. A track that holds
 * a playfield, a card, a song… (a picture-in-picture of the play, say) is the user's cut and
 * stays.
 */
export function replaceableTrack(
  track: Readonly<VideoTrack | AudioTrack>,
  structure: Readonly<StructureTracks>,
): boolean {
  if (Object.values(structure).includes(track.id)) return false;
  const clips: readonly { kind: string }[] = track.clips;
  return clips.every((clip) => clip.kind === (track.kind === 'video' ? 'element' : 'media'));
}
