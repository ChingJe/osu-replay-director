// The game sound clips of a time line, for the tests that read what a project's clips hold.
import type { EditTimeline, GameplayAudioClip } from '@ord/core/edit';

/** Every game sound clip of `timeline`, track by track, enabled or not. */
export function gameSoundClips(timeline: Pick<EditTimeline, 'audio'>): GameplayAudioClip[] {
  return timeline.audio.flatMap((track) =>
    track.clips.filter((clip): clip is GameplayAudioClip => clip.kind === 'gameplayAudio'),
  );
}
