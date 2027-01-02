import { clipsOfPlay, gameSoundSkinIds, shapeOf } from '@ord/core/edit';
import type { EditTimeline, PerPlay, PlayNumber } from '@ord/core/edit';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { loadSoundSkin } from '../../playback/load.ts';
import type { PlaySounds } from './audio-plan.ts';

/**
 * Has the samples of every skin that the game sound clips of `timeline` chose, each in the play of
 * its clip. `onProblem` is told of a skin that cannot be loaded (`PlaySounds.ensureSkins`).
 */
export async function ensureSoundSkins(
  sounds: PerPlay<Pick<PlaySounds, 'ensureSkins'>>,
  timeline: Readonly<EditTimeline>,
  onProblem: (play: PlayNumber, skinId: string, error: unknown) => void,
): Promise<void> {
  const loads = sounds.map((own, play) =>
    own.ensureSkins(
      gameSoundSkinIds(clipsOfPlay(timeline, play), shapeOf(timeline), currentStyles()),
      loadSoundSkin,
      (skinId, error) => onProblem(play, skinId, error),
    ),
  );
  await Promise.all(loads.all());
}
