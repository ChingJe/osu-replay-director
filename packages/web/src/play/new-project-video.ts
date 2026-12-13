/**
 * The beatmap's video in a project that is new: with the setting on and a video in the beatmap,
 * the video is brought into the library and put on the time line when it is ready (see
 * `addBeatmapVideo`). Nothing stops the user meanwhile, and the placing leaves what they are doing
 * (a drag, the selection) alone; a video that is missing or cannot be used is told in a toast,
 * never in a dialog, and the project is as it was without it.
 */

import type { LayoutPresetLibrary } from '../layout-presets/layout-preset-library.ts';
import type { PlayData } from '../playback/load.ts';
import type { Prefs } from '../prefs/prefs.ts';
import type { StudioState } from '../project/studio-state.ts';
import type { ToastKind } from '../messages.ts';
import { addBeatmapVideo } from '../studio/media/beatmap-video.ts';
import { describeAdded } from '../assets/beatmap-video-result.ts';
import { beatmapVideoFile } from '../assets/beatmap-video-import.ts';
import { projectMediaParams } from '../studio/media/project-media-params.ts';

export interface NewProjectVideo {
  readonly state: StudioState;
  readonly data: Pick<PlayData, 'parsed' | 'manifest'>;
  /** The settings now (read again whenever the placing needs them). */
  prefs(): Prefs;
  /** The library's layout presets: the one the project is made with says how long its cards are. */
  readonly layoutPresets: Pick<LayoutPresetLibrary, 'find'>;
  /** Whether the screen the project was made for is gone for good (nothing is put in the project then). */
  readonly gone: () => boolean;
  toast(message: string, kind?: ToastKind): void;
}

/** Starts bringing the video in when the setting is on; settles when it is placed or has been told. Never rejects. */
export async function addBeatmapVideoToNewProject(config: NewProjectVideo): Promise<void> {
  const { state, data } = config;
  if (!config.prefs().playback.beatmapVideo) return;
  const added = await addBeatmapVideo(state, beatmapVideoFile(data.parsed, data.manifest), {
    prefs: () => config.prefs().media,
    params: () => projectMediaParams(state, config.prefs(), config.layoutPresets),
    gone: config.gone,
    // The user may be selecting something else by now.
    select: false,
  });
  const problem = describeAdded(added);
  // A clip that is there already was put by the Project row meanwhile: nothing to tell.
  if (problem !== null && added.status !== 'already') config.toast(problem, 'warning');
}
