/**
 * What a decoded storyboard is: layers of objects (sprites, animations, a video) and samples; each
 * object holds the commands that move it, packed per property, and the loops and triggers it
 * has. The decoder is in `decode.ts`, the value of a property at a time in `timeline.ts`.
 */

/** The properties a command changes, in the order osu!lazer keeps (and applies) their lists. */
export const PROPERTIES = [
  'x',
  'y',
  'scale',
  'vectorScale',
  'rotation',
  'colour',
  'alpha',
  'blend',
  'flipH',
  'flipV',
] as const;

export type StoryProperty = (typeof PROPERTIES)[number];

/** The index of each property in {@link PROPERTIES}. */
export const PROPERTY_INDEX: Readonly<Record<StoryProperty, number>> = {
  x: 0,
  y: 1,
  scale: 2,
  vectorScale: 3,
  rotation: 4,
  colour: 5,
  alpha: 6,
  blend: 7,
  flipH: 8,
  flipV: 9,
};

/**
 * How many numbers a start or end value of each property takes: two for a vector scale, three for
 * a colour (red, green, blue, 0 to 1), one for the rest. A flip and the blend are 0 or 1 (1 is
 * flipped and additive).
 */
export const PROPERTY_WIDTH: readonly number[] = [1, 1, 1, 2, 1, 3, 1, 1, 1, 1];

/** Numbers before the values in a packed command: start, end, easing. */
export const COMMAND_HEADER = 3;

/**
 * The commands of one property, sorted by start and then end time as osu!lazer keeps them, packed
 * as `[start, end, easing, ...startValue, ...endValue]` one after the other. A command in a loop
 * has the loop's start time added to its times (its first pass).
 */
export interface CommandList {
  readonly width: number;
  readonly count: number;
  readonly data: Float64Array;
}

/** The commands an object runs from some moment on: its own, those of a loop or of a trigger. */
export interface CommandGroup {
  /** One list per property in {@link PROPERTIES} order; null when the group has none. */
  readonly lists: readonly (CommandList | null)[];
  /** The earliest start and the latest end of the commands (`Number.MAX_VALUE`, `-Number.MAX_VALUE` when none). */
  readonly startTime: number;
  readonly endTime: number;
  readonly hasCommands: boolean;
}

/** Commands repeated `totalIterations` times, one pass every `duration` ms. */
export interface LoopGroup extends CommandGroup {
  /** The time the first pass starts at, as written. */
  readonly loopStart: number;
  /** How many times the commands play in all (at least one). */
  readonly totalIterations: number;
  /** The length of one pass: the end of the latest command minus the start of the earliest. */
  readonly duration: number;
}

/** Commands that play when an event happens (read and kept, not played yet). */
export interface TriggerGroup extends CommandGroup {
  readonly triggerName: string;
  readonly triggerStart: number;
  readonly triggerEnd: number;
  readonly groupNumber: number;
}

/** Where on the picture the position is: 0, 0.5 or 1 across and down. */
export interface Origin {
  readonly x: number;
  readonly y: number;
}

export type StoryboardSource = 'beatmap' | 'shared';

export interface AnimationFrames {
  readonly count: number;
  /** ms one frame shows, as osu!lazer converts it for old file versions. */
  readonly delay: number;
  readonly loopOnce: boolean;
}

/** A sprite, an animation or a video: something that has commands and a place on the screen. */
export interface StoryboardObject {
  readonly kind: 'sprite' | 'animation' | 'video';
  /** The layer name: `Video`, `Background`, `Fail`, `Pass`, `Foreground`, `Overlay` or a number. */
  readonly layer: string;
  /** Whether the `.osu` of the difficulty or the `.osb` of the set declared it. */
  readonly source: StoryboardSource;
  /** The picture's file as written, with `/` separators and without quotes. */
  readonly path: string;
  readonly origin: Origin;
  /** The position as declared (before any move command). */
  readonly x: number;
  readonly y: number;
  readonly frames: AnimationFrames | null;
  readonly main: CommandGroup;
  readonly loops: readonly LoopGroup[];
  readonly triggers: readonly TriggerGroup[];
  /** Whether the object is shown at all: it has commands, or it is the video. */
  readonly drawable: boolean;
  /** The first time it is alive, and the last (not included) it is alive until. */
  readonly startTime: number;
  readonly endTimeForDisplay: number;
  /** The end of its commands counting each loop once. */
  readonly endTime: number;
  /** The earliest start of any of its commands; an animation plays from here. */
  readonly earliestTransformTime: number;
  /** The place in the order objects are drawn in, all layers together; 0 is drawn first. */
  readonly order: number;
}

/** A sound a storyboard plays at a time (read and kept). */
export interface StoryboardSample {
  readonly kind: 'sample';
  readonly layer: string;
  readonly source: StoryboardSource;
  readonly path: string;
  readonly time: number;
  /** 0 to 100. */
  readonly volume: number;
}

export type StoryboardElement = StoryboardObject | StoryboardSample;

export interface StoryboardLayer {
  readonly name: string;
  /** A layer with a higher depth is drawn behind one with a lower. */
  readonly depth: number;
  /** Whether what is outside the storyboard's frame is cut off. */
  readonly masking: boolean;
  readonly visibleWhenPassing: boolean;
  readonly visibleWhenFailing: boolean;
  readonly elements: readonly StoryboardElement[];
}

export interface Storyboard {
  /** In the order osu!lazer makes them: Video, Background, Fail, Pass, Foreground, Overlay, then the others. */
  readonly layers: readonly StoryboardLayer[];
  /** The layers from the one drawn first to the one drawn last. */
  readonly drawOrder: readonly StoryboardLayer[];
  /** The version of the `.osu` format the commands were read as. */
  readonly formatVersion: number;
  readonly widescreen: boolean;
  readonly useSkinSprites: boolean;
  /** Every sprite, animation and video, in draw order (`order` is the index). */
  readonly objects: readonly StoryboardObject[];
  /** Whether any sprite or animation can be drawn (a storyboard with only samples or a video cannot). */
  readonly hasVisuals: boolean;
  /** The earliest start and the latest end of the elements that are not videos; null without any. */
  readonly earliestEventTime: number | null;
  readonly latestEventTime: number | null;
}

/** What an object looks like at one time (see `spriteStateAt`). */
export interface SpriteState {
  /** Whether it is drawn: alive, visible enough and at a real place. */
  present: boolean;
  /** The position in the 640 x 480 storyboard plane. */
  x: number;
  y: number;
  /** Clockwise, degrees. */
  rotation: number;
  /** The scale across and down, negative when flipped. */
  scaleX: number;
  scaleY: number;
  /** Where in the picture the position is, after a flip moved it: 0, 0.5 or 1. */
  originX: number;
  originY: number;
  /** 0 to 1 each. */
  red: number;
  green: number;
  blue: number;
  alpha: number;
  additive: boolean;
  /** Which frame of an animation; 0 for a sprite, -1 for an animation without frames (nothing is drawn). */
  frame: number;
}
