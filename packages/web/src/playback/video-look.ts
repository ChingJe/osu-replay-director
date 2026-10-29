/**
 * How a project's video looks, as the preview draws it and an export of it renders it: the
 * project's layout (with the HUD hidden while the player hides it, so that the video shows what
 * the preview does), its theme (the classic theme with the export settings' accent when it has
 * none of its own), its scenes and its time line's element spans.
 */

import { classicThemeWithAccent } from '@ord/core';
import type { ComponentTheme, SceneChoice, SceneKind, Timeline, VideoLayout } from '@ord/core';
import type { Prefs } from '../prefs.ts';
import type { VideoLook } from '../render/types.ts';

/** What of a project decides how its video looks. */
export interface ProjectVideo {
  readonly layout: VideoLayout;
  readonly theme: ComponentTheme | null;
  /** Each scene's style and options. */
  readonly scenes: Readonly<Record<SceneKind, SceneChoice>>;
  readonly timeline: Timeline;
}

/** `layout` with every element but the playfield hidden when `hudHidden` (the player's H). */
export function shownLayout(layout: Readonly<VideoLayout>, hudHidden: boolean): VideoLayout {
  if (!hudHidden) return layout;
  return {
    elements: layout.elements.map((element) => ({
      ...element,
      visible: element.type === 'playfield' && element.visible,
    })),
  };
}

/** The theme of `project`: its own, or the classic theme with the export settings' accent. */
export function projectTheme(
  project: Pick<ProjectVideo, 'theme'>,
  prefs: Pick<Prefs, 'export'>,
): ComponentTheme {
  return project.theme ?? classicThemeWithAccent(prefs.export.scenes.accent);
}

/** The look the preview draws for `project`. */
export function projectVideoLook(
  project: ProjectVideo,
  prefs: Pick<Prefs, 'export'>,
  hudHidden = false,
): VideoLook {
  return {
    layout: shownLayout(project.layout, hudHidden),
    theme: projectTheme(project, prefs),
    spans: project.timeline,
  };
}
