/**
 * What one frame of the video draws (`FramePlan`): its layers back to front, each with where and
 * how it is placed. A pure function of the time line and the play facts, shared by the preview and
 * the export, so the two draw the same. The renderer composites the plan; it decides nothing.
 */

import type { StyleRegistry } from '../styles/registry.ts';
import type { Anchor, LayoutRect } from '../styles/reference-frame.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { OwnValues } from './clip-look.ts';
import type {
  Crop,
  EditTimeline,
  ElementClipType,
  OtherPlay,
  PlayfieldLook,
  StoryboardFrameChoice,
  Vec2,
} from './edit-timeline.ts';
import type { StoryboardPart } from '../storyboard/parts.ts';
import type { PlaysFacts } from './plays.ts';
import { buildFramePlan } from './plan/build.ts';

export interface PlanInput {
  timeline: EditTimeline;
  facts: PlaysFacts;
  /** The project's frame length, ms (`1000 / fps`). */
  frameMs: number;
  /**
   * Missing files: asset hash → file name. Given by the caller (the preview: the asset library;
   * the export: the check before the job starts); the plan itself never touches files.
   */
  offline: ReadonlyMap<string, string>;
  /** The styles the clips are drawn in, to tell which have a file; the application's own when absent. */
  styles?: StyleRegistry;
  /**
   * The boxes actually drawn of clips whose `rect` is null (an element clip's look key →
   * box; playfield clips under `playfield`; cards and failure effects always fill the frame),
   * worked out once by the caller from the clips' styles and the skin when the job (or the
   * preview's session) starts.
   */
  resolvedRects: ReadonlyMap<string, LayoutRect>;
}

export interface FramePlan {
  /** Back to front: the track order, the last track in front. */
  layers: Layer[];
  /** The video's length, ms (`timelineEnd`): the end of the last enabled clip on an enabled track, audio included. */
  durationMs: number;
}

/**
 * Where a layer is drawn: the clip's own transform (rect, position, scale, rotation, crop).
 * `opacity` is the clip's own times its fades'.
 */
export interface Placement {
  rect: LayoutRect | null;
  position: Vec2;
  scale: number;
  rotation: number;
  opacity: number;
  crop: Crop;
}

/**
 * A layer of a frame; `track` is the index of its track in `video` (its position, not its place in
 * the draw order). A clip's layers carry any Cross Dissolve at its start or end in
 * `placement.opacity`, as they do the clip's fades.
 */
export type Layer =
  | ClipLayer
  /**
   * A Cross Dissolve on a join of the track: both clips drawn as for their own layers (the one
   * before the cut past its end, the one after before its start, as far as their source goes: the
   * plan holds the frame there), mixed by `amount` (0 all `from`, 1 all `to`) and laid over what
   * is under the track.
   */
  | { kind: 'dissolve'; track: number; from: ClipLayer; to: ClipLayer; amount: number }
  /**
   * A Dip to Black: the whole frame's black (`black`, 0–1) over this track's layer and every
   * layer drawn before it, so the tracks above it are not covered.
   */
  | { kind: 'cover'; track: number; black: number }
  /**
   * Blurs (`blur`, reference pixels) and then darkens (`dim`, 0–1) every layer before this one;
   * left out when both are 0.
   */
  | { kind: 'behind'; track: number; dim: number; blur: number };

/** How a background's picture is enlarged and then moved within its clip's box. */
export interface PictureShift {
  /** To the right and down, as shares of the box's width and height. */
  x: number;
  y: number;
  zoom: number;
}

/** A layer of one clip. */
export type ClipLayer =
  /** The beatmap's background picture covering the frame: how dark and how blurred (reference pixels), and the colour drawn without one. */
  | {
      kind: 'background';
      clipId: string;
      track: number;
      placement: Placement;
      dim: number;
      blur: number;
      colour: string | null;
      /** Of a background that follows the cursor; absent: the picture only covers the box. */
      follow?: PictureShift;
    }
  /** The beatmap's storyboard at beatmap time `time` (ms; not held within the replay), dimmed and framed as the clip says. */
  | {
      kind: 'storyboard';
      clipId: string;
      track: number;
      placement: Placement;
      time: number;
      dim: number;
      frame: StoryboardFrameChoice;
      /** The part drawn, as the clip says it; absent: the part behind the objects. */
      part?: StoryboardPart;
      /** The skin its pictures are looked up in first, for a clip that keeps one (`UseSkinSprites`). */
      skin?: { skinId: string; ignoreBeatmapSkin: boolean };
    }
  /** A play at beatmap time `time`: everything but the HUD. `session`: the playback it reads (see `replaySession`). */
  | {
      kind: 'play';
      clipId: string;
      session: string;
      /** The play it draws, one of `EditTimeline.others`; absent: the first. */
      play?: OtherPlay;
      track: number;
      time: number;
      /** How the clip draws the play (its skin, its cursor, its 300s). */
      look: PlayfieldLook;
      placement: Placement;
    }
  | {
      kind: 'fail';
      clipId: string;
      /** The play it draws, one of `EditTimeline.others`; absent: the first. */
      play?: OtherPlay;
      track: number;
      progress: number;
      placement: Placement;
    }
  | {
      kind: 'scene';
      clipId: string;
      track: number;
      scene: SceneKind;
      /** The key of the card's look (`lookKey`): cards of one look are drawn by one view. */
      look: string;
      /** ms into the card, held within `[inPoint, sceneDuration]` of its clip when the plan draws it outside the clip. */
      sceneTime: number;
      sceneDuration: number;
      /** The length the card is timed by (`cardTimedLength`) when it is not `sceneDuration`. */
      timedLength?: number;
      placement: Placement;
      /** The clip's own values, the framing of its pictures with them (its look leaves that out); absent: none. */
      own?: OwnValues;
      /** The play as it stands at a time, in place of its result; absent: the result. */
      data?: ReplayData;
      /** The plays of a card of two, as a comparison's; absent on a card of one. */
      sides?: readonly [SideData, SideData];
      /** It shows the result before the play is over, and says so; absent: it does not. */
      finalTag?: true;
    }
  | {
      kind: 'element';
      clipId: string;
      /** The play whose data it shows, one of `EditTimeline.others`; absent: the first. */
      play?: OtherPlay;
      track: number;
      /** What it draws, and how: the clip's type, the key of its look (`lookKey`) and its anchor. */
      type: ElementClipType;
      look: string;
      /** As a card's. */
      own?: OwnValues;
      anchor: Anchor;
      placement: Placement;
      /**
       * The time of what moves in it, ms: a picture's or video's own file time, `media.inPoint +
       * (t − clip start) × media.speed`; the clip's own time for the pictures any other type shows.
       */
      clock: number;
      /** The file's name when it is missing (a "Media offline" placeholder is drawn instead); null otherwise. */
      offline: { fileName: string } | null;
      /**
       * Whose data it shows: `replay`, the playback `session` at beatmap `time` (the clip's own
       * range; the same as a play layer's of that session at the same video time); `result`, the
       * play's result (on a card, or reading no replay).
       */
      data: ReplayData | { kind: 'result' };
      /**
       * A comparison's plays, left then right (above and below in a vertical video), each as
       * `data` has one; absent on every other element.
       */
      sides?: readonly [SideData, SideData];
    };

/** One side of a comparison or of a card of two plays: a play at a time, or its result. */
export type SideData =
  | (ReplayData & {
      /** As `time`, going on past the end of the play, where `time` stays: a glide comes to its end. */
      glideTime: number;
    })
  | { kind: 'result'; play?: OtherPlay };

/** The playback `session` at beatmap `time`. */
export interface ReplayData {
  kind: 'replay';
  time: number;
  /** An element's, past the end of its play: as `time`, which stays there, going on. */
  glideTime?: number;
  session: string;
  /** The play it is a playback of, one of `EditTimeline.others`; absent: the first. */
  play?: OtherPlay;
}

/**
 * The layers of clips among `layers`, back to front: the two sides of a dissolve are two layers
 * (`from` first); covers and what a card does to the picture
 * under it are left out.
 */
export function clipLayers(layers: readonly Layer[]): ClipLayer[] {
  const clips: ClipLayer[] = [];
  for (const layer of layers) {
    if (layer.kind === 'dissolve') clips.push(layer.from, layer.to);
    else if (layer.kind !== 'cover' && layer.kind !== 'behind') clips.push(layer);
  }
  return clips;
}

/**
 * The plan of the frame at `time` (a subframe's time with motion blur); `frameTime` is the whole
 * frame's, which picks each track's clip, so that no frame's subframes straddle a cut. A subframe
 * a little outside its clip reads the clip's play and keyframes beyond its ends, held at the
 * play's edges.
 */
export function framePlanAt(
  input: Readonly<PlanInput>,
  time: number,
  frameTime: number,
): FramePlan {
  return buildFramePlan(input, time, frameTime);
}
