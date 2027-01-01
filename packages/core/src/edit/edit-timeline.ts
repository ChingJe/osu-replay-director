/**
 * The edit time line: the one time line of a project and of an export job, as in a video editor.
 * Video tracks and audio tracks (which can be put in groups, folders of adjacent tracks of one
 * kind), each a row of clips, and links, sets of clips that move, trim, split and delete together.
 *
 * Every time is in milliseconds (a double). **Video time** counts from the video's first frame;
 * **beatmap time** is that of the `.osu` file and the song. A playfield clip plays the beatmap range
 * `[inPoint, outPoint)` at the play's clock rate, so it lasts `(outPoint − inPoint) / clockRate`.
 *
 * The types below are the format: `checkEditTimeline` accepts exactly them (no field filled in,
 * none clamped), and every later step (the frame plan, the audio schedule, the edit operations)
 * reads them as documented here.
 */

import type { AssetRef } from '../asset-refs.ts';
import type { ReplayPlay } from '../library/project-play.ts';
import type { Anchor, LayoutRect } from '../styles/reference-frame.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { ElementType } from '../styles/element-types.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type { BeatmapOverrides } from '../styles/beatmap-overrides.ts';
import type { PlayerOverrides } from '../styles/player-overrides.ts';
import type { BoardRows } from '../widgets/board-rows.ts';
import type { CardBehind } from '../scenes/card-behind.ts';
import type { TopPlays } from '../scenes/top-plays.ts';
import type { StoryboardPart } from '../storyboard/parts.ts';

/**
 * The form of every id of a time line: groups, tracks, clips, links, keyframes and volume points.
 * Groups, tracks, clips and links share one name space (no two of them have the same id);
 * keyframes are unique within their property, volume points within their clip.
 */
export const TRACK_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
/** The longest id `TRACK_ID` takes. */
export const TRACK_ID_LENGTH = 32;

/** The numbers of the plays a time line can hold besides its first, which is never written. */
export const OTHER_PLAYS = [2] as const;

export type OtherPlay = (typeof OTHER_PLAYS)[number];

/** A replay of the same beatmap at the same clock rate, beside the time line's first. */
export interface OtherPlayEntry {
  play: OtherPlay;
  replay: ReplayPlay;
  /** As `EditTimeline.playExtent`, for the clips of this play. */
  playExtent: { start: number; end: number };
}

export interface EditTimeline {
  /** Absent: horizontal, which is never written (every file before there were shapes has none). */
  shape?: 'vertical';
  /**
   * The play's clock rate (DT 1.5…): a playfield clip lasts its beatmap range divided by it. It
   * equals the play facts' rate; when they differ, `fitTimelineToPlay` makes it so.
   */
  clockRate: number;
  /**
   * The range of the replay this time line is cut from, beatmap ms: `start` is where the replay
   * starts (the intro's start, or where the intro is skipped to) and `end` where it ends (the
   * fail, for a failed replay). Clips that read the replay stay inside it; when the replay's facts
   * change, `fitTimelineToPlay` moves the edges that were on its ends with them.
   */
  playExtent: { start: number; end: number };
  /** The plays besides the first, by number; absent with one play, never empty. */
  others?: OtherPlayEntry[];
  /**
   * The video tracks by position, bottom to top: index 0 is the bottom one (V1 in the interface).
   * The position is the draw order: a track higher up draws in front.
   */
  video: VideoTrack[];
  /** The audio tracks, top to bottom (A1 first). Their order does not change the mix. */
  audio: AudioTrack[];
  /**
   * The groups (folders). The tracks of a video group are adjacent in `video`, those of an audio
   * group adjacent in `audio`.
   */
  groups: Group[];
  /** Each a set of clips that go together; a clip is in at most one link. Sorted by id. */
  links: Link[];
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
 * A link: any number of clips, video and audio in any mix, that are selected, moved, disabled,
 * split and deleted together (as linked clips are in a video editor). Moving one clip alone leaves
 * the others where they are, and nothing marks the clips as out of step.
 */
export interface Link {
  id: string;
  /** At least two distinct clips of the time line, sorted by id; a clip is in at most one link. */
  clips: string[];
  /**
   * Whether the members' fades follow each other: setting one clip's fade in (or out) sets the
   * same on the members that start and end together with it (within half a frame, as trimming).
   * True when the link is made.
   */
  fadesLinked: boolean;
}

/**
 * A group: a plain folder of adjacent tracks of one kind (at least one; groups do not nest). It
 * holds no values of its own: no adjustment, no flags. Membership is only
 * `track.group`; the interface selects the clips on a group's tracks when its row is clicked.
 */
export type Group = VideoGroup | AudioGroup;

interface GroupBase {
  id: string;
  /** 1–40 characters. */
  name: string;
  /**
   * Collapsed: only the member tracks' rows are hidden in the interface; the group row still
   * stands for the members. A view state: kept in the project, not in the undo history, no effect
   * on the picture or the sound.
   */
  collapsed: boolean;
}

export interface VideoGroup extends GroupBase {
  kind: 'video';
}

export interface AudioGroup extends GroupBase {
  kind: 'audio';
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
  /** Off: the track is drawn neither in the preview nor in the export (the eye of its row). */
  disabled: boolean;
  /**
   * Marks the track the beatmap's video is put on (see `placeMedia`), whatever the user renamed it
   * to. Absent on every other track.
   */
  beatmapVideo?: true;
  /** Sorted by start, not overlapping (touching is fine); gaps are transparent. */
  clips: VideoClip[];
  /** The transitions on this track's clips, sorted by where they are (see `VideoTransition`). */
  transitions: VideoTransition[];
}

/** A transition: Cross Dissolve mixes two pictures (or fades a clip in or out), Dip to Black goes through black. */
export type TransitionKind = 'crossDissolve' | 'dipToBlack';

/**
 * Where a transition on a cut lies relative to it, as a video editor's alignment: `end` has the
 * whole transition before the cut (End at Cut), `center` half on each side, `start` after it.
 */
export type TransitionAlign = 'end' | 'center' | 'start';

/**
 * A transition of one video track, on a clip's start, on a clip's end, or on the join of two
 * clips that touch. A clip's edge has at most one. Cross Dissolve and Dip to Black are the only
 * kinds.
 */
export interface VideoTransition {
  /** Shares the name space of groups, tracks, clips and links. */
  id: string;
  kind: TransitionKind;
  /** The length asked for, video ms, within `TRANSITION_LIMITS`; the window actually played can be shorter. */
  durationMs: number;
  at:
    | { edge: 'start'; clip: string }
    | { edge: 'end'; clip: string }
    | { edge: 'join'; left: string; right: string; align: TransitionAlign };
}

/**
 * Relative volumes (dB, 0 keeps the samples' own level) of the song, the hit sounds and the
 * skin's sounds of a game sound clip; each -60 to +24 dB.
 */
export interface GameStems {
  musicDb: number;
  hitsoundsDb: number;
  effectsDb: number;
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

// ---- Video clips --------------------------------------------------------------------------

export type VideoClip =
  BackgroundClip | StoryboardClip | PlayfieldClip | SceneClip | FailClip | ElementClip;

/**
 * The beatmap's background picture, covering the whole frame, with a blur and a dimming of its
 * own. A beatmap without a picture draws `colour` (a card style's colour) over the frame, or
 * nothing (transparent) when there is none. A new project has one such
 * clip under each scene; the gameplay and the cards draw no background themselves.
 */
export interface BackgroundClip extends ClipBase {
  kind: 'background';
  /** At least `MIN_CLIP_MS`; the picture is still, so there is no source range. */
  duration: number;
  /** 0–1: how dark the picture is under black. */
  dim: number;
  /**
   * 0–100: the blur's strength in pixels of the reference frame when the picture fills it (in a
   * smaller box as much less); 0 draws it sharp.
   */
  blur: number;
  /**
   * 0–0.1: how far the picture moves toward the cursor, as a share of its width and height (it is
   * enlarged by twice as much, so that no edge shows); absent: 0, it stays still.
   */
  follow?: number;
  /** `#rrggbb` filled over the frame, undimmed, when the beatmap has no picture; null: nothing. */
  colour: string | null;
  transform: ClipTransform;
}

/** Which part of the storyboard's plane a storyboard clip shows: the beatmap's own choice, the 4:3 part, or the 16:9 part. */
export const STORYBOARD_FRAMES = ['beatmap', '4:3', '16:9'] as const;

export type StoryboardFrameChoice = (typeof STORYBOARD_FRAMES)[number];

/**
 * The beatmap's storyboard, drawn over the whole frame: the sprites and animations of one of its
 * two parts (see `StoryboardPart`): behind the objects, its Background, Pass, Foreground and
 * numbered layers; in front of them, its Overlay. `dim` multiplies the colours of what it draws
 * down to black. A beatmap without a storyboard draws nothing. Like every clip it keeps its own
 * settings: the clips of the two parts are linked when placed, but each has its own values.
 */
export interface StoryboardClip extends ClipBase {
  kind: 'storyboard';
  /** The part drawn; absent (as every clip saved before there were two) is `back`. */
  part?: StoryboardPart;
  /** At least `MIN_CLIP_MS`. */
  duration: number;
  /**
   * The beatmap time (ms) the clip shows at its start; it runs on from there at the clock rate,
   * as a playfield clip does, but is not held within the replay: a storyboard also plays before
   * the first object and after the last. May be negative.
   */
  inPoint: number;
  /** 0–1: how much the colours are multiplied down to black. */
  dim: number;
  /** The part of the plane shown: `beatmap` is 16:9 when the beatmap asks for widescreen, else 4:3. */
  frame: StoryboardFrameChoice;
  transform: ClipTransform;
  /**
   * Only on the clips of a storyboard that asks for the skin's pictures (`UseSkinSprites`), and
   * then both: the skin its pictures are looked up in first, and whether the skin elements in the
   * beatmap's folder are left out of that lookup. The clip's own.
   */
  skinId?: string;
  ignoreBeatmapSkin?: boolean;
}

/**
 * How a playfield clip draws the play: the skin and what of the beatmap's own look is left out.
 * Every playfield clip keeps its own, so two plays on one time line can be drawn with two skins.
 * - `skinId`: the library id of the skin.
 * - `cursorSize`: 1 being the skin's; 0.5–2.
 * - `automaticCursorSize`: osu!'s automatic cursor size: the cursor size is also scaled by the
 *   beatmap's circle size.
 * - `hideHit300`: whether 300 judgements are left out.
 * - `ignoreBeatmapColours`: osu!'s "ignore beatmap colours": the skin's combo and slider colours
 *   instead of the beatmap's `[Colours]`.
 * - `ignoreBeatmapSkin`: osu!'s "ignore beatmap skin": every image is the skin's (the skin
 *   elements in the beatmap's folder are left out).
 */
export interface PlayfieldLook {
  skinId: string;
  cursorSize: number;
  automaticCursorSize: boolean;
  hideHit300: boolean;
  ignoreBeatmapColours: boolean;
  ignoreBeatmapSkin: boolean;
}

export interface PlayfieldClip extends ClipBase {
  kind: 'playfield';
  /** The play it reads, one of `EditTimeline.others`; absent: the first. */
  play?: OtherPlay;
  /**
   * The beatmap range of the replay it plays, `[inPoint, outPoint)`; it lasts
   * `(outPoint − inPoint) / clockRate`. `outPoint − inPoint ≥ MIN_SEGMENT_MS`.
   */
  inPoint: number;
  outPoint: number;
  /** How it is drawn (the clip's own). */
  look: PlayfieldLook;
  transform: ClipTransform;
}

export interface SceneClip extends ClipBase {
  kind: 'scene';
  /** Which card it is; a kind of card can be on the time line several times. */
  scene: SceneKind;
  /**
   * The style it is drawn in: `<namespace>:<scene>.<name>`, one of its `scene`. In a project it
   * may be a style this version does not have (the card then draws in the scene's default style);
   * in an export job it is registered (built in, or one of the job's style packs).
   */
  styleId: string;
  /**
   * The style's option values. A project keeps plain values (what is not given is the default); a
   * job has every option, valid. An image is an asset option (the file's hash). Every card owns
   * its options: none are shared with another card.
   */
  options: OptionValues;
  /**
   * The component theme this card is drawn with: the colours and fonts its options' roles
   * (`accent`, `text`...) and the style's `theme.*` values stand for. It is the clip's own, like
   * its options: no other clip follows it.
   */
  theme: ComponentTheme;
  /**
   * The player values this card shows in place of the data's (see `PlayerOverrides`); absent: it
   * shows the data's. They are the clip's own: no other card follows them, and a layout preset
   * does not keep them.
   */
  player?: PlayerOverrides;
  /**
   * A card of two plays only: those of the second play, as `player` has the first's. They stay with
   * their play when the plays change sides.
   */
  secondPlayer?: PlayerOverrides;
  /** The website's beatmap values this card shows in place of the data's; its own, as `player` is. */
  beatmap?: BeatmapOverrides;
  /**
   * The skin whose mod icons this card draws (see `ElementClip.skinId`); absent: text badges.
   */
  skinId?: string;
  /**
   * The mods this card leaves out of what its style reads of the play (`HIDEABLE_MODS`, in that
   * order); absent: none are left out. The clip's own, like `skinId`, and part of its look.
   */
  hiddenMods?: string[];
  /** Acts on the tracks below the card's, the whole frame of them; absent: nothing. */
  behind?: CardBehind;
  /**
   * A results card only: it shows the play as it stands at `inPoint` (beatmap ms) when the clip
   * starts and goes on from there, like `ElementClip.replay`; absent: the result of the whole play.
   */
  replay?: { inPoint: number };
  /**
   * A results card only: it says `Final result` where it shows the result before the play is over;
   * absent: it never does.
   */
  finalTag?: true;
  /**
   * The best scores this card lists, as its user changed them (a results card only; see
   * `TopPlays`); absent: it lists the website's. They are the clip's own: no other card follows
   * them, and a layout preset does not keep them.
   */
  topPlays?: TopPlays;
  /** `SCENE_CLIP_LIMITS`: from 1,000 ms to the longest video. */
  duration: number;
  /**
   * The card's own time at the clip's start (trimming the left edge skips its entrance), ms ≥ 0;
   * the card lasts `inPoint + duration` in all, so its exit ends with the clip, unless it goes on
   * in a later piece (`cardTimedLength`).
   */
  inPoint: number;
  transform: ClipTransform;
}

/**
 * The failure effect: the replay winds down at the fail, the play sinks and fades. Without a fail
 * in the play facts it stops at the end of the replay. It draws the whole replay's state at the
 * fail, whatever clip is left of it.
 */
export interface FailClip extends ClipBase {
  kind: 'fail';
  /** The play it reads, one of `EditTimeline.others`; absent: the first. */
  play?: OtherPlay;
  /**
   * How its play is drawn: the clip's own skin and gameplay look (it starts as a
   * copy of the look of the playfield clip it follows), as a playfield clip has. Absent in a
   * project or layout preset an earlier version stored: it is then read as the look of the
   * playfield clip that starts first (`withClipSkins`), which is how it was drawn.
   */
  look?: PlayfieldLook;
  /** `FAIL_CLIP_LIMITS`: 500–3,000 ms. */
  duration: number;
  transform: ClipTransform;
}

/** The type of an element clip: any element type but the playfield (playfield clips are the playfield). */
export type ElementClipType = Exclude<ElementType, 'playfield'>;

/**
 * A clip that draws an element: the score, the pp, the leaderboard, text, a picture, a video. The
 * clip owns its look (type, style, options and place); nothing is shared with other clips of the
 * same element type, so splitting a clip copies all of it.
 */
export interface ElementClip extends ClipBase {
  kind: 'element';
  /** The play it reads, one of `EditTimeline.others`; absent: the first. */
  play?: OtherPlay;
  /** What it draws. */
  type: ElementClipType;
  /**
   * The style it is drawn in, `<namespace>:<type>.<name>`, of `type`. A project or a layout preset
   * may hold a style this version does not have (it is drawn in the type's default style); an
   * export job's styles are all registered (built in, or in the job's style packs).
   */
  styleId: string;
  /**
   * The style's option values. In a project or a layout preset plain values, those left out take
   * their defaults; in an export job every option is given and valid. The files of pictures and
   * videos are asset options (by hash).
   */
  options: OptionValues;
  /**
   * The component theme this element is drawn with: the colours and fonts its options' roles
   * (`accent`, `text`...) and the style's `theme.*` values stand for. It is the clip's own, like
   * its options: no other clip follows it.
   */
  theme: ComponentTheme;
  /** The player values this element shows in place of the data's, as on a card (`SceneClip.player`). */
  player?: PlayerOverrides;
  /** As on a card (`SceneClip.beatmap`); the format gives an element's style no name that reads it. */
  beatmap?: BeatmapOverrides;
  /**
   * The skin the element takes (a library id, as a playfield's `look.skinId`); its own, like its
   * options: changing the skin of a gameplay clip does not change it, and it is kept when the
   * style changes. For a style that draws the skin's images (`clipDrawsSkin`) it is the skin the
   * element is drawn with; for a style that reads the icons of mods it is the skin whose mod
   * icons are drawn, absent meaning text badges.
   */
  skinId?: string;
  /**
   * Whether the beatmap's own skin elements are left out when the clip draws the skin's images
   * (osu!'s "ignore beatmap skin", as a playfield look has). Only a style that draws the skin's
   * images has it (`clipDrawsSkin`); for those `skinId` is the skin it draws with instead of the
   * skin of mod icons. Absent in what an earlier version stored (see `withClipSkins`).
   */
  ignoreBeatmapSkin?: boolean;
  /**
   * The rows this leaderboard changed (a leaderboard only): rows left off or listed, values typed
   * for a row, rows of its own. Its own: no other leaderboard follows them, and a layout preset does
   * not keep them. Absent: the board as the website gives it.
   */
  rows?: BoardRows;
  /** How the box keeps its place in an output that is not 16:9; not animated. */
  anchor: Anchor;
  /** At least 100 ms. */
  duration: number;
  /**
   * Where in the replay it reads, for the elements that read the replay (`REPLAY_ELEMENT_TYPES`):
   * at video time t it shows the replay as it is at beatmap time `inPoint + (t − start) × clockRate`,
   * as a media clip plays its file from its source in-point. Null: it shows the replay's
   * result (the card's leaderboard, the final score), or reads nothing (a picture or a video,
   * which are always null).
   */
  replay: { inPoint: number } | null;
  /**
   * Where in its file a picture's animation or a video starts. Media have no clock option: at
   * video time t the file plays at `inPoint + (t − start) × speed`, as a clip in a video editor.
   * Looping and holding the last frame are the element's options. Other types do not draw from
   * it, but it is still the clip's content anchor: trimming the start and splitting advance it,
   * so the clip's origin (and a link's offset) does not change.
   *
   * `speed` is how many file ms play per video ms (1 = 100 %, 0.1 to 10); only a video has
   * another value than 1.
   */
  media: { inPoint: number; speed: number };
  transform: ClipTransform;
}

// ---- Transform and keyframes --------------------------------------------------------------

export interface ClipTransform {
  /**
   * The static box, in pixels of the reference frame (the same box an element clip's look gives); null:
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
   * trimmed, there again when it is extended).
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

export type AudioClip = GameplayAudioClip | SongClip | MediaAudioClip | StoryboardAudioClip;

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
 * The sound of a playfield clip: the beatmap's song, its hit sounds and the skin's sounds (combo
 * breaks…), with a volume for each.
 */
export type GameplayAudioClip = AudioClipBase & {
  kind: 'gameplayAudio';
  /** The play it reads, one of `EditTimeline.others`; absent: the first. */
  play?: OtherPlay;
  /**
   * The levels of this clip's game sound (the song, the hit sounds and the skin's sounds),
   * applied like the clip's own gain. 0 dB keeps the level. Every game sound clip keeps its own.
   */
  stems: GameStems;
  /**
   * osu!'s "ignore beatmap hitsounds": every hit sound of this clip is the skin's (the beatmap
   * folder's samples are left out). The clip's own.
   */
  ignoreBeatmapHitsounds: boolean;
  /**
   * The skin whose hit sounds, combo break and fail sounds this clip plays (a library id, as a
   * playfield's `look.skinId`); the clip's own, so changing a playfield clip's skin does not
   * change it. Absent in what an earlier version stored (see `withClipSkins`).
   */
  skinId?: string;
} & (
    | {
        /** The sound of the beatmap range `[inPoint, outPoint)`, at the playfield clips' rate and pitch. */
        part: 'play';
        inPoint: number;
        outPoint: number;
      }
    | {
        /** The failure effect's sound: the wind-down, and the skin's failsound. */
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

/**
 * A sound file of the user, or the sound of a video clip (the video's own file, tied to the video
 * clip by a link).
 */
export interface MediaAudioClip extends AudioClipBase {
  kind: 'media';
  /** The file it plays (an asset of the job). */
  source: { kind: 'asset'; asset: AssetRef };
  /** Ms of the file, ≥ 0. */
  inPoint: number;
  /** At least 100 ms. */
  duration: number;
  /** Which sound track of the file plays, from 0 (a sound file has only 0). */
  stream: number;
  /**
   * Sound tracks played together (a mix of them, one clip) when the clip is made from more than one;
   * absent for a clip of one track. At least two different tracks, the first being `stream`.
   */
  streams?: readonly number[];
  /** No clock option: at video time t the file plays at `inPoint + (t − start) × speed`, looping when `loop`. */
  loop: boolean;
  /** File ms played per video ms (1 = 100 %, 0.1 to 10). */
  speed: number;
  /** Whether the pitch stays when `speed` is not 1; otherwise it changes with the speed. */
  keepPitch: boolean;
}

/**
 * The sounds of the beatmap's storyboard (its samples): each plays, whole, when the clip's beatmap
 * time passes its time. The time runs as a storyboard clip's does (`inPoint` at its start, then the
 * play's rate, through the failure effects' clock); the clips of a storyboard placed together are
 * linked, but each keeps its own values.
 */
export interface StoryboardAudioClip extends AudioClipBase {
  kind: 'storyboardAudio';
  /** At least `MIN_CLIP_MS`. */
  duration: number;
  /** The beatmap time (ms) at the clip's start; may be negative. */
  inPoint: number;
  /**
   * The skin a sample is taken from when the beatmap's folder lacks it (a library id, as a game
   * sound clip's `skinId`); the clip's own.
   */
  skinId: string;
}
