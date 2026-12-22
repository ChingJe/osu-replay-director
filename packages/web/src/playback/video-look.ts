/**
 * How a project's video looks, as the preview draws it and an export of it renders it: the looks
 * of the clips of its time line, each with its own theme.
 */

import type { SceneLooks } from '@ord/core';
import { lookKey, skinEnvironmentsOf } from '@ord/core/edit';
import type { BackgroundClip, EditTimeline, PlayfieldLook, SkinEnvironment } from '@ord/core/edit';
import { currentStyles } from '../render/pack/installed-packs.ts';
import type {
  StackedLook,
  ElementsShown,
  Moment,
  PlayfieldAt,
  SkinAt,
  SkinSource,
  VideoLook,
} from '../render/types.ts';

/** The look of each kind of card: a project's look for new cards, a layout preset's `scenes` part. */
export type ProjectScenes = SceneLooks;

/** What of a project decides how its video looks. */
export interface ProjectVideo {
  /** The time line; null before the play is loaded (the failure effect is then the default). */
  readonly timeline: EditTimeline | null;
}

/**
 * Whether `before` and `after` draw the same video: the same parts (as the studio's history keeps
 * them, a part not changed is the same object). A change of the thumbnail alone draws nothing
 * of the video again.
 */
export function sameVideo(before: ProjectVideo, after: ProjectVideo): boolean {
  return before.timeline === after.timeline;
}

/** What the player's renderer reads of the time line: the moment a frame shows, and what is drawn then. */
export interface VideoTiming {
  /** `failing`: how far the failure effect is (0–1); null or absent while it does not show. */
  readonly clock: (time: number, failing?: number | null) => Moment | null;
  readonly shown: ElementsShown;
  readonly playfield: PlayfieldAt;
  readonly skinAt: SkinAt;
  /** Null before the play is loaded. */
  readonly play: (moment: Moment | null) => DrawnPlay | null;
}

/** How the video draws the play at a moment, and the background behind it. */
export interface DrawnPlay {
  readonly look: Readonly<PlayfieldLook>;
  readonly background: Readonly<Pick<BackgroundClip, 'dim' | 'blur'>>;
}

/**
 * The distinct looks of the element clips of `timeline` on each track, bottom track first: what
 * the player's HUD makes a part of. A look is `below` when its track is under the playfield's.
 */
export function clipLooks(
  timeline: Readonly<Pick<EditTimeline, 'video' | 'audio'>>,
): StackedLook[] {
  // The environment each skin element draws with: the one `skinEnvironmentsOf` counts for it.
  const { of: environmentOf } = skinEnvironmentsOf(timeline, currentStyles());
  const playfieldAt = timeline.video.findIndex((track) =>
    track.clips.some((clip) => clip.kind === 'playfield'),
  );
  const looks = new Map<string, StackedLook>();
  timeline.video.forEach((track, index) => {
    for (const clip of track.clips) {
      if (clip.kind !== 'element') continue;
      const look = lookKey(clip);
      const key = `${look}@${index}`;
      if (looks.has(key)) continue;
      const environment = environmentOf(clip);
      looks.set(key, {
        key,
        look,
        track: index,
        type: clip.type,
        styleId: clip.styleId,
        options: clip.options,
        theme: clip.theme,
        ...(clip.player === undefined ? {} : { player: clip.player }),
        ...(clip.rows === undefined ? {} : { rows: clip.rows }),
        ...(clip.skinId === undefined ? {} : { skinId: clip.skinId }),
        ...(environment === null ? {} : { environment }),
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
  timing?: VideoTiming,
  skinOf?: (environment: SkinEnvironment) => SkinSource | null,
): VideoLook {
  return {
    ...(skinOf === undefined ? {} : { skinOf }),
    ...(project.timeline === null ? {} : { looks: clipLooks(project.timeline) }),
    ...(timing === undefined
      ? {}
      : {
          clock: timing.clock,
          shown: timing.shown,
          playfield: timing.playfield,
          skinAt: timing.skinAt,
        }),
  };
}
