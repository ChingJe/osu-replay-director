/**
 * Public data types of the gameplay renderer.
 *
 * The renderer owns no game rules: everything it shows that depends on play
 * (judgements, slider tracking, spinner rotation, HUD numbers) is passed in
 * through these plain structures on every frame. They are designed so that the
 * caller can keep one set of objects alive and mutate them in place between
 * frames; the renderer never keeps references to them after `render` returns
 * and never writes to them.
 */

import type {
  Anchor,
  BaseResult,
  FrameShape,
  HitBin,
  HitCounts,
  HitRecord,
  HitResult,
  HitWindows,
  KeyRecord,
  KeyState,
  LayoutRect,
  LazyPackPlay,
  PackBeatmap,
  PackCursor,
  SideName,
  ProcessedBeatmap,
  Rgb,
  RulesClient,
  SkinIni,
  SliderState,
  ValueEntry,
  WidgetFrame,
  WidgetSources,
} from '@ord/core';
import type {
  OtherPlay,
  ElementLook,
  FailClip,
  OwnValues,
  Placement,
  PlayfieldClip,
  SkinEnvironment,
} from '@ord/core/edit';
import type { ComboView } from './anim/combo-view.ts';
import type { WebGLRenderer } from 'pixi.js';
import type { BackgroundShown, CoverShown } from './backdrop.ts';
import type { DissolveSide } from './track-stack.ts';
import type { SkinTextures } from './skin-textures.ts';
import type { SkinResolver } from '../skin/types.ts';
import type { MissMarkKind } from './anim/slider-miss-mark.ts';
import type { FrameSize } from './layout.ts';
import type { AssetMedia } from './media/asset-media.ts';

/**
 * What happened to a slider's scoring point or a circle-like piece, the way
 * the engine reports slider points (`SliderState.points`): null while
 * pending, true when hit, false when missed.
 */
export type PointJudgement = SliderState['points'][number];

/** A slider point whose miss shows a mark (see `SliderMissMarks`). */
export interface SliderMissMark {
  /** Index into `Slider.events`; the mark is drawn at that point. */
  readonly eventIndex: number;
  /** A missed tail is `ignoreMiss`, any other missed point `largeTickMiss`. */
  readonly kind: MissMarkKind;
  /** When the point was judged (beatmap ms). */
  readonly time: number;
}

/**
 * Play state of one hit object. All times are beatmap times in milliseconds.
 *
 * A state may describe the "future": when the frame time is earlier than a
 * recorded time (for example after seeking backwards) the renderer treats that
 * part as not having happened yet.
 */
export interface ObjectPlayState {
  /**
   * Final judgement of the object, null while unjudged. For a slider this is
   * the overall judgement given when it ends, for a spinner the result at its
   * end. Drives the judgement sprite and, for circles, the hit/miss animation.
   */
  result: HitResult | null;
  /** When `result` was given; null while unjudged. */
  judgedTime: number | null;

  /**
   * Sliders: when the head was hit or found missed, null while pending.
   * Whether it was a hit is `sliderPoints[0]`.
   */
  headJudgedTime: number | null;
  /**
   * Sliders: the head's own result, a 300, 100, 50 or miss, when the rules judge the head like a
   * circle (lazer without the Classic mod): its sprite shows at the head. Null while pending, and
   * for rules that only hit or miss the head, which show the slider's result at its end instead.
   */
  headResult: BaseResult | null;
  /**
   * Sliders: one judgement per entry of `Slider.events`, same order, as the
   * engine's `SliderState.points` (null pending, true hit, false missed).
   * Null is the same as all pending. Ticks, repeats and the tail are
   * animated at their own event times, so only the head needs a time.
   */
  sliderPoints: PointJudgement[] | null;
  /**
   * Sliders judged by lazer's rules: the missed points that show a mark, in
   * the order they were judged. Null when there are none (always for stable's
   * rules, which show no such marks).
   */
  sliderMisses: SliderMissMark[] | null;
  /** Sliders: whether the ball is being tracked right now (shows the follow circle). */
  tracking: boolean;
  /** Sliders: when `tracking` last changed, null if it never did. */
  trackingChangedAt: number | null;

  /** Spinners: accumulated rotation of the disc in radians (clockwise positive). */
  spinnerRotation: number;
  /** Spinners: progress towards clearing, 0-1. */
  spinnerProgress: number;
  /** Spinners: spins per minute shown in the counter. */
  spinnerRpm: number;
  /** Spinners: when the required spins were reached, null while not cleared. */
  spinnerClearedAt: number | null;
  /** Spinners: the latest bonus rotation, which the bonus counter shows; null before the first. */
  spinnerBonus: SpinnerBonus | null;
}

/** A bonus rotation of a spinner, as the spinner's bonus counter shows it. */
export interface SpinnerBonus {
  /** When the rotation was completed. */
  readonly time: number;
  /** The bonus points the spinner has given so far. */
  readonly score: number;
  /** True for the last bonus rotation the spinner can give. */
  readonly max: boolean;
}

/** A fresh state: nothing judged, nothing tracked. */
export function createObjectPlayState(): ObjectPlayState {
  return {
    result: null,
    judgedTime: null,
    headJudgedTime: null,
    headResult: null,
    sliderPoints: null,
    sliderMisses: null,
    tracking: false,
    trackingChangedAt: null,
    spinnerRotation: 0,
    spinnerProgress: 0,
    spinnerRpm: 0,
    spinnerClearedAt: null,
    spinnerBonus: null,
  };
}

/** One fresh state per hit object, indexed like `beatmap.hitObjects`. */
export function createObjectPlayStates(beatmap: ProcessedBeatmap): ObjectPlayState[] {
  return beatmap.hitObjects.map(() => createObjectPlayState());
}

/** A play a comparison shows, as an element of that play alone would be given it. */
export interface HudSide {
  readonly state: Readonly<HudState>;
  /** Where in the play its numbers glide, beatmap ms; goes on past the end, where the state stays. */
  readonly glideTime: number;
}

/** Values shown by the HUD. */
export interface HudState {
  score: number;
  /** The player's current combo. */
  combo: number;
  /**
   * Beatmap ms the numbers glide at, past the end of the play, where the rest of the state stays;
   * absent: the time it is drawn at.
   */
  readonly glideTime?: number;
  /** The highest combo so far (the `{combo}` of the text the user adds); absent when not known. */
  maxCombo?: number;
  /**
   * Which frame a moving picture or a video shows, ms: the time its clip gives (`clock` of an
   * element layer). Absent where no clip is drawn, which works it out from the beatmap time (see
   * `elementTime`).
   */
  videoTime?: number;
  /** The clip an element is drawn for, which a video keeps its frame by; absent where no clip shows it. */
  clipId?: string;
  /** The own values of the clip an element is drawn for (see `ShownValues`); absent: those it was made with. */
  own?: OwnValues;
  /**
   * The id of the skin the video draws the play with at the frame's moment (`VideoLook.skinAt`):
   * what the `{skin}` of a text is the name of. Absent where it is not known: the text then
   * writes the name of the video's first skin (`WidgetSources.playText`).
   */
  skinId?: string;
  /**
   * What the skin's score and combo counters show, rolled over the play (`scoreRollAt`,
   * `comboViewAt`). Absent when there is no history to roll over (a result screen): they then show
   * `score` and `combo` as they are.
   */
  counters?: CounterViews;
  /** 0-1; shown as a percentage with two decimals. */
  accuracy: number;
  /**
   * The client of the play: the one whose way of writing an accuracy (stable rounds to the nearest
   * hundredth, lazer down) every accuracy the HUD shows follows, the play's and the leaderboard's.
   */
  client: RulesClient;
  /** 0-1. */
  health: number;
  /** Whether the skip button is shown. */
  showSkip: boolean;
  /** The cursor the element's clip reads (`clipCursorAt`); absent or null where it has none. */
  cursor?: PackCursor | null;
  /** The plays of a comparison; absent on every other element. */
  sides?: Readonly<Record<SideName, HudSide>>;
  /** The break or intro countdown; null when none shows. */
  countdown: CountdownState | null;
  /** The song progress pie; null draws none. */
  songProgress: SongProgressState | null;
  /** The key overlay. */
  keys: KeyOverlayState;
  /**
   * Every press of the two keys in the whole play, the same object on every frame of a playback,
   * for overlays that draw the keys' history (the key trail). Absent when not known.
   */
  keyHistory?: KeyHistory | null;
  /** The hit error bar and the unstable rate. */
  hitError: HitErrorState;
  /** The 300s, 100s, 50s and misses so far. */
  judgements: Readonly<HitCounts>;
  /**
   * What the information widgets show (pp, stars, BPM, strain graph, leaderboard, player info,
   * health, progress): `widgetFrameAt` of the play at this frame's time. Absent or null until
   * the widgets' sources are loaded; the widgets then show nothing.
   */
  widgets?: WidgetFrame | null;
  /**
   * What `widgets` was worked out from, the same object on every frame of a playback: the
   * fixed part some widgets draw (the strain graph's peaks, the player's name, layout preset and mods,
   * the leaderboard's order). Absent or null as `widgets`.
   */
  widgetSources?: Readonly<WidgetSources> | null;
  /**
   * What the elements in a style pack's style know of the play's past (when events happened,
   * how smoothed numbers changed): worked out once for the play, the same object on every frame
   * of a playback. Absent or null without a play to look at (a result screen): events then
   * never happened.
   */
  packPlay?: LazyPackPlay | null;
  /**
   * The play's score out of a million over time, which a comparison shows: worked out when
   * first read. Absent or null without a play.
   */
  standardisedScores?: (() => readonly ValueEntry[]) | null;
  /**
   * What a style pack reads of the beatmap (its beat, kiai, breaks and settings); the same
   * object on every frame of a playback. Absent or null without a beatmap to look at.
   */
  packBeatmap?: PackBeatmap | null;
}

/** The skin's counters at a time, as the legacy skin animates them. */
export interface CounterViews {
  /** The score the counter has rolled to. */
  score: number;
  combo: ComboView;
}

/** The presses of the keys over the whole play (`recordKeys`). */
export interface KeyHistory {
  /** The left key's presses and the right key's, each in time order. */
  readonly presses: KeyRecord['presses'];
  readonly used: KeyRecord['used'];
  /** Beatmap ms per real ms (the mods' speed). */
  readonly clockRate: number;
}

/** The two keys of the key overlay. */
export interface KeyOverlayState extends KeyState {
  /** `K1`, `K2` or `M1`, `M2`. */
  labels: readonly [string, string];
}

/** One mark of the hit error bar: a recent hit. */
export interface HitErrorMark {
  /** Timing error in beatmap ms, negative when early. */
  offset: number;
  result: HitRecord['result'];
  /** How far the mark has faded, 0 (new) to just under 1. */
  fade: number;
}

export interface HitErrorState {
  /** The unstable rate so far; null before the first hit. */
  unstableRate: number | null;
  /** The recent hits, the latest first. */
  marks: readonly HitErrorMark[];
  /** The distribution of every hit so far; absent where there is no record of the play. */
  bins?: readonly HitBin[];
  /** Where the meter's arrow is: the moving average of the timing errors, beatmap ms. */
  average: number;
}

/** Cursor position in osu! pixels (may lie outside the playfield). */
export interface CursorState {
  x: number;
  y: number;
  /** True while any click key is held; expands the cursor when the skin asks for it. */
  pressed: boolean;
}

/** The Flashlight mod's light (see `playback/flashlight.ts`). */
export interface FlashlightState {
  /** Centre in osu! pixels. */
  x: number;
  y: number;
  /** Radius of the fully lit circle in osu! pixels; it fades out to 1.4 times that. */
  radius: number;
  /** How much darker the lit area is, 0 to 1 (while a slider is followed). */
  dim: number;
}

/** The song progress pie next to the accuracy. */
export interface SongProgressState {
  /** 0-1 through the intro when `intro`, otherwise through the play. */
  progress: number;
  /** Before the first object: the pie shows how much of the intro is left. */
  intro: boolean;
}

/**
 * The countdown to the end of an intro or a break: a number of seconds with a
 * bar below it that shrinks towards its centre.
 */
export interface CountdownState {
  /** Whole seconds left, at least 1. */
  remainingSeconds: number;
  /** Remaining fraction, 1 (full bar) to 0. */
  progress: number;
  /** Opacity, 0-1. */
  alpha: number;
}

/**
 * One-shot events. They are remembered by the renderer per object, so each
 * needs to be passed in one frame only (passing it again is harmless).
 */
interface ShakeNotification {
  type: 'shake';
  /** Index of the hit object to shake. */
  objectIndex: number;
  /** Beatmap time the shake starts at. */
  time: number;
}
export type RenderNotification = ShakeNotification;

/** Everything the renderer needs to draw one frame. */
export interface RenderFrame {
  /** Current beatmap time in milliseconds. May jump in either direction between frames. */
  time: number;
  /** Null hides the cursor and its trail. */
  cursor: CursorState | null;
  /** The Flashlight mod's light; null or absent without the mod. */
  flashlight?: FlashlightState | null;
  hud: HudState;
  /** One state per hit object, indexed like `beatmap.hitObjects`. */
  objects: readonly ObjectPlayState[];
  /** Events that happened since the previous frame; may be omitted or empty. */
  notifications?: readonly RenderNotification[];
  /**
   * Wall-clock time in ms for the few animations that run in real time (the cursor trail);
   * `performance.now()` when absent. An export passes the frame's video time, so that a frame
   * is drawn the same in every run.
   */
  wallTime?: number;
}

/** The options a renderer can change after its creation (`GameRenderer.setLook`). */
export type LookOptions = Pick<
  RendererOptions,
  'backgroundDim' | 'cursorSize' | 'automaticCursorSize'
>;

interface RendererOptions {
  /** Hidden mod: no approach circles, early fade-out, fading slider bodies. */
  hidden: boolean;
  /**
   * lazer's Classic mod without Hidden: circles and slider heads not hit fade out between their
   * Ok and Meh windows (`earlyFadeOf`). False when absent.
   */
  classicFade?: boolean;
  /**
   * lazer's look of a missed slider tick: it fades out after its time. Stable's tick is gone at
   * its time, hit or missed (the game shows only the sound). False when absent.
   */
  fadeMissedTicks?: boolean;
  /** Background dim, 0 (none) to 1 (black). */
  backgroundDim: number;
  /** Size of the cursor, its middle and its trail, 1 being the skin's. 1 when absent. */
  cursorSize?: number;
  /**
   * osu!'s automatic cursor size: `cursorSize` is also scaled by the beatmap's circle size
   * (see `cursorSizeFor`). False when absent.
   */
  automaticCursorSize?: boolean;
  /**
   * Whether 300 judgements are left out. The other judgements still show.
   * This is a renderer option rather than a skin edit, so any skin's hit300
   * image shows again when it is turned off. False when absent.
   */
  hideHit300?: boolean;
}

export interface RendererConfig {
  /**
   * Element the canvas is appended to. The output frame is shown as large
   * as fits inside it, centred (the container should centre its child).
   */
  container: HTMLElement;
  /** Size of the output frame everything is laid out in. */
  frame: FrameSize;
  /**
   * The canvas is exactly `frame`'s size at resolution 1, not fitted to the container (the
   * export, whose video has that size); its content is kept after drawing, to be read back.
   * False when absent.
   */
  fixedSize?: boolean;
  /**
   * Draws with this WebGL renderer (another `GameRenderer`'s, which owns it and its canvas)
   * instead of making one: the playfield of another skin is drawn into the same textures and
   * canvas. The renderer made does not own it, so `destroy` leaves it and `resize` leaves its
   * size and resolution to the owner. Without `fixedSize` it is laid out in its container as the
   * owner is (the player's, which draws the plays of other skins this way).
   */
  sharedRenderer?: WebGLRenderer;
  beatmap: ProcessedBeatmap;
  /** Hit windows of the rules the beatmap is played by: a circle stays until `hit50` after its time. */
  hitWindows: Readonly<HitWindows>;
  skin: SkinResolver;
  /** The images of `skin`, the renderer's own to destroy; loaded when absent. */
  textures?: Promise<SkinTextures> | undefined;
  /**
   * Combo colours to use, `Combo1` first: the result of `resolveComboColours`
   * (the beatmap's when it has any, otherwise the skin's).
   */
  comboColours: readonly Rgb[];
  /** Slider border colour from the beatmap's `[Colours]`; null uses the skin's. */
  sliderBorder?: Rgb | null;
  /** Slider track colour from the beatmap's `[Colours]`; null uses the skin's, then the combo colour. */
  sliderTrackOverride?: Rgb | null;
  /** Background image, null for a plain black background. */
  backgroundUrl: string | null;
  /**
   * Whether the picture includes the background (under its dimming). False for the export and the
   * studio's preview, whose time line draws the background as a clip of its own
   * (`GameRenderer.backgroundPicture` is the loaded texture it draws). True when absent.
   */
  drawBackground?: boolean;
  options: RendererOptions;
  /** The video's look; the playfield alone in the classic theme when absent. */
  video?: VideoLook;
}

/** One look the video's element clips have: what a part is made of. `key` is the part's key. */
export interface PartLook extends ElementLook {
  readonly key: string;
  /** The shape of the video the look is drawn in. */
  readonly shape: FrameShape;
  /** The play whose data it shows; absent: the first. */
  readonly play?: OtherPlay;
  /**
   * The skin environment whose images a part that draws the skin's pictures is made with (the
   * clip's own skin and `Ignore beatmap skin`, as `skinEnvironmentsOf` gives it); absent for a part
   * that draws none. Which renderer holds that environment is `VideoLook.skinOf`'s to say.
   */
  readonly environment?: SkinEnvironment;
}

/**
 * The skin a renderer has loaded: what a part that draws its pictures is made with. `token` names
 * the loaded skin (not the skin: the same skin loaded twice has two), so that a part made with it
 * is made again when it is let go of and loaded anew.
 */
export interface SkinSource {
  readonly token: string;
  readonly textures: SkinTextures;
  readonly ini: SkinIni;
}

/**
 * A look as the player's HUD stacks it: one part for each look on each track (clips of one look on
 * different tracks stand at different places in the stack). `look` is the look's key
 * (`lookKey`), `track` the track's place.
 */
export interface StackedLook extends PartLook {
  readonly look: string;
  readonly track: number;
}

/**
 * How the video looks around the play: the looks of its element clips (what the HUD draws, in
 * which style and with which theme, in the order of the time line's tracks). Without `looks` (no time line yet) only the playfield is drawn.
 */
export interface VideoLook {
  readonly looks?: readonly (PartLook | StackedLook)[];
  /**
   * The loaded skin of an environment a look has (`PartLook.environment`); null where none is
   * loaded (it is on its way, or could not be loaded): the part is made with the renderer's own
   * skin. Without it every part is.
   */
  readonly skinOf?: (environment: SkinEnvironment) => SkinSource | null;
  /** Where the pictures of the elements the user adds come from; the window's by default. */
  readonly media?: AssetMedia;
  /**
   * The moment of the video a live frame at beatmap time `time` shows, asked once a frame: the
   * rest is read at it, and it is the elements' clock (`HudState.videoTime`; frames that carry
   * their own, an export's, keep it). Null, or no clock: the video never shows it.
   */
  readonly clock?: (time: number) => Moment | null;
  /**
   * What the time line shows of each element clip at the video time `at`: the clips there, each
   * as it places itself. The HUD draws a look where a clip of it is (a look with none there is
   * not drawn). Null, or no function: nothing is drawn.
   */
  readonly shown?: ElementsShown;
  /**
   * Where the clip of the moment `moment` puts the playfield then (a rectangle of the 1920x1080
   * reference frame, as a play clip's box is). Null, or no function: its own place.
   */
  readonly playfield?: PlayfieldAt;
  /**
   * The id of the skin of the play shown at a moment (`HudState.skinId`). Absent, or null where
   * none is known: a text writes the name of the video's first skin.
   */
  readonly skinAt?: (moment: Moment | null) => string | null;
  /** What is around the play at a moment. Null, or no function: the renderer's own background. */
  readonly scene?: SceneAt;
}

/** See `VideoLook.playfield`. */
export type PlayfieldAt = (moment: Moment | null) => LayoutRect | null;

/** A moment of the video: its time, ms, and the clip whose play is shown (others may show then too). */
export interface Moment {
  readonly at: number;
  /** Null: the video shows no play then. */
  readonly clip: Readonly<PlayfieldClip | FailClip> | null;
}

export interface PlayMoment extends Moment {
  readonly clip: NonNullable<Moment['clip']>;
}

export interface SceneShown {
  /** The track of the play shown: what is on a higher one lies over it and over a failure effect. */
  readonly track: number;
  /** 0 for none. */
  readonly play: number;
  /** Back to front. */
  readonly backgrounds: readonly BackgroundShown[];
  readonly covers: readonly CoverShown[];
}

export type SceneAt = (moment: Moment | null) => SceneShown | null;

/** An element clip as the time line shows it: its look, its placement and its opacity as drawn. */
export interface ElementShown {
  /** The key of the clip's look (`lookKey`). */
  readonly look: string;
  /** The clip's own values (`HudState.own`); absent: none. */
  readonly own?: OwnValues;
  /** The place of the clip's track (`StackedLook.track`). */
  readonly track: number;
  readonly anchor: Anchor;
  readonly placement: Placement;
  readonly opacity: number;
  readonly side?: DissolveSide;
  /**
   * The time of the moving pictures it shows, ms, as its clip says (`clock` of an element layer):
   * a clip that does not start with the video plays them from its own start, not from the video's.
   */
  readonly clock: number;
  /** The cursor its clip reads (`HudState.cursor`); absent: none. */
  readonly cursor?: PackCursor | null;
}

/** See `VideoLook.shown`: the clips shown by their ids, back to front. */
export type ElementsShown = (at: number | null) => ReadonlyMap<string, ElementShown> | null;

/**
 * What an effect over the gameplay picture may change of a part of it: its vertical offset (down,
 * in pixels of the frame, from where the part is) and its opacity. `destroyed` tells an effect
 * that puts them back that the renderer is already gone.
 */
export interface LookTarget {
  y: number;
  alpha: number;
  readonly destroyed: boolean;
}
