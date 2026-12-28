/**
 * What a new project's media are placed with, read from the project itself, and the beatmap's
 * storyboard and video put in a project that is new. The studio and an export job without a saved project
 * (the command line's) both start a project with these, so both start from the same project.
 */

import { SCENE_KINDS } from '@ord/core';
import type { AssetInfo, AssetRef, FrameShape, SceneChoice, SceneKind } from '@ord/core';
import {
  BEATMAP_VIDEO_TRACK,
  applyEdit,
  beatmapVideoSpan,
  behindField,
  DEFAULT_BACKGROUNDS,
  elementClipFile,
  frameOfTimeline,
  isBeatmapVideoTrack,
  newCardLooksOf,
  playfieldClipsOf,
  projectMediaAvailable,
  shapeOf,
  timelineRulesOf,
} from '@ord/core/edit';
import type { EditContext, EditTimeline, ProjectMediaParams, TimelineRules } from '@ord/core/edit';
import { MEDIA_FULL, withMedia } from './media-list.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { cardBehindOf } from './project.ts';
import type { StudioProject } from './project.ts';

/**
 * What placing media takes from a project and the settings (see the studio's
 * `projectMediaParams`), with the rules a card or failure effect the project lacks is read back
 * with.
 */
export function projectMediaParamsOf(
  project: Pick<StudioProject, 'timeline' | 'scenes'>,
  rulesBase: Readonly<TimelineRules>,
  failed: boolean,
  prefs: Prefs,
): ProjectMediaParams {
  const { timeline } = project;
  return {
    rules: timelineRulesOf(timeline, rulesBase, failed),
    cards: withBehind(newCardLooksOf(timeline, project.scenes), shapeOf(timeline)),
    gameplayBackground: {
      ...DEFAULT_BACKGROUNDS.gameplay,
      dim: prefs.playback.backgroundDim / 100,
    },
  };
}

function withBehind(
  looks: Readonly<Record<SceneKind, SceneChoice>>,
  shape: FrameShape,
): Record<SceneKind, SceneChoice> {
  const made = { ...looks };
  for (const kind of SCENE_KINDS) {
    if (made[kind].behind !== undefined) continue;
    made[kind] = { ...made[kind], ...behindField(cardBehindOf(kind, made[kind], shape)) };
  }
  return made;
}

/**
 * What `timelineWithStoryboard` reads: the new project, the settings and the edit context, whose
 * play facts say what the beatmap's storyboard holds.
 */
export interface StoryboardStart {
  readonly project: Pick<StudioProject, 'timeline' | 'scenes'>;
  readonly prefs: Prefs;
  /** The time line rules a card or failure effect the project lacks is read back with (the studio's `rulesBaseOf`). */
  readonly rulesBase: Readonly<TimelineRules>;
  readonly context: EditContext;
}

/**
 * The new project's time line with the storyboard clips put in, and the edit's name; null when the
 * setting is off, the beatmap has no storyboard to draw or play or the clips do not fit. A clip of
 * the part behind the objects and one of the part in front of them, each when the beatmap has it,
 * and a sound clip of its samples when it has any, placed as Media places them: linked, the front
 * one right above the play, the sound on a track of its own. An export job's new project and the
 * studio's take the same clips from here.
 */
export function timelineWithStoryboard(
  start: StoryboardStart,
): { timeline: EditTimeline; label: string } | null {
  const { project, prefs, context } = start;
  if (
    !prefs.playback.beatmapStoryboard ||
    !projectMediaAvailable('storyboard', context.facts.first)
  ) {
    return null;
  }
  const starts = playfieldClipsOf(project.timeline).map(({ start: at }) => at);
  const at = starts.length === 0 ? 0 : Math.min(...starts);
  const placed = applyEdit(
    project.timeline,
    {
      op: 'placeMedia',
      item: { kind: 'project', item: 'storyboard' },
      at,
      track: null,
      params: projectMediaParamsOf(
        project,
        start.rulesBase,
        context.facts.first.play.failTime !== null,
        prefs,
      ),
    },
    context,
  );
  return placed.ok ? { timeline: placed.timeline, label: placed.label } : null;
}

/** What `timelineWithVideo` reads: the project's time line and media list, the imported video and how it lies. */
export interface VideoStart {
  readonly timeline: Readonly<EditTimeline>;
  readonly media: readonly AssetRef[];
  /** The beatmap's video as the library holds it. */
  readonly asset: Pick<AssetInfo, 'sha256' | 'type' | 'name'>;
  /** Beatmap time of the video's first frame, ms. */
  readonly offsetMs: number;
  /** How long the video plays, ms. */
  readonly lengthMs: number;
  readonly params: ProjectMediaParams;
  readonly context: EditContext;
}

/** How putting the beatmap's video on a time line came out. */
export type VideoPlacing =
  | {
      readonly status: 'placed';
      readonly timeline: EditTimeline;
      readonly media: AssetRef[];
      readonly label: string;
      /** The clips the edit made (what the studio selects when asked to). */
      readonly select: readonly string[];
    }
  /** A clip of this file is on the beatmap video track already. */
  | { readonly status: 'already' }
  | { readonly status: 'failed'; readonly problem: string };

/** Whether a clip of the library file `sha256` is on a beatmap video track of `timeline`. */
function hasVideoClip(
  timeline: Readonly<EditTimeline>,
  sha256: string,
  context: EditContext,
): boolean {
  return timeline.video.some(
    (track) =>
      isBeatmapVideoTrack(track) &&
      track.clips.some(
        (clip) => clip.kind === 'element' && elementClipFile(clip, context.styles) === sha256,
      ),
  );
}

/**
 * The time line with the beatmap's video put on it, and the media list with its file: a clip of
 * the whole frame (covering it, dimmed as the background under the gameplay is) on the beatmap
 * video track, which starts where the first play clip puts the video's first frame, with no
 * sound. The studio's new project, Media > Project and an export job without a saved project all
 * place it with this. Nothing is put when a clip of the file is there already, or when the video
 * lies outside the play.
 */
export function timelineWithVideo(start: VideoStart): VideoPlacing {
  const { timeline, asset, context } = start;
  if (hasVideoClip(timeline, asset.sha256, context)) return { status: 'already' };
  const { frameMs } = context;
  const span = beatmapVideoSpan(timeline, {
    offsetMs: start.offsetMs,
    lengthMs: Math.round(start.lengthMs / frameMs) * frameMs,
  });
  if (span === null) return { status: 'failed', problem: 'it does not overlap the play' };
  const ref = { sha256: asset.sha256, type: asset.type, name: asset.name };
  const media = withMedia(start.media, [ref]);
  if (media === null) return { status: 'failed', problem: MEDIA_FULL };
  const frame = frameOfTimeline(timeline);
  const placed = applyEdit(
    timeline,
    {
      op: 'placeMedia',
      item: {
        kind: 'video',
        asset: ref,
        rect: { width: frame.width, height: frame.height, x: 0, y: 0 },
        options: { fit: 'cover', dim: Math.round(start.params.gameplayBackground.dim * 100) },
        name: BEATMAP_VIDEO_TRACK,
        inPoint: span.inPoint,
        speed: span.speed,
        duration: span.duration,
        sounds: [],
        track: 'beatmapVideo',
      },
      at: span.start,
      track: null,
      params: start.params,
    },
    context,
  );
  if (!placed.ok) return { status: 'failed', problem: placed.reason };
  return {
    status: 'placed',
    timeline: placed.timeline,
    media,
    label: placed.label,
    select: placed.select ?? [],
  };
}
