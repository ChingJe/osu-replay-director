/**
 * The edits of a time line, as data (`TimelineEdit`), and the pure function that applies one
 * (`applyEdit`): the interface only drags and selects, every rule of editing is here.
 *
 * Common rules of the edits that take a list of clips: each clip listed brings its linked partner
 * along, unless `alone` (the interface's Alt). A group row's unit is only a list of clips the
 * interface works out with `unitsOf`: the edits do not read `collapsed` and have no unit mode.
 *
 * This module fixes the edits' shape; `applyEdit` itself is not written yet.
 */

import type { VideoLayout } from '../../layout/layout.ts';
import type { LayoutRect } from '../../layout/resolution.ts';
import type {
  AudioClip,
  AudioGroup,
  AudioTrack,
  Curve,
  EditTimeline,
  FailClip,
  Transition,
  Vec2,
  VideoClip,
  VideoGroup,
  VideoTrack,
} from '../edit-timeline.ts';
import type { PlayFacts } from '../play-facts.ts';

/** A clip's transform property. */
export type TransformProperty = 'position' | 'scale' | 'rotation' | 'opacity' | 'crop';
/** A group's adjustment property: a video group's position, scale, rotation and opacity; an audio group's volume. */
export type GroupProperty = 'opacity' | 'position' | 'scale' | 'rotation' | 'volumeDb';

/**
 * What to do with a property's keyframes. `add` keys the value the property has at `at` (in the
 * keys' time); deleting the last key leaves its value as the property's `value`; a key moved onto
 * another of the same property's frame is refused.
 */
export type KeyframeAction =
  | { kind: 'add'; at: number }
  | { kind: 'remove'; key: string }
  | { kind: 'move'; key: string; at: number }
  | { kind: 'setValue'; key: string; value: unknown }
  | { kind: 'setCurve'; key: string; curve: Curve };

/** What to do with an audio clip's volume line (points in source time). */
export type VolumePointAction =
  | { kind: 'add'; at: number; db: number }
  | { kind: 'remove'; point: string }
  | { kind: 'move'; point: string; at: number; db: number };

/** `C` without its id, kind by kind. */
type WithoutId<C> = C extends unknown ? Omit<C, 'id'> : never;

/** A clip to add: a clip without its id (the edit gives it one). */
export type NewClip = WithoutId<VideoClip | AudioClip>;

/**
 * The fields of a clip the properties panel sets: its name, the track it follows, its in-point
 * (a slip: the content moves, the clip stays; the partner slips the same video time), an audio
 * clip's gain, fades and stems, a looping sound, a failure effect's style.
 */
export interface ClipPatch {
  name?: string | null;
  follows?: string | null;
  inPoint?: number;
  gainDb?: number;
  fadeInMs?: number;
  fadeOutMs?: number;
  stems?: { musicDb: number; hitsoundsDb: number; effectsDb: number };
  loop?: boolean;
  style?: FailClip['style'];
}

export type TimelineEdit =
  /** Move clips by `delta` ms; `toTrack` (one clip only) moves it to another track of its kind. */
  | { op: 'move'; clips: string[]; delta: number; toTrack?: string; alone: boolean }
  /**
   * Trim the `edge` of clips level with each other (within half a frame) to `to`: one clip, or the
   * members level with a unit's edge (`unitEdgeMembers`). `push`: a clip's own trim (pushes what
   * touches it); false on a group row (stops at the next clip).
   */
  | {
      op: 'trim';
      clips: string[];
      edge: 'start' | 'end';
      to: number;
      push: boolean;
      alone: boolean;
    }
  /** Split the clips at `at` (the razor splits the clip it hits). */
  | { op: 'split'; clips: string[]; at: number; alone: boolean }
  | { op: 'delete' | 'rippleDelete'; clips: string[]; alone: boolean }
  | { op: 'closeGap'; track: string; at: number }
  | { op: 'nudge'; clips: string[]; frames: -1 | 1; alone: boolean }
  | { op: 'setEnabled'; clips: string[]; enabled: boolean; alone: boolean }
  | { op: 'link'; video: string; audio: string }
  | { op: 'unlink'; clip: string }
  | { op: 'moveIntoSync'; clips: string[] }
  | { op: 'setTransition'; clip: string; transition: Transition }
  | { op: 'addTrack'; kind: 'video' | 'audio'; index: number; group: string | null }
  | { op: 'removeTrack'; track: string }
  /**
   * Move tracks in the track list: one track, or all of a group's (dragging the group row's grip,
   * in their order). `index`: the place in the list without those tracks; `group`: the group
   * dropped into (the group itself when it moves as a whole).
   */
  | { op: 'moveTracks'; tracks: string[]; index: number; group: string | null }
  | { op: 'group'; tracks: string[]; name: string }
  | { op: 'ungroup'; group: string }
  | { op: 'removeGroup'; group: string }
  | {
      op: 'setTrack';
      track: string;
      patch: Partial<
        Pick<
          VideoTrack & AudioTrack,
          'name' | 'locked' | 'hidden' | 'disabled' | 'muted' | 'volumeDb' | 'priority'
        >
      >;
    }
  | {
      op: 'setGroup';
      group: string;
      patch: Partial<
        Pick<
          VideoGroup & AudioGroup,
          'name' | 'collapsed' | 'locked' | 'hidden' | 'disabled' | 'muted' | 'priority'
        >
      >;
    }
  /** Set a group property at video time `at` (keyed when it has keys) or, `at` null, its value. */
  | {
      op: 'setGroupProperty';
      group: string;
      property: GroupProperty;
      at: number | null;
      value: unknown;
    }
  | { op: 'groupKeyframe'; group: string; property: GroupProperty; action: KeyframeAction }
  /** Add a clip (dragged in from the library, a sound file added). */
  | { op: 'addClip'; track: string; clip: NewClip }
  | { op: 'setClip'; clip: string; patch: ClipPatch; alone: boolean }
  /** Set a clip property at video time `at` (keyed when it has keys) or, `at` null, its value. */
  | {
      op: 'setProperty';
      clip: string;
      property: TransformProperty;
      at: number | null;
      value: unknown;
    }
  | { op: 'keyframe'; clip: string; property: TransformProperty; action: KeyframeAction }
  | { op: 'volumePoint'; clip: string; action: VolumePointAction }
  /**
   * Drag one or more clips on the monitor at video time `at`: moved by `delta` on screen
   * (reference pixels), or scaled by `factor` about `anchor`. Each clip changes its own position
   * and scale (keyed at `at` when keyed), through the inverse of its group's adjustment.
   */
  | {
      op: 'monitorDrag';
      clips: string[];
      at: number;
      drag: { kind: 'move'; delta: Vec2 } | { kind: 'scale'; factor: number; anchor: Vec2 };
    };

/** What an edit needs besides the time line and the layout. */
export interface EditContext {
  facts: PlayFacts;
  /** The project's frame length, ms: edits keep times on its grid. */
  frameMs: number;
  /** The files' lengths, ms, by hash (a file missing has none). */
  mediaLengths: ReadonlyMap<string, number>;
  /** The boxes drawn of clips whose `rect` is null (as `PlanInput.resolvedRects`). */
  resolvedRects: ReadonlyMap<string, LayoutRect>;
}

/**
 * An edit's outcome: the new time line, the undo step's label, what to select, and whether it is
 * a step of the undo history (false when only `collapsed` changed); or why it was refused (the
 * time line is then unchanged).
 */
export type EditResult =
  | { ok: true; timeline: EditTimeline; label: string; select?: string[]; history: boolean }
  | { ok: false; reason: string };

/**
 * Applies `edit` to `timeline`; never changes its arguments.
 *
 * Not written yet: it refuses every edit.
 *
 * @internal Not used by the application yet (only the edit time line and its tests call it).
 */
export function applyEdit(
  timeline: Readonly<EditTimeline>,
  layout: Readonly<VideoLayout>,
  edit: Readonly<TimelineEdit>,
  context: Readonly<EditContext>,
): EditResult {
  const scope = `${timeline.video.length} tracks, ${layout.elements.length} elements, ${context.frameMs} ms frames`;
  return { ok: false, reason: `Editing (${edit.op}) is not implemented yet (${scope})` };
}
