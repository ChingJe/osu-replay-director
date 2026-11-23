/**
 * How a project's video looks, as the preview draws it and an export of it renders it: the looks
 * of the clips of its time line, its theme (the classic theme with the export settings' accent
 * when it has none of its own) and its scenes.
 */

import { classicThemeWithAccent } from '@ord/core';
import type { ComponentTheme, SceneChoice, SceneKind } from '@ord/core';
import { elementLookKey } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Prefs } from '../prefs/prefs.ts';
import type {
  ClipLook,
  ElementClock,
  ElementsShown,
  PlayfieldAt,
  VideoLook,
} from '../render/types.ts';

/** Each scene's style and options. */
export type ProjectScenes = Record<SceneKind, SceneChoice>;

/** What of a project decides how its video looks. */
export interface ProjectVideo {
  readonly theme: ComponentTheme | null;
  readonly scenes: Readonly<ProjectScenes>;
  /** The time line; null before the play is loaded (the failure effect is then the default). */
  readonly timeline: EditTimeline | null;
}

/**
 * Whether `before` and `after` draw the same video: the same parts (as the studio's history keeps
 * them, a part not changed is the same object). A change of the thumbnail alone draws nothing
 * of the video again.
 */
export function sameVideo(before: ProjectVideo, after: ProjectVideo): boolean {
  return (
    before.theme === after.theme &&
    before.scenes === after.scenes &&
    before.timeline === after.timeline
  );
}

/** The theme of `project`: its own, or the classic theme with the export settings' accent. */
export function projectTheme(
  project: Pick<ProjectVideo, 'theme'>,
  prefs: Pick<Prefs, 'export'>,
): ComponentTheme {
  return project.theme ?? classicThemeWithAccent(prefs.export.accent);
}

/** What the player's renderer reads of the time line: the element clock, what each clip shows and where the playfield is. */
export interface VideoTiming {
  readonly clock: ElementClock;
  readonly shown: ElementsShown;
  readonly playfield: PlayfieldAt;
}

/**
 * The distinct looks of the element clips of `timeline`, bottom track first, each once: what the
 * player's HUD makes a part of. A look is `below` when its first clip is on a track under the
 * one the playfield is on.
 */
export function clipLooks(timeline: Readonly<Pick<EditTimeline, 'video'>>): ClipLook[] {
  const playfieldAt = timeline.video.findIndex((track) =>
    track.clips.some((clip) => clip.kind === 'playfield'),
  );
  const looks = new Map<string, ClipLook>();
  timeline.video.forEach((track, index) => {
    for (const clip of track.clips) {
      if (clip.kind !== 'element') continue;
      const key = elementLookKey(clip);
      if (looks.has(key)) continue;
      looks.set(key, {
        key,
        type: clip.type,
        styleId: clip.styleId,
        options: clip.options,
        below: playfieldAt >= 0 && index < playfieldAt,
      });
    }
  });
  return [...looks.values()];
}

/**
 * The look the preview draws for `project`, as the time line has it when `timing` is given: the
 * looks of its element clips, the playfield where its play puts it (`VideoLook.playfield`) and
 * (`VideoLook.shown`) each clip as it places itself at the time shown, with their pictures and
 * videos on `timing.clock` (see `VideoLook.clock`). Without a time line (the play is not loaded
 * yet) only the playfield is drawn.
 */
export function projectVideoLook(
  project: ProjectVideo,
  prefs: Pick<Prefs, 'export'>,
  timing?: VideoTiming,
): VideoLook {
  return {
    ...(project.timeline === null ? {} : { looks: clipLooks(project.timeline) }),
    theme: projectTheme(project, prefs),
    ...(timing === undefined
      ? {}
      : { clock: timing.clock, shown: timing.shown, playfield: timing.playfield }),
  };
}
