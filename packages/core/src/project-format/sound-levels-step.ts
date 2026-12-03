/**
 * The upgrade step of the game sound's levels. Version 1 kept the levels of the song, the hit
 * sounds and the skin's sounds (`stems`) on each sound track, shared by the game sound clips on it;
 * version 2 keeps them on each game sound clip, so every clip has its own. The clips take what
 * their track had, and the tracks keep none, so the mix sounds as it did.
 */

import { isPlainObject } from '../field-checks.ts';

/**
 * `audio` (the stored sound tracks) in version 2's shape. A track that is not shaped as expected
 * is left as it is (the checks that follow report it); the same array when nothing changes.
 */
export function upgradedSoundTracks(audio: unknown): unknown {
  if (!Array.isArray(audio)) return audio;
  let changed = false;
  const next = audio.map((track: unknown) => {
    if (!isPlainObject(track) || !isPlainObject(track.stems) || !Array.isArray(track.clips)) {
      return track;
    }
    changed = true;
    const { stems, ...rest } = track;
    const clips = track.clips.map((clip: unknown) =>
      isPlainObject(clip) && clip.kind === 'gameplayAudio'
        ? { ...clip, stems: { ...stems } }
        : clip,
    );
    return { ...rest, clips };
  });
  return changed ? next : audio;
}
