/**
 * The tracks every time line has: the background (the beatmap's picture under each scene), the
 * main track (the cards, the play and the failure), the gameplay audio and the cards' music. Their clips belong to one play and are laid out by the
 * time line rules; a layout preset saves only their place among the other tracks. Every other
 * track holds what the user added (element clips, sound files), and those a layout preset can carry
 * (`replaceableTrack`).
 */

import type { AudioTrack, EditTimeline, VideoTrack } from './edit-timeline.ts';

/** The ids of the structure every new time line has. */
export const STRUCTURE_IDS = Object.freeze({
  background: 'background',
  main: 'main',
  gameplayAudio: 'gameplay-audio',
  cardMusic: 'card-music',
});

/** The ids of the structure tracks a time line has; null for one it lacks (the user deleted it). */
export interface StructureTracks {
  background: string | null;
  main: string | null;
  gameplayAudio: string | null;
  cardMusic: string | null;
}

/**
 * The structure tracks of `timeline`: the main track is the one called `main`, else the first
 * with a playfield clip; the background and the two sound tracks are found by their ids.
 */
export function structureTracks(timeline: Readonly<EditTimeline>): StructureTracks {
  const main =
    timeline.video.find((track) => track.id === STRUCTURE_IDS.main) ??
    timeline.video.find((track) => track.clips.some((clip) => clip.kind === 'playfield')) ??
    null;
  const sound = (id: string): string | null =>
    timeline.audio.some((track) => track.id === id) ? id : null;
  return {
    background: timeline.video.some((track) => track.id === STRUCTURE_IDS.background)
      ? STRUCTURE_IDS.background
      : null,
    main: main?.id ?? null,
    gameplayAudio: sound(STRUCTURE_IDS.gameplayAudio),
    cardMusic: sound(STRUCTURE_IDS.cardMusic),
  };
}

/**
 * Whether a layout preset replaces `track`: it is not a structure track, and holds nothing but
 * element clips (video) or the user's sound clips (audio), or nothing at all. A track that holds
 * a playfield clip, a card, a song… (a picture-in-picture of the play, say) is the user's cut and
 * stays.
 */
export function replaceableTrack(
  track: Readonly<VideoTrack | AudioTrack>,
  structure: Readonly<StructureTracks>,
): boolean {
  if (
    track.id === structure.background ||
    track.id === structure.main ||
    track.id === structure.gameplayAudio ||
    track.id === structure.cardMusic
  ) {
    return false;
  }
  const clips: readonly { kind: string }[] = track.clips;
  return clips.every((clip) => clip.kind === (track.kind === 'video' ? 'element' : 'media'));
}
