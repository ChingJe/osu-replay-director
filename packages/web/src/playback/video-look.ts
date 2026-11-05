/**
 * How a project's video looks, as the preview draws it and an export of it renders it: the
 * project's layout (with the HUD hidden while the player hides it, so that the video shows what
 * the preview does), its theme (the classic theme with the export settings' accent when it has
 * none of its own) and its scenes (the failure card following the failure effect unless one was
 * chosen).
 */

import { builtinSceneLooks, classicThemeWithAccent } from '@ord/core';
import type { ComponentTheme, SceneChoice, SceneKind, VideoLayout } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import type { Prefs } from '../prefs.ts';
import type { ElementClock, ElementsShown, VideoLook } from '../render/types.ts';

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
    before.layout === after.layout &&
    before.theme === after.theme &&
    before.scenes === after.scenes &&
    before.timeline === after.timeline
  );
}

/** The style of the failure effect of `timeline`; the freeze when it has none. */
function failureStyle(timeline: EditTimeline | null): 'classic' | 'freeze' {
  for (const track of timeline?.video ?? []) {
    for (const clip of track.clips) if (clip.kind === 'fail') return clip.style;
  }
  return 'freeze';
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
  const card = builtinSceneLooks({ align: 'center' }, failureStyle(project.timeline)).failCard;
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

/** What the player's renderer reads of the time line: the element clock and what each element shows. */
export interface VideoTiming {
  readonly clock: ElementClock;
  readonly shown: ElementsShown;
}

/**
 * `layout` with the playfield where the time line's first play puts it, when that clip has a box
 * of its own: the time line, not the layout, says where the playfield is drawn (the layout's
 * place is only the default of a new clip). The same layout when there is no such clip.
 */
function playfieldAtClip(
  layout: Readonly<VideoLayout>,
  timeline: EditTimeline | null,
): Readonly<VideoLayout> {
  let rect = null;
  for (const track of timeline?.video ?? []) {
    for (const clip of track.clips) {
      if (clip.kind === 'gameplay' && !clip.disabled && rect === null) rect = clip.transform.rect;
    }
  }
  if (rect === null) return layout;
  const box = rect;
  return {
    elements: layout.elements.map((element) =>
      element.type === 'playfield' ? { ...element, rect: { ...box } } : element,
    ),
  };
}

/**
 * The look the preview draws for `project`, as the time line has it when `timing` is given: the
 * playfield where its play is, and (`VideoLook.shown`) each element as its clips place it at the
 * time shown, with their pictures and videos on `timing.clock` (see `VideoLook.clock`). Without
 * `timing` the layout alone says which elements show where.
 */
export function projectVideoLook(
  project: ProjectVideo,
  prefs: Pick<Prefs, 'export'>,
  timing?: VideoTiming,
): VideoLook {
  return {
    layout:
      timing === undefined ? project.layout : playfieldAtClip(project.layout, project.timeline),
    theme: projectTheme(project, prefs),
    ...(timing === undefined ? {} : { clock: timing.clock, shown: timing.shown }),
  };
}
