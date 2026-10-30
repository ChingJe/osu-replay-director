/**
 * How a project's video looks, as the preview draws it and an export of it renders it: the
 * project's layout (with the HUD hidden while the player hides it, so that the video shows what
 * the preview does), its theme (the classic theme with the export settings' accent when it has
 * none of its own), its scenes (the failure card following the failure effect unless one was
 * chosen) and its time line's element spans.
 */

import { DEFAULT_PROGRAM_SETTINGS, builtinSceneLooks, classicThemeWithAccent } from '@ord/core';
import type { ComponentTheme, SceneChoice, SceneKind, Timeline, VideoLayout } from '@ord/core';
import type { Prefs } from '../prefs.ts';
import type { ElementClock, VideoLook } from '../render/types.ts';

/**
 * Each scene's style and options; the failure card's is null while it follows the failure
 * effect (the effect's own card: the FAILED card after the classic effect, the partial result
 * after the freeze), until a card is chosen for it.
 */
export type ProjectScenes = Omit<Record<SceneKind, SceneChoice>, 'failCard'> & {
  failCard: SceneChoice | null;
};

/** What of a project decides how its video looks. */
export interface ProjectVideo {
  readonly layout: VideoLayout;
  readonly theme: ComponentTheme | null;
  readonly scenes: Readonly<ProjectScenes>;
  readonly timeline: Timeline;
}

/**
 * Whether `before` and `after` draw the same video: the same parts (as the studio's history keeps
 * them, a part not changed is the same object). A change of the thumbnail alone draws nothing
 * of the video again.
 */
export function sameVideo(before: ProjectVideo, after: ProjectVideo): boolean {
  return (
    before.layout === after.layout &&
    before.theme === after.theme &&
    before.scenes === after.scenes &&
    before.timeline === after.timeline
  );
}

/**
 * The scenes `project` draws: its own, with the failure card of its time line's failure effect
 * when the card follows the effect.
 */
export function projectScenes(
  project: Pick<ProjectVideo, 'scenes' | 'timeline'>,
): Record<SceneKind, SceneChoice> {
  const { failCard, ...rest } = project.scenes;
  if (failCard !== null) return { ...rest, failCard };
  const fail = project.timeline.clips.find((clip) => clip.kind === 'fail');
  const style = fail?.kind === 'fail' ? fail.style : DEFAULT_PROGRAM_SETTINGS.failure.style;
  const card = builtinSceneLooks({ align: 'center' }, style).failCard;
  return { ...rest, failCard: { styleId: card.styleId, options: card.options } };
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

/**
 * The look the preview draws for `project`, its pictures and videos on `clock` when given (see
 * `VideoLook.clock`).
 */
export function projectVideoLook(
  project: ProjectVideo,
  prefs: Pick<Prefs, 'export'>,
  clock?: ElementClock,
): VideoLook {
  return {
    layout: project.layout,
    theme: projectTheme(project, prefs),
    spans: project.timeline,
    ...(clock === undefined ? {} : { clock }),
  };
}
