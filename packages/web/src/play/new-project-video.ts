/**
 * The beatmap's video in a project that is new: with the setting on and a video in the beatmap,
 * the video is brought into the library and put on the time line when it is ready. Nothing stops
 * the user meanwhile; a video that is missing or cannot be used is told in a toast, never in a
 * dialog, and the project is as it was without it.
 */

import type { PlayData } from '../playback/load.ts';
import type { Prefs } from '../prefs/prefs.ts';
import type { StudioState } from '../project/studio-state.ts';
import type { ToastKind } from '../messages.ts';
import {
  beatmapVideoFile,
  importBeatmapVideo,
  placeBeatmapVideo,
} from '../studio/beatmap-video.ts';
import { projectMediaParams } from '../studio/media/project-media-params.ts';

export interface NewProjectVideo {
  readonly state: StudioState;
  readonly data: Pick<PlayData, 'parsed' | 'manifest'>;
  readonly prefs: Prefs;
  /** Whether the screen the project was made for is gone for good (nothing is put in the project then). */
  readonly gone: () => boolean;
  toast(message: string, kind?: ToastKind): void;
}

/** Starts bringing the video in when the setting is on; settles when it is placed or has been told. Never rejects. */
export async function addBeatmapVideoToNewProject(config: NewProjectVideo): Promise<void> {
  const { state, data, prefs } = config;
  if (!prefs.playback.beatmapVideo) return;
  const file = beatmapVideoFile(data.parsed, data.manifest);
  if (file.kind === 'none') return;
  if (file.kind === 'missing') {
    config.toast(
      `The beatmap’s video (${file.filename}) is missing, so it has no video clip.`,
      'warning',
    );
    return;
  }
  const imported = await importBeatmapVideo(file, prefs.media);
  if (config.gone()) return;
  if (!imported.ok) {
    config.toast(`The beatmap’s video could not be used: ${imported.problem}.`, 'warning');
    return;
  }
  const placed = await placeBeatmapVideo(
    state,
    imported.asset,
    file.offsetMs,
    projectMediaParams(state, prefs),
  );
  if (!placed.ok && !config.gone()) {
    config.toast(`The beatmap’s video was not put on the timeline: ${placed.problem}.`, 'warning');
  }
}
