/**
 * The upgrade step of the skin and the gameplay look. Version 1 kept one skin and one gameplay
 * look for the whole video (the project's `skinId` and `gameplay`), drawn into every playfield
 * and applied to every game sound clip; version 2 keeps them on the clips, so every playfield
 * clip draws with its own and every game sound clip chooses its own hit sounds. The clips take
 * what the video had, so every frame is drawn and every sound heard as it was. "Skip intro" is a
 * choice of where the replay starts and stays with the project (`skipIntro`).
 */

import { firstProblem, isPlainObject } from '../field-checks.ts';
import { checkLibraryId } from '../library/check-library-id.ts';
import { checkGameplayLook } from '../export/check-job-parts.ts';

/** The fields of the gameplay look that a playfield clip's look keeps. */
const LOOK_FIELDS = [
  'cursorSize',
  'automaticCursorSize',
  'hideHit300',
  'ignoreBeatmapColours',
  'ignoreBeatmapSkin',
] as const;

/** `clips` (a track's clips) with `change` applied to those of kind `kind`; anything else as it is. */
function changedClips(
  clips: unknown,
  kind: string,
  change: (clip: Record<string, unknown>) => Record<string, unknown>,
): unknown {
  if (!Array.isArray(clips)) return clips;
  return clips.map((clip: unknown) =>
    isPlainObject(clip) && clip.kind === kind ? change(clip) : clip,
  );
}

/** `tracks` with `change` applied to the clips of kind `kind` of every track that has clips. */
function changedTracks(
  tracks: unknown,
  kind: string,
  change: (clip: Record<string, unknown>) => Record<string, unknown>,
): unknown {
  if (!Array.isArray(tracks)) return tracks;
  return tracks.map((track: unknown) =>
    isPlainObject(track) && 'clips' in track
      ? { ...track, clips: changedClips(track.clips, kind, change) }
      : track,
  );
}

/**
 * The project `stored` (version 1) with its skin and gameplay look written into each playfield
 * clip (`look`) and each game sound clip (`ignoreBeatmapHitsounds`), "Skip intro" as the
 * project's `skipIntro`, and its own `skinId` and `gameplay` gone. A project whose skin or gameplay
 * look is not shaped as expected, or that has no time line to write them into, is left as it is:
 * the reading that follows finds it unusable, as it always did.
 */
export function projectWithPlayfieldLooks(
  stored: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const { skinId, gameplay } = stored;
  if (
    firstProblem(() => checkLibraryId(skinId, 'skinId')) !== null ||
    firstProblem(() => checkGameplayLook(gameplay, 'gameplay')) !== null ||
    !isPlainObject(gameplay) ||
    !isPlainObject(stored.timeline)
  ) {
    return { ...stored };
  }
  const look: Record<string, unknown> = { skinId };
  for (const field of LOOK_FIELDS) look[field] = gameplay[field];
  const { skinId: _skin, gameplay: _gameplay, ...rest } = stored;
  const project: Record<string, unknown> = { ...rest, skipIntro: gameplay.skipIntro };
  const { timeline } = stored;
  project.timeline = {
    ...timeline,
    video: changedTracks(timeline.video, 'playfield', (clip) => ({ ...clip, look: { ...look } })),
    audio: changedTracks(timeline.audio, 'gameplayAudio', (clip) => ({
      ...clip,
      ignoreBeatmapHitsounds: gameplay.ignoreBeatmapHitsounds,
    })),
  };
  return project;
}
