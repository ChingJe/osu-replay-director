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
import type { FailureStyle, HudBlend, PlayFacts } from './play-facts.ts';
import { buildFramePlan } from './plan/build.ts';
import { hudBlendOf } from './plan/hud.ts';
import { presenceAt } from './plan/presence.ts';
import { trackJoins } from './transition.ts';

export interface PlanInput {
  timeline: EditTimeline;
  facts: PlayFacts;
  /** The project's frame length, ms (`1000 / fps`): a transition under two frames is a cut. */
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
   * an element without a file.
   */
  elements: ReadonlyMap<string, { type: ElementType; asset: AssetRef | null }>;
  /**
   * The boxes actually drawn of clips whose `rect` is null (element id → box; gameplay clips under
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
 * fades' (not the transition's mix, the HUD's or a cover's factor, which are given apart).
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
 * A card at one moment: which card, its own time and length, and which of its own entrance and
 * exit play. A card with a transition on one side leaves that side to the transition (the
 * renderer draws it as at rest there) and keeps its own on a side with a cut or none.
 */
export interface CardTime {
  scene: SceneKind;
  /** ms into the card, held within `[inPoint, sceneDuration]` of its clip when the plan draws it outside the clip. */
  sceneTime: number;
  sceneDuration: number;
  edges: { entrance: boolean; exit: boolean };
}

/**
 * A layer of a frame; `track` is the index of its track in `video` (its position, not its place in
 * the draw order).
 */
export type Layer =
  /** A play at beatmap time `time`: everything but the HUD. `session`: the playback it reads (the clip's id; a crossfade's two clips are two). */
  | {
      kind: 'play';
      clipId: string;
      session: string;
      track: number;
      time: number;
      placement: Placement;
      /** A crossfade's right clip's opacity (multiplying `placement.opacity`); 1 otherwise. */
      mix: number;
      /** A fast-forward's ghost frames; null for none. */
      ghost: { step: number; speed: number } | null;
    }
  /** What a transition draws over its track's play (right after that track's play layer): a fade's black, a time skip's dimming and card. */
  | {
      kind: 'cover';
      track: number;
      placement: Placement;
      cover:
        | { kind: 'black'; opacity: number }
        | {
            kind: 'timeJump';
            dim: number;
            skippedFrom: number;
            skippedTo: number;
            progress: number;
          };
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
      sceneTime: number;
      sceneDuration: number;
      placement: Placement;
      /** A transition's factor on the card's opacity (multiplying `placement.opacity`); 1 without one. */
      mix: number;
      /**
       * How far the card's background has settled into the play's look in a crossfade into or out
       * of a play: 0 is the card's own blur and dimming, 1 no blur and the play's background dim.
       * Null when the card is not in such a crossfade.
       */
      settle: number | null;
      /** Whether the card's own entrance and exit play (see {@link CardTime}). */
      edges: CardTime['edges'];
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
       * Whose data it shows: `live`, a play layer's this frame (by index in `layers`) with the HUD's
       * blend; `result`, the play's result (on a card, or with no play). An element's final opacity
       * is `placement.opacity × data.hud.opacity`; `hud.opacity` already includes the fade's black
       * and the time jump's dim, for followers of every type.
       */
      data: { kind: 'live'; play: number; hud: HudBlend } | { kind: 'result' };
      /** When the track it follows shows a card: the card's time and length (for its fade in and out). */
      card: CardTime | null;
    };

/**
 * The plan of the frame at `time` (a subframe's time with motion blur); `frameTime` is the whole
 * frame's, which picks each track's clip, so that no frame's subframes straddle a cut. A subframe
 * a little outside its clip (or its transition's window) reads the clip's play and keyframes
 * beyond its ends, held at the play's edges; a window's progress is held at 0–1.
 */
export function framePlanAt(
  input: Readonly<PlanInput>,
  time: number,
  frameTime: number,
): FramePlan {
  return buildFramePlan(input, time, frameTime);
}

/**
 * How the HUD shows on video track `track` (an index in `video`) at video time `t`: its opacity
 * and the numbers' carry from the previous clip. The plan's element layers use it (`data.hud`); it
 * is separate so that a caller that needs only the HUD (the preview's overlay) does not build a
 * whole plan. It looks at the track's clips only (whether the track is hidden or disabled is the
 * caller's matter); where the track plays nothing (a card, a failure effect, empty time) the HUD
 * is not shown: opacity 0. Throws a `RangeError` for a track that does not exist.
 *
 * @internal Not used by the application yet (only the edit time line and its tests call it).
 */
export function hudBlendAt(
  timeline: Readonly<EditTimeline>,
  track: number,
  t: number,
  context: Readonly<{ facts: PlayFacts; frameMs: number }>,
): HudBlend {
  const videoTrack = timeline.video[track];
  if (videoTrack === undefined) throw new RangeError(`No video track ${track}`);
  const joins = trackJoins(videoTrack, timeline.clockRate, context.frameMs);
  const presence = presenceAt(videoTrack, joins, timeline.clockRate, t);
  return hudBlendOf(presence, timeline.hudContinuity, t, context.facts.play);
}
