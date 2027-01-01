/**
 * The edits of a time line, as data (`TimelineEdit`), what an edit needs (`EditContext`) and what it
 * gives back (`EditResult`); `applyEdit` (apply-edit.ts) is the pure function that applies one: the
 * interface only drags and selects, every rule of editing is in the edits.
 *
 * Common rules of the edits that take a list of clips: each clip listed brings its linked partner
 * along, unless `alone` (the interface's Alt). A group is only a folder of tracks: the edits do not
 * read `collapsed` and have no group mode, the interface lists the clips of a group's tracks.
 */

import type { Anchor, BoxOnStyleChange, LayoutRect } from '../../styles/reference-frame.ts';
import type { OptionValue } from '../../styles/option-schema.ts';
import type { BeatmapField, BeatmapOverrides } from '../../styles/beatmap-overrides.ts';
import type { FramedPicture, PlayerField, PlayerOverrides } from '../../styles/player-overrides.ts';
import type { AddedRow, RowEdit, RowId } from '../../widgets/board-rows.ts';
import type { CardBehind } from '../../scenes/card-behind.ts';
import type { AddedTopPlay, TopPlayEdit } from '../../scenes/top-plays.ts';
import type { StyleRegistry } from '../../styles/registry.ts';
import type {
  AudioClip,
  Curve,
  EditTimeline,
  ElementClipType,
  GameStems,
  MasterBus,
  OtherPlay,
  PlayfieldLook,
  TransitionAlign,
  TransitionKind,
  Vec2,
  VideoClip,
  VideoTransition,
  StoryboardFrameChoice,
} from '../edit-timeline.ts';
import type { CoveredArea } from '../covered-sides.ts';
import type { ReplayPlay } from '../../library/project-play.ts';
import type { PlayFacts } from '../play-facts.ts';
import type { PlayNumber, PlaysFacts } from '../plays.ts';
import type { TimelineRules } from '../rules.ts';
import type { PlayNames } from '../two-plays-names.ts';
import type { AssetRef } from '../../asset-refs.ts';
import type { MediaItem, PlaceNotes, SoundPick } from '../file-media.ts';
import type { ProjectMediaParams } from '../project-media.ts';
import type { BuiltinThemeId, ComponentTheme } from '../../theme/theme.ts';
import type { ThemeItemId, ThemeItemValue, ThemeResetTarget } from '../../theme/theme-items.ts';
import type { PlayfieldSeed } from '../playfield-look.ts';

/** A clip's transform property. */
export type TransformProperty = 'position' | 'scale' | 'rotation' | 'opacity' | 'crop';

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
 * The fields of a clip the properties panel sets: its name, what an element that reads the replay
 * shows (`source`: the replay from where the playfield is, or the result), its fades
 * (the partner's follow when the link's fades are linked and the pair is in sync), an audio
 * clip's gain, a looping sound, a background clip's dimming
 * and blur, a storyboard clip's dimming and frame.
 */
export interface ClipPatch {
  name?: string | null;
  source?: 'replay' | 'result';
  gainDb?: number;
  fadeInMs?: number;
  fadeOutMs?: number;
  loop?: boolean;
  dim?: number;
  blur?: number;
  follow?: number;
  /** A storyboard clip's frame. */
  frame?: StoryboardFrameChoice;
}

export type ReplayPatch =
  /** The replay from where the play is at the clip's start, or the play's result. */
  | { source: 'replay' | 'result' }
  /**
   * The beatmap time (ms) the clip starts at, held within the replay; `match`: where the play is
   * then, read once (the clip does not follow it).
   */
  | { startsAt: number | 'match' }
  /** Results cards only. */
  | { finalTag: boolean };

/**
 * The fields of a track an edit can set: the ones a video track has (`disabled`) and the ones an
 * audio track has (`muted`, `volumeDb`); a field the track's kind does not have is
 * refused.
 */
export interface TrackPatch {
  name?: string;
  locked?: boolean;
  disabled?: boolean;
  muted?: boolean;
  volumeDb?: number;
}

/**
 * The fields of a group an edit can set: its `name`, and `collapsed` (no step of the history). The
 * flags (`locked`, `disabled`, `muted`) are not the group's: they are written to every
 * member track at once, as one step.
 */
export interface GroupPatch {
  name?: string;
  collapsed?: boolean;
  locked?: boolean;
  disabled?: boolean;
  muted?: boolean;
}

export type TimelineEdit =
  /** Move clips by `delta` ms; `toTrack` (one clip only) moves it to another track of its kind. */
  | { op: 'move'; clips: string[]; delta: number; toTrack?: string; alone: boolean }
  /**
   * Trim the `edge` of the clips (level with each other, within half a frame) to `to`; trimming
   * outward into a clip that touches pushes what follows it.
   */
  | { op: 'trim'; clips: string[]; edge: 'start' | 'end'; to: number; alone: boolean }
  /**
   * Trim the `edge` of every listed clip by one length: the first one's goes to `to`. Stops where
   * the first of them can go no further; their linked, level clips follow.
   */
  | { op: 'trimTogether'; clips: string[]; edge: 'start' | 'end'; to: number }
  /** Split the clips at `at` (the razor splits the clip it hits). */
  | { op: 'split'; clips: string[]; at: number; alone: boolean }
  /**
   * Cut every unlocked track (video and audio) at `at`; what cannot be cut there is left whole
   * and said in the label.
   */
  | { op: 'splitAll'; at: number }
  | { op: 'delete' | 'rippleDelete'; clips: string[]; alone: boolean }
  | { op: 'startVideoAt'; at: number }
  | { op: 'endVideoAt'; at: number }
  | { op: 'closeGap'; track: string; at: number }
  | { op: 'nudge'; clips: string[]; frames: -1 | 1; alone: boolean }
  | { op: 'setEnabled'; clips: string[]; enabled: boolean; alone: boolean }
  /** Link the clips (any number, video and audio): their old links join into the new one. */
  | { op: 'link'; clips: string[] }
  /** Take the clips out of their links; the others of a link stay linked. */
  | { op: 'unlink'; clips: string[] }
  | { op: 'addTrack'; kind: 'video' | 'audio'; index: number; group: string | null }
  | { op: 'removeTrack'; track: string }
  /**
   * Move tracks in the track list: one track, or all of a group's (dragging the group row's grip,
   * in their order). Only the list changes, whatever the group. `index`: the place in the list
   * without those tracks; `group`: the group dropped into (the group itself when it moves as a
   * whole).
   */
  | { op: 'moveTracks'; tracks: string[]; index: number; group: string | null }
  | { op: 'group'; tracks: string[]; name: string }
  | { op: 'ungroup'; group: string }
  | { op: 'removeGroup'; group: string }
  | { op: 'setTrack'; track: string; patch: TrackPatch }
  | { op: 'setGroup'; group: string; patch: GroupPatch }
  /** Add a clip (dragged in from the library, a sound file added). */
  | { op: 'addClip'; track: string; clip: NewClip }
  /**
   * Put media on the time line from video time `at`: the project's own (a card, the song…) or a
   * picture, video or sound file of the user. On `track` when the clips fit there, else on the
   * first free track holding the same sort of clip, else on a new track. Nothing is overwritten,
   * pushed or lengthened: no other clip changes. A picture or video comes with a clip for each
   * sound track chosen, all linked to it; the failure effect brings its sound, linked to it.
   * Several files (`row`) follow each other from `at`, each linked by itself.
   */
  | {
      op: 'placeMedia';
      item: MediaItem;
      at: number;
      track: string | null;
      params: ProjectMediaParams;
    }
  /**
   * Give a video clip its sound after the fact: the sound clips of `sounds` (tracks of the file
   * `asset` the clip shows), made as placing the file with its sound makes them (the clip's start,
   * in-point, length and speed), on free sound tracks or new ones, and linked to the clip. Refused
   * when the clip already has its sound linked.
   */
  | { op: 'addVideoSound'; clip: string; asset: AssetRef; sounds: SoundPick[] }
  | { op: 'setClip'; clip: string; patch: ClipPatch; alone: boolean }
  /** Several clips take the same values; a clip without one of them is refused. */
  | { op: 'setClips'; clips: string[]; patch: Pick<ClipPatch, 'dim' | 'blur' | 'follow'> }
  /**
   * Set one of the levels of game sound clips (the song, the hit sounds or the skin's sounds):
   * every clip listed takes `value` dB (`set`), or has `value` dB added to its own (`offset`,
   * kept within the range of a level, so the clips keep their differences). Each clip keeps its
   * own levels; a clip that is not game sound is refused.
   */
  | {
      op: 'setStems';
      clips: string[];
      key: keyof GameStems;
      mode: 'set' | 'offset';
      value: number;
    }
  /**
   * Change the look of element clips (each clip's own; nothing is shared): draw them in another
   * style of their type (the options go back to the style's defaults, the box follows
   * `EditContext.boxOnStyleChange`), set one option on the clips whose style has it (a video's Loop
   * also sets the linked sounds of the same file), or put every option back to the defaults.
   */
  /**
   * Add an element to the video: a new track with a clip of `type` in the type's default style at
   * its own place. A HUD or information clip covers the playfield clip under `at` and reads the
   * replay with it; a text starts at `at`. With `track` the clip goes there when it is free.
   */
  | { op: 'addElement'; type: ElementClipType; at: number; track?: string | null }
  | { op: 'setLook'; clips: string[]; styleId: string }
  | { op: 'setLook'; clips: string[]; option: { key: string; value: OptionValue } }
  /** Back to nobody having chosen the option `unset`, one that is stored only once it is chosen. */
  | { op: 'setLook'; clips: string[]; unset: string }
  | { op: 'setLook'; clips: string[]; resetOptions: true }
  /**
   * Set one item of the component theme (`ThemeItemId`) of element and card clips, each
   * clip's own; the rest of a theme stays. A clip of another kind, or a value the item does not
   * take, is refused.
   */
  | { op: 'setThemeItem'; clips: string[]; item: ThemeItemId; value: ThemeItemValue }
  /**
   * Make the component theme of element and card clips a copy of the built-in theme
   * `base`, whole; what was edited is replaced.
   */
  | { op: 'setThemeBase'; clips: string[]; base: BuiltinThemeId }
  /**
   * Put one item (`item`), or the whole theme when none is given, of element, card and failure
   * clips back to the values of the built-in theme each clip's own `baseId` names. `judgements`
   * puts the four judgement colours back together (the Inspector shows them in one row), and the
   * outline's rows take their groups along (see `themeResetItems`). A clip whose `baseId` names
   * no built-in theme is refused.
   */
  | { op: 'resetThemeItems'; clips: string[]; item?: ThemeResetTarget }
  /**
   * Set fields of how playfield clips and failure effects draw the play (the skin, the cursor, the
   * 300s, what of the beatmap's look is ignored), each clip's own; the fields not named stay. A
   * clip of another kind is refused.
   */
  | { op: 'setPlayfieldLook'; clips: string[]; patch: Partial<PlayfieldLook> }
  /**
   * Set the skin, and whether the beatmap's skin elements are left out, of the clips that have
   * a `Skin` (a playfield clip, a failure effect, a game sound clip, an element drawn in a style of
   * the skin's images; `clipHasSkin`), each clip's own. The switch is written to the clips that
   * have it (not a game sound clip). A clip that has no skin is refused. The skin of mod icons is
   * not written (`setModIcons`).
   */
  | { op: 'setClipSkin'; clips: string[]; skinId?: string; ignoreBeatmapSkin?: boolean }
  /** Whether game sound clips ignore the beatmap's hit sounds, each clip's own. */
  | { op: 'setHitsounds'; clips: string[]; ignore: boolean }
  /**
   * Set the skin whose mod icons element and card clips draw, each clip's own (null: text
   * badges). A clip whose style draws no mod icons keeps what it has; refused when none does.
   */
  | { op: 'setModIcons'; clips: string[]; skinId: string | null }
  /**
   * Hide (`hidden`) or show again the mods `mods` (acronyms among `HIDEABLE_MODS`) on card clips,
   * each clip's own; the other mods of a clip keep their state. A card whose style reads no mods
   * of the play keeps what it has; refused when none does.
   */
  | { op: 'setHiddenMods'; clips: string[]; mods: string[]; hidden: boolean }
  | { op: 'setBehind'; clips: string[]; patch: Partial<CardBehind> }
  /** What elements and results cards show of the replay; one field of `patch` at a time. */
  | { op: 'setReplay'; clips: string[]; patch: ReplayPatch }
  /**
   * Set one player value (what the clip shows of the player instead of the data's) on the element
   * and card clips whose style shows it; the others are left as they are. Each clip's own. A
   * `value` of undefined takes the field's entries away, and the mark of a list stays.
   */
  | {
      op: 'setPlayer';
      clips: string[];
      /** Whose values a card of two plays takes; absent: the first play's, or the clip's own. */
      play?: OtherPlay;
      field: PlayerField;
      value: PlayerOverrides[PlayerField];
    }
  /**
   * Set the chosen picture (`avatar` or `cover`) of each clip named to a value of its own: the
   * clips' pictures differ, so each has its own file and framing. Otherwise as `setPlayer`.
   */
  | {
      op: 'setPlayerPictures';
      play?: OtherPlay;
      field: 'avatar' | 'cover';
      pictures: { clip: string; value: FramedPicture }[];
    }
  /**
   * Fill in a player looked up before: on each clip named, the fields its style shows of
   * `FILLED_PLAYER_FIELDS` become those of `player`, and those `player` has not are reset.
   */
  | { op: 'fillPlayer'; clips: string[]; play?: OtherPlay; player: PlayerOverrides }
  /** Put player values back to the data's on clips: the fields given, else all of them. */
  | { op: 'resetPlayer'; clips: string[]; play?: OtherPlay; fields?: PlayerField[] }
  /** As `setPlayer`, for one of the website's beatmap values. */
  | {
      op: 'setBeatmap';
      clips: string[];
      field: BeatmapField;
      value: BeatmapOverrides[BeatmapField];
    }
  | { op: 'resetBeatmap'; clips: string[]; fields: BeatmapField[] }
  /**
   * Change rows of leaderboards. Each change names a leaderboard clip and one of its rows: what
   * to set on it (`set`: whether it is listed, the values typed for it) and which of its fields
   * to put back to the source's (`reset`). A row the leaderboard does not list now keeps what is
   * typed for it. Each clip's own.
   */
  | {
      op: 'setRows';
      changes: { clip: string; row: RowId; set?: Partial<RowEdit>; reset?: (keyof RowEdit)[] }[];
    }
  /** Add a row of the user's own to leaderboards (each gets its own copy). */
  | { op: 'addRows'; clips: string[]; row: AddedRow }
  /** Take rows of the user's own off leaderboards. */
  | { op: 'removeRows'; clips: string[]; rows: RowId[] }
  /** Put leaderboards back to the rows the website gives: every tick, typed value and added row. */
  | { op: 'resetRows'; clips: string[] }
  /**
   * Change the best scores results cards list. Each change names a results card and one of its
   * scores: what to set on it (`set`: whether it is listed, the values typed for it) and which
   * of its fields to put back to the website's (`reset`). A score the card does not list now
   * keeps what is typed for it. Each clip's own.
   */
  | {
      op: 'setTopPlays';
      changes: {
        clip: string;
        row: RowId;
        set?: Partial<TopPlayEdit>;
        reset?: (keyof TopPlayEdit)[];
      }[];
    }
  /** Add a score of the user's own to results cards (each gets its own copy). */
  | { op: 'addTopPlays'; clips: string[]; play: AddedTopPlay }
  /** Take scores of the user's own off results cards. */
  | { op: 'removeTopPlays'; clips: string[]; rows: RowId[] }
  /** Put results cards back to the website's best scores: every tick, typed value and added score. */
  | { op: 'resetTopPlays'; clips: string[] }
  /**
   * Put the transform of clips back to its default place: the box of the style, no offset, 100 %,
   * not turned, opaque, not cropped, no keyframes, and an element's anchor automatic. Clips with
   * no transform are left alone.
   */
  | { op: 'resetTransform'; clips: string[] }
  /**
   * Set the width and/or height of an element clip's box (its `rect`; no keyframe; a clip with no
   * rectangle starts from the box drawn). A clip that keeps its proportions (`EditContext.keepsAspect`)
   * takes the width, else the height, and the other side follows.
   */
  | { op: 'setSize'; clip: string; width?: number; height?: number }
  /** Set the anchor of element clips. */
  | { op: 'setAnchor'; clips: string[]; anchor: Anchor }
  /**
   * Set the speed (file ms per video ms, 0.1 to 10) of video and sound-file clips, and of what they
   * are linked to unless `alone`; a link's clips get one length. `chained`: the clips keep what
   * they show of their file and their length follows; `{ duration }`: the clips are that long
   * (video ms) and show more or less of their file. Nothing is pushed: a clip ends at the next
   * clip of its track or at its file's end (unless it loops), and the result says so (`cutShort`).
   * `keepPitch` (sound clips only) keeps the pitch while the speed is not 1.
   */
  | {
      op: 'setClipSpeed';
      clips: string[];
      speed: number;
      mode: 'chained' | { duration: number };
      keepPitch?: boolean;
      alone: boolean;
    }
  /**
   * Put a transition on a clip's start, a clip's end or the cut between two clips of a video track,
   * replacing the one there; the edges must fit (`checkEditTimeline`).
   */
  | {
      op: 'addTransition';
      track: string;
      kind: TransitionKind;
      durationMs: number;
      at: VideoTransition['at'];
    }
  /** Change a transition's kind, length and alignment (only a transition on a cut has one): the fields given. */
  | {
      op: 'setTransition';
      transition: string;
      patch: { kind?: TransitionKind; durationMs?: number; align?: TransitionAlign };
    }
  | { op: 'removeTransition'; transition: string }
  /** The master bus: the fields given change, the others stay. */
  | { op: 'setMaster'; patch: Partial<MasterBus> }
  /**
   * Whether a link's fades follow each other. Turning it on copies the fades of `from` (one of the
   * link's clips) to the other; refused while the pair is out of sync or of other lengths.
   */
  | { op: 'setLinkFades'; link: string; linked: boolean; from: string }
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
   * and scale (keyed at `at` when keyed). A `size` drag moves the bottom-right corner of an
   * element's box by `delta` along the box's own sides: its `rect` changes, with no keyframe.
   */
  | {
      op: 'monitorDrag';
      clips: string[];
      at: number;
      drag:
        | { kind: 'move'; delta: Vec2 }
        | { kind: 'scale'; factor: number; anchor: Vec2 }
        | { kind: 'size'; delta: Vec2 };
    }
  /**
   * Move what is above and below the play of a vertical video, each side as one, to the edges of
   * what `covered` leaves free (`edgesPlan`): once, each clip its own position.
   */
  | { op: 'moveToEdges'; covered: CoveredArea }
  /** Which play clips read, each clip's own; what else a clip has stays. */
  | { op: 'setPlay'; clips: string[]; play: PlayNumber }
  /** Puts each play of a video of two where the other is. */
  | { op: 'swapSides' }
  /**
   * Another replay as the second play, `facts` the ones of it; `names` are what both plays were
   * called and what they are called now, for the folders and tracks named after them; `rules`
   * say how it fails if it does, and whether the song runs on under the results.
   */
  | {
      op: 'setOpponent';
      replay: ReplayPlay;
      facts: PlayFacts;
      names: { was: PlayNames; now: PlayNames };
      rules: TimelineRules;
    };

/** What an edit needs besides the time line. */
export interface EditContext {
  /** The styles the clips can be drawn in (the application's own and the installed packs). */
  styles: StyleRegistry;
  /** What a style change does to the box of a clip (known to the renderer, which places the styles). */
  boxOnStyleChange(from: string, to: string): BoxOnStyleChange;
  /** Whether a box of the style keeps its proportions when it is sized (a skin's style, a type sized uniformly). */
  keepsAspect(type: ElementClipType, styleId: string): boolean;
  facts: PlaysFacts;
  players?: PlayNames | undefined;
  /**
   * The theme a clip put in takes when no clip of the time line has one (the classic theme in the
   * accent of the export settings); otherwise it takes that of the first (`newClipTheme`).
   */
  fallbackTheme: Readonly<ComponentTheme>;
  /**
   * What a playfield clip and a game sound clip put in take when the time line has none to copy
   * (the skin and gameplay look of the settings); otherwise they take those of the first one.
   */
  fallbackSkin: Readonly<PlayfieldSeed>;
  /** The project's frame length, ms: edits keep times on its grid. */
  frameMs: number;
  /** The files' lengths, ms, by hash (a file missing has none). */
  mediaLengths: ReadonlyMap<string, number>;
  /** The boxes drawn of clips whose `rect` is null, by look key (as `PlanInput.resolvedRects`). */
  resolvedRects: ReadonlyMap<string, LayoutRect>;
}

/**
 * An edit's outcome: the new time line, the undo step's label, what to select, and whether it is
 * a step of the undo history (false when only `collapsed` changed); or why it was refused (the
 * time line is then unchanged).
 */
export type EditResult =
  | {
      ok: true;
      timeline: EditTimeline;
      label: string;
      select?: string[];
      history: boolean;
      /** What a placing of media did besides adding clips (see `PlaceNotes`). */
      notes?: PlaceNotes;
      /** A speed change that left a clip shorter than asked, as the next clip or the file's end is in the way. */
      cutShort?: true;
      /** Why a `trimTogether` went less far than asked. */
      stopped?: string;
    }
  | { ok: false; reason: string };
