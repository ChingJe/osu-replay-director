/**
 * The edit time line: the one time line of a project and of an export job, as in a video editor.
 * Video tracks and audio tracks (which can be put in groups, folders of adjacent tracks of one
 * kind), each a row of clips, and links between a video clip and an audio clip that move, trim,
 * split and delete together.
 *
 * Every time is in milliseconds (a double). **Video time** counts from the video's first frame;
 * **beatmap time** is that of the `.osu` file and the song. A gameplay clip plays the beatmap range
 * `[inPoint, outPoint)` at the play's clock rate, so it lasts `(outPoint − inPoint) / clockRate`.
 *
 * The types below are the format: `checkEditTimeline` accepts exactly them (no field filled in,
 * none clamped), and every later step (the frame plan, the audio schedule, the edit operations)
 * reads them as documented here.
 */

import type { AssetRef } from '../asset-refs.ts';
import type { LayoutRect } from '../layout/resolution.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { FailureStyle, FastForwardSpeed, HudContinuity } from './play-facts.ts';

/**
 * The form of every id of a time line: groups, tracks, clips, links, keyframes and volume points.
 * Groups, tracks, clips and links share one name space (no two of them have the same id);
 * keyframes are unique within their property, volume points within their clip.
 */
export const TRACK_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
/** The longest id `TRACK_ID` takes. */
export const TRACK_ID_LENGTH = 32;

export interface EditTimeline {
  /**
   * The play's clock rate (DT 1.5…): a gameplay clip lasts its beatmap range divided by it. It
   * equals the play facts' rate; when they differ, `fitTimelineToPlay` makes it so.
   */
  clockRate: number;
  /**
   * The video tracks by position, bottom to top: index 0 is the bottom one (V1 in the interface).
   * Without draw priorities, the position is the draw order: a track higher up draws in front
   * (see `drawOrder`).
   */
  video: VideoTrack[];
  /** The audio tracks, top to bottom (A1 first). Their order does not change the mix. */
  audio: AudioTrack[];
  /**
   * The groups (folders). The tracks of a video group are adjacent in `video`, those of an audio
   * group adjacent in `audio`.
   */
  groups: Group[];
  /** Each a video clip ↔ an audio clip; a clip is in at most one link. Sorted by id. */
  links: Link[];
  /** What the HUD does across the transitions between gameplay clips; one for the whole time line. */
  hudContinuity: HudContinuity;
  /** The master bus: the volume and the loudness of the whole mix. */
  master: MasterBus;
}

/**
 * The master bus, the last stage of the mix: the whole video's volume and its loudness
 * normalisation.
 */
export interface MasterBus {
  /**
   * -60 (taken as silence) to +12 dB, multiplying the whole mix. While `normalize` is on it does
   * not apply, as the loudness target sets the level (the value is kept for when it is off); -60
   * still silences the mix.
   */
  volumeDb: number;
  /**
   * Scale the finished mix to `targetLufs` integrated loudness (ITU-R BS.1770-4, gated), but never
   * so far that a sample peak goes above -1 dBFS (no limiter: the gain is lowered instead). Off:
   * the mix is written at the volumes as they are.
   */
  normalize: boolean;
  /** `TARGET_LUFS_LIMITS`: -24 to -9 LUFS. */
  targetLufs: number;
}

/**
 * A link: a video clip and an audio clip that move, trim, split and delete together.
 *
 * Their **offset** is `origin(video) − origin(audio) − sync` (see `clipOrigin`): less than half a
 * frame either way is in sync; otherwise both clips show it (with opposite signs). `sync` is set
 * when the link is made: 0 for a *natural pair* of one source (a gameplay clip and its gameplay
 * audio; a failure effect and the failure's audio; a video element's clip and its own sound,
 * which are in sync when their file times line up); for any other pair (a card and its music, a
 * hand-cam video and a separately recorded sound) the difference of their origins when linked
 * (the user lines them up first; the default time line is built in sync). Edits that move both
 * keep the difference of the origins, so `sync` never needs updating: only moving one clip alone
 * or slipping one alone puts a pair out of sync.
 */
export interface Link {
  id: string;
  /** The video clip's id. */
  video: string;
  /** The audio clip's id. */
  audio: string;
  /** Finite, ms. */
  sync: number;
  /**
   * Whether the two clips' fades follow each other: setting one clip's fade in (or out) sets the
   * other's the same, while the pair is in sync and starts and ends together (within half a
   * frame, as trimming). True when the link is made.
   */
  fadesLinked: boolean;
}

/**
 * A group: a folder of adjacent tracks of one kind (at least one; groups do not nest). Every clip
 * on its tracks is a member. Membership is only `track.group`, so putting a clip in a group is
 * moving it onto one of the group's tracks.
 */
export type Group = VideoGroup | AudioGroup;

interface GroupBase {
  id: string;
  /** 1–40 characters. */
  name: string;
  /**
   * Collapsed: only the member tracks' rows are hidden in the interface; the group row still edits
   * the members. A view state: kept in the project, not in the undo history, no effect on the
   * picture or the sound.
   */
  collapsed: boolean;
  /** Or-ed with each member track's own: a locked group locks every member track. */
  locked: boolean;
}

export interface VideoGroup extends GroupBase {
  kind: 'video';
  /** Or-ed with each member track's own `hidden`. */
  hidden: boolean;
  /** Or-ed with each member track's own `disabled`. */
  disabled: boolean;
  /**
   * The group's draw priority: what a member track whose own `priority` is null draws by (see
   * `drawOrder`). Null: none. A whole number from -99 to 99 except 0 (0 would mean the same as
   * null, so it is refused rather than look set and do nothing).
   */
  priority: number | null;
  /** The group's adjustment; at its defaults it changes nothing. */
  adjust: VideoGroupAdjust;
}

export interface AudioGroup extends GroupBase {
  kind: 'audio';
  /** Or-ed with each member track's own `muted`. */
  muted: boolean;
  adjust: {
    /** -60 (taken as silence) to +12 dB, added to every member's gain (multiplying linearly). */
    volumeDb: Animated<number>;
  };
}

/**
 * A video group's adjustment. Its keyframes' `at` is **video time** (absolute: a group has no start
 * of its own). Before the first keyframe the first value holds, after the last the last; curves
 * as for `ClipTransform`.
 *
 * Position, scale and rotation are a similarity applied to each member after the member's own
 * transform: scaled by `scale` and turned by `rotation` about the **pivot** P, then moved by
 * `position`, so a point q goes to `P + position + scale·R(rotation)·(q − P)`. Opacity multiplies
 * each member's own (members are adjusted one by one, not composited first: two overlapping
 * members at 50 % let the lower one show through).
 */
export interface VideoGroupAdjust {
  /**
   * A fixed pivot, in pixels of the 1920×1080 reference frame (not animated): members appearing or
   * leaving do not move it. Null (the default, "auto"): every frame's pivot is the centre of the
   * union of the members' own boxes (`groupPivot`).
   */
  pivot: Vec2 | null;
  /** 0–1, multiplying every member's opacity. */
  opacity: Animated<number>;
  /** Reference pixels; [0, 0] by default; x within ±19,200, y within ±10,800. */
  position: Animated<Vec2>;
  /** 1 by default; 0.01–20. */
  scale: Animated<number>;
  /** Degrees clockwise, 0 by default; -3,600 to 3,600 (keyframes can turn several times). */
  rotation: Animated<number>;
}

interface TrackBase {
  id: string;
  /** 0–40 characters; empty: the interface shows only V3 or A2. */
  name: string;
  /** The group it is in, of its own kind; null: in none. */
  group: string | null;
  /** Locked: its clips cannot be edited (an edit that would change one is refused). */
  locked: boolean;
}

export interface VideoTrack extends TrackBase {
  kind: 'video';
  /** Hidden only in the preview (to see what is under it); the export draws it. */
  hidden: boolean;
  /** Disabled: drawn neither in the preview nor in the export. */
  disabled: boolean;
  /**
   * Draw priority (see `drawOrder`): null takes the group's; when that is null too the track
   * draws by its position. A whole number from -99 to 99 except 0. Audio tracks have none.
   */
  priority: number | null;
  /** Sorted by start, not overlapping (touching is fine); gaps are transparent. */
  clips: VideoClip[];
}

export interface AudioTrack extends TrackBase {
  kind: 'audio';
  /**
   * Muted: mixed neither in the preview nor in the export. (Solo is an interface state for the
   * preview only and is not stored.)
   */
  muted: boolean;
  /** -60 (taken as silence) to +12 dB; 0 dB keeps the volume (a gain of exactly 1). */
  volumeDb: number;
  /** Sorted by start, not overlapping; gaps are silent. */
  clips: AudioClip[];
}

interface ClipBase {
  id: string;
  /** Video time, ≥ 0. */
  start: number;
  /** Disabled: kept on the time line (greyed), neither drawn nor heard. */
  disabled: boolean;
  /** The name the time line shows, 0–80 characters; null shows the kind's (or the element's) name. */
  name: string | null;
  /**
   * Fade in and out, ms, each from 0 to the clip's length, together at most its length. A video
   * clip's picture rises from transparent over the fade in and sinks to transparent over the fade
   * out (its opacity is multiplied by the fade; with nothing under it that is a fade to or from
   * black); a sound clip's gain follows the same ramps.
   */
  fadeInMs: number;
  fadeOutMs: number;
}

// ---- Transitions --------------------------------------------------------------------------

/**
 * Where a transition's window lies. `center`: centred on the cut. `card`: the whole window is on
 * the card's side of the cut (card joins only), so that the gameplay side holds one frame and
 * nothing is taken from the play.
 */
export type TransitionAlign = 'center' | 'card';

/**
 * The transition at a join (where two clips of a track touch), over a window that never makes the
 * video longer. `durationMs` is the length the user set; the length played can be shorter when
 * the clips around the cut are short (`effectiveTransition`). The joins are of two kinds
 * (`joinKind`): a play join between two gameplay clips, and a card join with a card on one side
 * or both.
 * - `cut`: no window.
 * - `fade`: through black: the left clip fades to black over the first half, the right one fades
 *   in from black over the second. 200–3,000 ms.
 * - `crossfade`: the right clip blends in over the left one, both showing (at a play join both
 *   playing: the left one past its end, the right one before its start, their handles; at a
 *   card join the card blends into or out of the gameplay side, which holds one frame unless the
 *   window is centred and has handles). 200–3,000 ms.
 * - `fastForward`: the window plays the left clip's tail, the skipped part and the right clip's
 *   head sped up; its length follows from `speed`. Play joins only.
 * - `timeJump`: a time skip card ("skipped 0:42 → 1:10") over the dimmed, frozen frames.
 *   500–5,000 ms. Play joins only.
 *
 * `align` and `fadeGameplaySound` only mean something at a card join: at a play join, and between
 * two cards, `align` is `center` and `fadeGameplaySound` false. `align: 'card'` puts the window
 * entirely on the card's side. `fadeGameplaySound` fades the gameplay sound in (or out) over the
 * same time as the gameplay picture instead of leaving it at full volume.
 */
export type Transition =
  | { kind: 'cut' }
  | {
      kind: 'fade' | 'crossfade';
      durationMs: number;
      align: TransitionAlign;
      fadeGameplaySound: boolean;
    }
  | { kind: 'timeJump'; durationMs: number }
  | { kind: 'fastForward'; speed: FastForwardSpeed };

// ---- Video clips --------------------------------------------------------------------------

export type VideoClip = GameplayClip | SceneClip | FailClip | ElementClip;

export interface GameplayClip extends ClipBase {
  kind: 'gameplay';
  /**
   * The beatmap range of the replay it plays, `[inPoint, outPoint)`; it lasts
   * `(outPoint − inPoint) / clockRate`. `outPoint − inPoint ≥ MIN_SEGMENT_MS`.
   */
  inPoint: number;
  outPoint: number;
  /**
   * The join with the clip before it on its track: not null exactly when that clip is a gameplay
   * clip (a play join, `cut` by default) or a card (a card join, the rules' `cardTransition` by
   * default) ending where this one starts; null otherwise.
   */
  transitionIn: Transition | null;
  /**
   * Whether each edge follows the play's extent: a clip of the whole play has both true, and when
   * the extent changes (skipping the intro switched on, say) `fitTimelineToPlay` moves those edges
   * with it. Trimming an edge makes it false.
   */
  followsPlay: { start: boolean; end: boolean };
  transform: ClipTransform;
}

/** A transition with a window and an alignment: a fade through black or a crossfade. */
export type WindowedTransition = Extract<Transition, { kind: 'fade' | 'crossfade' }>;

export interface SceneClip extends ClipBase {
  kind: 'scene';
  /** It draws the card `look.scenes[scene]`; a kind of card can be on the time line several times. */
  scene: SceneKind;
  /** `SCENE_CLIP_LIMITS`: 1,000–60,000 ms. */
  duration: number;
  /**
   * The card's own time at the clip's start (trimming the left edge skips its entrance), ms ≥ 0;
   * the card lasts `inPoint + duration` in all, so its exit ends with the clip.
   */
  inPoint: number;
  /**
   * The join with the clip before it on its track: not null exactly when that clip makes a card
   * join with this one (a gameplay clip, a failure effect, or another kind of card ending where
   * this card starts; see `joinKind`), by default the rules' `cardTransition`; null otherwise.
   */
  transitionIn: Transition | null;
  transform: ClipTransform;
}

/**
 * The failure effect: the replay stops (or winds down) at the fail, the picture sinks or freezes
 * (`style`). Without a fail in the play facts it stops at the end of the replay. It draws the
 * whole replay's state at the fail, whatever clip is left of it.
 */
export interface FailClip extends ClipBase {
  kind: 'fail';
  style: FailureStyle;
  /** `FAIL_CLIP_LIMITS`: 500–3,000 ms. */
  duration: number;
  transform: ClipTransform;
}

export interface ElementClip extends ClipBase {
  kind: 'element';
  /**
   * The element of `look.layout` it shows: its type, style, options and files are the element's,
   * shared by all of its clips. Never the playfield (gameplay clips are the playfield).
   */
  elementId: string;
  /** At least 100 ms. */
  duration: number;
  /** The video track whose picture it belongs to (its play's data, its fades); null: on its own. */
  follows: string | null;
  /**
   * Where in its file a picture's animation or a video starts. Media have no clock option: at
   * video time t the file plays at `inPoint + (t − start)`, as a clip in a video editor. Looping
   * and holding the last frame are the element's options. Other types do not draw from it, but
   * it is still the clip's content anchor: trimming the start and splitting advance it, so the
   * clip's origin (and a link's offset) does not change.
   */
  media: { inPoint: number };
  transform: ClipTransform;
}

// ---- Transform and keyframes --------------------------------------------------------------

export interface ClipTransform {
  /**
   * The static box, in pixels of the 1920×1080 reference frame (as `PlacedElement.rect`); null:
   * the style's own place and size (the skin's elements, the playfield's default, full-frame
   * cards).
   */
  rect: LayoutRect | null;
  /** Offset from the box, reference pixels; [0, 0] by default; x within ±19,200, y within ±10,800. */
  position: Animated<Vec2>;
  /** Scale about the box's centre (a factor, not a percentage); 1 by default; 0.01–20. */
  scale: Animated<number>;
  /** Degrees clockwise about the box's centre, -3,600 to 3,600. */
  rotation: Animated<number>;
  /** 0–1. */
  opacity: Animated<number>;
  /** The part of the box cut away at each side, [left, top, right, bottom], 0–1; left + right < 1, top + bottom < 1. */
  crop: Animated<Crop>;
}

export type Vec2 = [x: number, y: number];
export type Crop = [left: number, top: number, right: number, bottom: number];

/**
 * A value that may change over time. Without keys it is `value`. With keys it follows them, and
 * `value` is what it returns to when the last key is deleted (set to the value at that moment).
 */
export interface Animated<T> {
  value: T;
  /** Sorted by `at`, no two at the same time; at most `MAX_KEYS_PER_PROPERTY`. */
  keys: Keyframe<T>[];
}

export interface Keyframe<T> {
  id: string;
  /**
   * When, ms from the clip's start (video time); it may be outside the clip (kept when the clip is
   * trimmed, there again when it is extended). A group's keys are in video time.
   */
  at: number;
  value: T;
  /** The curve from this key to the next (the last key's is not used). */
  curve: Curve;
}

/**
 * `hold`: the value stays until the next key. Otherwise a CSS `cubic-bezier(x1, y1, x2, y2)`:
 * x within [0, 1], y within [-0.5, 1.5]; [0, 0, 1, 1] is linear.
 */
export type Curve = 'hold' | [x1: number, y1: number, x2: number, y2: number];

/** The interface's curve presets; only the four numbers are stored. */
export const CURVE_PRESETS = Object.freeze({
  linear: [0, 0, 1, 1],
  easeIn: [0.32, 0, 0.67, 0],
  easeOut: [0.33, 1, 0.68, 1],
  easeInOut: [0.65, 0, 0.35, 1],
} as const);

// ---- Audio clips --------------------------------------------------------------------------

export type AudioClip = GameplayAudioClip | SongClip | MediaAudioClip;

interface AudioClipBase extends ClipBase {
  /** The clip's gain, -60 to +24 dB (0 multiplies by exactly 1). */
  gainDb: number;
  /**
   * The volume line's points, in source time (the unit of the clip's `inPoint`; a gameplay
   * audio clip of a failure has none, so its points are ms from the clip's start), dB added to
   * `gainDb`, straight in dB between points; sorted by `at`, at most `MAX_VOLUME_POINTS`.
   */
  volume: VolumePoint[];
}

export interface VolumePoint {
  id: string;
  at: number;
  /** -60 to +24 dB. */
  db: number;
}

/**
 * The sound of a gameplay clip: the beatmap's song, its hit sounds and the skin's sounds (combo
 * breaks…), with a volume for each.
 */
export type GameplayAudioClip = AudioClipBase & {
  kind: 'gameplayAudio';
  /**
   * Relative volumes (dB, 0 keeps the samples' own level) of the song, the hit sounds and the
   * skin's sounds; each -60 to +24 dB.
   */
  stems: { musicDb: number; hitsoundsDb: number; effectsDb: number };
} & (
    | {
        /** The sound of the beatmap range `[inPoint, outPoint)`, at the gameplay clips' rate and pitch. */
        part: 'play';
        inPoint: number;
        outPoint: number;
      }
    | {
        /** The failure effect's sound: the classic wind-down or the freeze's fade, and the skin's failsound. */
        part: 'fail';
        /** As the failure effect's: 500–3,000 ms. */
        duration: number;
      }
  );

/** The beatmap's song: the intro's preview, the outro's playing on. */
export interface SongClip extends AudioClipBase {
  kind: 'song';
  /** Ms of the song, ≥ 0; past the song's end is silence. */
  inPoint: number;
  /** At least 100 ms. */
  duration: number;
  /** `normal`: its own speed and pitch (the intro); `play`: the play's rate and pitch (the outro). */
  speed: 'normal' | 'play';
}

/** A sound file of the user, or the sound of a video element (from the same video file). */
export interface MediaAudioClip extends AudioClipBase {
  kind: 'media';
  /**
   * A file of the user (an asset of the job), or the sound of an **element of the layout** (not of
   * one of its clips): the element's video file, so that replacing the file replaces the sound too.
   * It does not depend on a link: unlinking it, or deleting the video clip alone, leaves the sound
   * playing; removing the element from the layout deletes the clips that refer to it.
   */
  source: { kind: 'asset'; asset: AssetRef } | { kind: 'element'; elementId: string };
  /** Ms of the file, ≥ 0. */
  inPoint: number;
  /** At least 100 ms. */
  duration: number;
  /** No clock option: at video time t the file plays at `inPoint + (t − start)`, looping when `loop`. */
  loop: boolean;
}
