/**
 * What one frame of the video draws (`FramePlan`): its layers back to front, each with where and
 * how it is placed. A pure function of the time line and the play facts, shared by the preview and
 * the export, so the two draw the same. The renderer composites the plan; it decides nothing.
 */

import type { AssetRef } from '../asset-refs.ts';
import type { LayoutRect } from '../layout/resolution.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { ElementType } from '../styles/element-types.ts';
import type { Crop, EditTimeline, Vec2 } from './edit-timeline.ts';
import type { FailureStyle, PlayFacts } from './play-facts.ts';
import { buildFramePlan } from './plan/build.ts';

export interface PlanInput {
  timeline: EditTimeline;
  facts: PlayFacts;
  /** The project's frame length, ms (`1000 / fps`). */
  frameMs: number;
  /** True for the preview: hidden tracks and groups are left out (the export draws them). */
  preview: boolean;
  /**
   * Missing files: asset hash → file name. Given by the caller (the preview: the asset library;
   * the export: the check before the job starts); the plan itself never touches files.
   */
  offline: ReadonlyMap<string, string>;
  /**
   * The elements of the layout that element clips refer to (element id → its type and file),
   * given by the caller from `look.layout` and the look's files. The plan needs the type to know
   * which clips have a file clock (`clock` is null for the other types) and the file to look up
   * `offline` by its hash; the time line itself holds only the element's id. `asset` is null for
   * an element without a file. `loop` says whether a file element goes on from its start past its
   * end (absent: it holds its last frame); a transition that reaches past a clip's trimmed range
   * shows the clip's first or last frame unless it loops.
   */
  elements: ReadonlyMap<string, { type: ElementType; asset: AssetRef | null; loop?: boolean }>;
  /**
   * The boxes actually drawn of clips whose `rect` is null (element id → box; playfield clips under
   * `playfield`; cards and failure effects always fill the frame), worked out once by the caller
   * from the layout and the skin when the job (or the preview's session) starts. Only the pivots
   * of group adjustments need them, so without adjustments it can be empty.
   */
  resolvedRects: ReadonlyMap<string, LayoutRect>;
  /**
   * The span being exported and the fade to black at its two ends (`ExportJob.output.range`);
   * null for the whole video and for the preview, which fade nothing at their ends.
   */
  range: { start: number; end: number; fadeMs: number } | null;
}

export interface FramePlan {
  /** Back to front, in the draw order (`drawOrder`). */
  layers: Layer[];
  /**
   * How much black goes over the finished picture, 0 (none) to 1 (all black): the fade at the ends
   * of an exported range (see {@link PlanInput.range}), drawn after every layer.
   */
  fadeToBlack: number;
  /** The video's length, ms (`timelineEnd`): the end of the last enabled clip on an enabled track, audio included. */
  durationMs: number;
}

/**
 * Where a layer is drawn: the clip's own transform (rect, position, scale, rotation, crop) and its
 * group's similarity, applied after it. `opacity` is the clip's own times its group's and its
 * fades'.
 */
export interface Placement {
  rect: LayoutRect | null;
  position: Vec2;
  scale: number;
  rotation: number;
  opacity: number;
  crop: Crop;
  /**
   * The group's similarity, with `pivot` this frame's (`groupPivot`). Null when the clip is in no
   * group or its group's position, scale and rotation are at their defaults: the layer is then
   * drawn exactly as outside any group.
   */
  group: {
    pivot: Vec2;
    position: Vec2;
    scale: number;
    /** Degrees, positive clockwise with y pointing down (a point `q` goes to `pivot + position + scale × R(rotation) × (q − pivot)`). */
    rotation: number;
  } | null;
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
  | { kind: 'cover'; track: number; black: number };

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
    }
  /** A play at beatmap time `time`: everything but the HUD. `session`: the playback it reads (see `replaySession`). */
  | {
      kind: 'play';
      clipId: string;
      session: string;
      track: number;
      time: number;
      placement: Placement;
    }
  | {
      kind: 'fail';
      clipId: string;
      track: number;
      style: FailureStyle;
      progress: number;
      placement: Placement;
    }
  | {
      kind: 'scene';
      clipId: string;
      track: number;
      scene: SceneKind;
      /** ms into the card, held within `[inPoint, sceneDuration]` of its clip when the plan draws it outside the clip. */
      sceneTime: number;
      sceneDuration: number;
      placement: Placement;
    }
  | {
      kind: 'element';
      clipId: string;
      track: number;
      elementId: string;
      placement: Placement;
      /** A picture's animation or a video's file time, ms: `media.inPoint + (t − clip start)`; null for other types. */
      clock: number | null;
      /** The file's name when it is missing (a "Media offline" placeholder is drawn instead); null otherwise. */
      offline: { fileName: string } | null;
      /**
       * Whose data it shows: `replay`, the playback `session` at beatmap `time` (the clip's own
       * range; the same as a play layer's of that session at the same video time); `result`, the
       * play's result (on a card, or reading no replay).
       */
      data: { kind: 'replay'; time: number; session: string } | { kind: 'result' };
    };

/**
 * The layers of clips among `layers`, back to front: the two sides of a dissolve are two layers
 * (`from` first); covers are left out.
 */
export function clipLayers(layers: readonly Layer[]): ClipLayer[] {
  const clips: ClipLayer[] = [];
  for (const layer of layers) {
    if (layer.kind === 'dissolve') clips.push(layer.from, layer.to);
    else if (layer.kind !== 'cover') clips.push(layer);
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
