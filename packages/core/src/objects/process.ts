/**
 * Turns a parsed beatmap into processed, playable hit objects: times shifted
 * for old formats, slider paths and timing, scoring points, stacking, combo
 * information and resolved hit sounds.
 */

import { clamp } from '../math.ts';
import type { Vec2 } from '../types.ts';
import type { Beatmap, BeatmapDifficulty, HitObjectData, SliderData } from '../beatmap/types.ts';
import { hasMod, modSetting, normalizeMods } from '../rules/mods.ts';
import type { AppliedMod } from '../rules/mods.ts';
import {
  approachFadeIn,
  approachPreempt,
  circleRadius,
  stackOffsetPerLevel,
} from '../rules/difficulty.ts';
import { computeCombos } from './combo.ts';
import { resolveHitSound } from './samples.ts';
import { computeSliderTiming, generateSliderEvents, tailJudgeTime } from './slider-events.ts';
import { createSliderPath, pathPositionAt } from './slider-path.ts';
import { applyStacking } from './stacking.ts';
import { SAMPLE_POINT_LENIENCY, createTimingLookup } from './timing.ts';
import type { TimingLookup } from './timing.ts';
import type {
  HitObject,
  HitSoundInfo,
  ProcessedBeatmap,
  ProcessedDifficulty,
  Slider,
  SliderEvent,
} from './types.ts';

/** Formats before this version have all their times shifted by `EARLY_VERSION_TIME_OFFSET`. */
const EARLY_VERSION_LIMIT = 5;
const EARLY_VERSION_TIME_OFFSET = 24;

/** Formats from this version on are written by lazer and keep fractional coordinates. */
const FIRST_LAZER_VERSION = 128;

const PLAYFIELD_CENTRE: Readonly<Vec2> = { x: 256, y: 192 };
const PLAYFIELD_WIDTH = 512;
const PLAYFIELD_HEIGHT = 384;

/** Shallowly writable version of a processed type, for use while building it. */
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** Path lengths below this are treated as zero. */
const ZERO_LENGTH_EPSILON = 1e-7;

function addVec(a: Readonly<Vec2>, b: Readonly<Vec2>): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

/** The settings clamped to the ranges stable enforces when it loads a beatmap. */
function clampedSettings(settings: Readonly<BeatmapDifficulty>): BeatmapDifficulty {
  return {
    ...settings,
    circleSize: clamp(settings.circleSize, 0, 10),
    approachRate: clamp(settings.approachRate, 0, 10),
    overallDifficulty: clamp(settings.overallDifficulty, 0, 10),
    hpDrainRate: clamp(settings.hpDrainRate, 0, 10),
    sliderMultiplier: clamp(settings.sliderMultiplier, 0.4, 3.6),
    sliderTickRate: clamp(settings.sliderTickRate, 0.5, 8),
  };
}

function processDifficulty(clamped: Readonly<BeatmapDifficulty>): ProcessedDifficulty {
  const preempt = approachPreempt(clamped.approachRate);
  return {
    circleSize: clamped.circleSize,
    approachRate: clamped.approachRate,
    overallDifficulty: clamped.overallDifficulty,
    hpDrainRate: clamped.hpDrainRate,
    sliderMultiplier: clamped.sliderMultiplier,
    sliderTickRate: clamped.sliderTickRate,
    radius: circleRadius(clamped.circleSize),
    preempt,
    fadeIn: approachFadeIn(preempt),
  };
}

/** Fields every object starts with; stacking, combo and sounds are filled in later. */
function baseFields(time: number, endTime: number, position: Vec2, endPosition: Vec2) {
  return {
    index: 0,
    time,
    endTime,
    position,
    endPosition,
    stackHeight: 0,
    stackOffset: { x: 0, y: 0 },
    stackedPosition: { ...position },
    stackedEndPosition: { ...endPosition },
    newCombo: false,
    newComboFlag: false,
    comboNumber: 1,
    comboColourIndex: 0,
    lastInCombo: false,
    hitSound: PLACEHOLDER_SOUND,
  };
}

const PLACEHOLDER_SOUND: HitSoundInfo = {
  hitSound: 0,
  normalSet: 1,
  additionSet: 1,
  index: 0,
  volume: 100,
  filename: '',
};

interface Context {
  beatmap: Beatmap;
  difficulty: ProcessedDifficulty;
  timing: TimingLookup;
  timeOffset: number;
  /** Converts a coordinate from the file to the value stable works with. */
  coordinate: (value: number) => number;
  /** Objects are mirrored left to right (lazer's Mirror). */
  mirroredX: boolean;
  /** Objects are mirrored top to bottom (HR, lazer's Mirror). */
  mirroredY: boolean;
}

/** The playfield position of an object placed at (`x`, `y`) in the file. */
function placedPosition(x: number, y: number, context: Context): Vec2 {
  const { coordinate } = context;
  const placedX = coordinate(clamp(x, 0, 512));
  const placedY = coordinate(clamp(y, 0, 512));
  return {
    x: context.mirroredX ? PLAYFIELD_WIDTH - placedX : placedX,
    y: context.mirroredY ? PLAYFIELD_HEIGHT - placedY : placedY,
  };
}

function buildSlider(data: SliderData, context: Context): Mutable<Slider> {
  const { beatmap, difficulty, timing, coordinate } = context;
  const time = data.time + context.timeOffset;
  const position = placedPosition(data.x, data.y, context);
  const headX = coordinate(clamp(data.x, 0, 512));
  const headY = coordinate(clamp(data.y, 0, 512));

  // Control points are relative to the head; mirroring reflects them about it.
  const controlPoints: Vec2[] = [{ x: 0, y: 0 }];
  for (const point of data.curvePoints) {
    const x = coordinate(point.x) - headX;
    const y = coordinate(point.y) - headY;
    controlPoints.push({
      x: context.mirroredX ? -x : x,
      y: context.mirroredY ? -y : y,
    });
  }
  const path = createSliderPath(
    data.curveType,
    controlPoints,
    data.length > 0 ? data.length : null,
  );

  // A slider without length cannot repeat: stable generated such repeats but
  // never judged them, so they are dropped.
  const slides = path.length <= ZERO_LENGTH_EPSILON ? 1 : data.slides;

  const { velocity, tickDistance } = computeSliderTiming({
    beatLength: timing.timingPointAt(time).beatLength,
    sliderVelocity: timing.sliderVelocityAt(time),
    sliderMultiplier: difficulty.sliderMultiplier,
    sliderTickRate: difficulty.sliderTickRate,
    formatVersion: beatmap.formatVersion,
  });

  const endTime = time + (slides * path.length) / velocity;
  const duration = endTime - time;
  const spanDuration = duration / slides;

  const descriptors = generateSliderEvents(
    time,
    spanDuration,
    velocity,
    tickDistance,
    path.length,
    slides,
  );
  // Stable sort: events with equal times keep their generation order.
  const events: SliderEvent[] = descriptors
    .map((descriptor, order) => ({ descriptor, order }))
    .sort((a, b) => a.descriptor.time - b.descriptor.time || a.order - b.order)
    .map(({ descriptor }) => ({
      ...descriptor,
      stackedPosition: addVec(position, pathPositionAt(path, descriptor.pathProgress)),
    }));

  const endPosition = addVec(position, pathPositionAt(path, slides % 2));

  return {
    kind: 'slider',
    ...baseFields(time, endTime, position, endPosition),
    path,
    slides,
    velocity,
    tickDistance,
    spanDuration,
    duration,
    tailJudgeTime: tailJudgeTime(time, spanDuration, slides),
    events,
    edgeSounds: [],
  };
}

function buildObject(data: HitObjectData, context: Context): Mutable<HitObject> {
  const time = data.time + context.timeOffset;
  switch (data.kind) {
    case 'slider':
      return buildSlider(data, context);
    case 'spinner': {
      // Spinners are always centred, whatever the file says.
      const endTime = Math.max(time, data.endTime + context.timeOffset);
      return {
        kind: 'spinner',
        ...baseFields(time, endTime, { ...PLAYFIELD_CENTRE }, { ...PLAYFIELD_CENTRE }),
      };
    }
    case 'circle': {
      const position = placedPosition(data.x, data.y, context);
      return { kind: 'circle', ...baseFields(time, time, position, { ...position }) };
    }
  }
}

function resolveSounds(object: Mutable<HitObject>, data: HitObjectData, context: Context): void {
  const { timing, beatmap } = context;
  const beatmapSet = beatmap.general.sampleSet;

  if (object.kind !== 'slider' || data.kind !== 'slider') {
    object.hitSound = resolveHitSound(
      { hitSound: data.hitSound, ...data.hitSample },
      timing.samplePointAt(object.endTime + SAMPLE_POINT_LENIENCY),
      beatmapSet,
    );
    return;
  }

  // For sliders stable only honours the sample sets of the object's sample
  // settings; index, volume and filename always come from the timing point.
  const sliderSample = { index: 0, volume: 0, filename: '' };
  object.hitSound = resolveHitSound(
    {
      hitSound: data.hitSound,
      normalSet: data.hitSample.normalSet,
      additionSet: data.hitSample.additionSet,
      ...sliderSample,
    },
    timing.samplePointAt(object.time + SAMPLE_POINT_LENIENCY + 1),
    beatmapSet,
  );

  // A slider whose repeats were dropped keeps its first and last edge.
  const lastEdge = data.edgeSounds.length - 1;
  const edgeSounds: HitSoundInfo[] = [];
  for (let edge = 0; edge <= object.slides; edge++) {
    const source = edge === object.slides ? lastEdge : edge;
    edgeSounds.push(
      resolveHitSound(
        { hitSound: data.edgeSounds[source]!, ...data.edgeSets[source]!, ...sliderSample },
        timing.samplePointAt(object.time + edge * object.spanDuration + SAMPLE_POINT_LENIENCY),
        beatmapSet,
      ),
    );
  }
  object.edgeSounds = edgeSounds;
}

export interface ProcessOptions {
  /** Active mods. Default: none. */
  readonly mods?: readonly AppliedMod[];
}

/** HR multiplies OD, AR and HP by this, EZ by `EASY_RATIO` (as single-precision floats). */
const HARD_ROCK_RATIO = Math.fround(1.4);
/** HR multiplies CS by this instead. */
const HARD_ROCK_CS_RATIO = Math.fround(1.3);
const EASY_RATIO = 0.5;
const MAX_SETTING = 10;
/** The highest setting lazer's Difficulty Adjust allows with `extended_limits`. */
const MAX_EXTENDED_SETTING = 11;

/** The lowest approach rate lazer's Difficulty Adjust allows with `extended_limits`. */
const MIN_EXTENDED_APPROACH_RATE = -10;

/** Lazer's Difficulty Adjust settings and the settings they set. */
const DIFFICULTY_ADJUST_SETTINGS: readonly (readonly [string, keyof BeatmapDifficulty])[] = [
  ['circle_size', 'circleSize'],
  ['approach_rate', 'approachRate'],
  ['overall_difficulty', 'overallDifficulty'],
  ['drain_rate', 'hpDrainRate'],
];

/**
 * The settings lazer's Difficulty Adjust (DA) sets, following
 * `ModDifficultyAdjust` and `OsuModDifficultyAdjust` (Copyright (c) ppy Pty
 * Ltd, MIT Licence): each one given replaces the beatmap's, in single
 * precision, within 0 to 10; with `extended_limits` up to 11, and the
 * approach rate down to -10.
 */
function difficultyAdjusted(
  settings: Readonly<BeatmapDifficulty>,
  mods: readonly AppliedMod[],
): BeatmapDifficulty {
  const extended = modSetting(mods, 'DA', 'extended_limits') === true;
  const max = extended ? MAX_EXTENDED_SETTING : MAX_SETTING;
  const adjusted = { ...settings };
  for (const [name, key] of DIFFICULTY_ADJUST_SETTINGS) {
    const value = modSetting(mods, 'DA', name);
    const min = extended && key === 'approachRate' ? MIN_EXTENDED_APPROACH_RATE : 0;
    if (typeof value === 'number') adjusted[key] = Math.fround(clamp(value, min, max));
  }
  return adjusted;
}

/**
 * The difficulty settings as the mods leave them, following osu!lazer's
 * `ModHardRock`, `OsuModHardRock`, `ModEasy` and `OsuModEasy` (Copyright (c)
 * ppy Pty Ltd, MIT Licence): HR multiplies CS by 1.3 and AR, OD and HP by
 * 1.4, each capped at 10; EZ halves all four; lazer's DA sets them (see
 * `difficultyAdjusted`). The settings are single precision floats in both
 * clients, and so are the products. The file's settings are clamped to
 * their ranges first, as stable does on loading (AR 12 with EZ is AR 5).
 * Without HR, EZ or DA, `file` itself.
 */
export function difficultyWithMods(
  file: Readonly<BeatmapDifficulty>,
  mods: readonly AppliedMod[],
): Readonly<BeatmapDifficulty> {
  if (!hasMod(mods, 'HR') && !hasMod(mods, 'EZ') && !hasMod(mods, 'DA')) return file;
  const settings = clampedSettings(file);
  if (hasMod(mods, 'DA')) return difficultyAdjusted(settings, mods);
  if (hasMod(mods, 'HR')) {
    const harder = (value: number, ratio: number) =>
      Math.min(Math.fround(Math.fround(value) * ratio), MAX_SETTING);
    return {
      ...settings,
      circleSize: harder(settings.circleSize, HARD_ROCK_CS_RATIO),
      approachRate: harder(settings.approachRate, HARD_ROCK_RATIO),
      overallDifficulty: harder(settings.overallDifficulty, HARD_ROCK_RATIO),
      hpDrainRate: harder(settings.hpDrainRate, HARD_ROCK_RATIO),
    };
  }
  const easier = (value: number) => Math.fround(Math.fround(value) * EASY_RATIO);
  return {
    ...settings,
    circleSize: easier(settings.circleSize),
    approachRate: easier(settings.approachRate),
    overallDifficulty: easier(settings.overallDifficulty),
    hpDrainRate: easier(settings.hpDrainRate),
  };
}

/** Lazer's Mirror `reflection` setting: horizontal (the default), vertical or both. */
const MIRROR_REFLECTIONS: readonly (readonly [x: boolean, y: boolean])[] = [
  [true, false],
  [false, true],
  [true, true],
];
const MIRROR_REFLECTION_NAMES = ['horizontal', 'vertical', 'both'];

/**
 * How the mods mirror the objects: HR top to bottom; lazer's Mirror (MR)
 * left to right, top to bottom or both, by its `reflection` setting (lazer
 * writes the index of `OsuModMirror.MirrorType`, sometimes as a string).
 */
function mirroring(mods: readonly AppliedMod[]): { mirroredX: boolean; mirroredY: boolean } {
  if (hasMod(mods, 'HR')) return { mirroredX: false, mirroredY: true };
  if (!hasMod(mods, 'MR')) return { mirroredX: false, mirroredY: false };
  const setting = modSetting(mods, 'MR', 'reflection');
  const name = typeof setting === 'string' ? setting.toLowerCase() : '';
  const index =
    typeof setting === 'number'
      ? setting
      : MIRROR_REFLECTION_NAMES.includes(name)
        ? MIRROR_REFLECTION_NAMES.indexOf(name)
        : Number(setting ?? 0);
  const [mirroredX, mirroredY] = MIRROR_REFLECTIONS[index] ?? MIRROR_REFLECTIONS[0]!;
  return { mirroredX, mirroredY };
}

/**
 * Processes a parsed beatmap into playable hit objects, with the effects of
 * `options.mods` on the beatmap itself: the settings HR, EZ and DA change
 * (see `difficultyWithMods`), and the mirroring of every object by HR (top
 * to bottom) and lazer's Mirror (see `mirroring`), before stacking, as
 * osu!lazer's `OsuModHardRock` and `OsuModMirror` do. The input is not
 * modified.
 */
export function processBeatmap(beatmap: Beatmap, options: ProcessOptions = {}): ProcessedBeatmap {
  const mods = normalizeMods(options.mods ?? []);
  const timeOffset = beatmap.formatVersion < EARLY_VERSION_LIMIT ? EARLY_VERSION_TIME_OFFSET : 0;
  const settings = difficultyWithMods(beatmap.difficulty, mods);
  // The mods' settings are already in range (Difficulty Adjust may go beyond stable's).
  const difficulty = processDifficulty(
    settings === beatmap.difficulty ? clampedSettings(settings) : settings,
  );
  const timing = createTimingLookup(beatmap.timingPoints, timeOffset);
  const context: Context = {
    beatmap,
    difficulty,
    timing,
    timeOffset,
    coordinate: beatmap.formatVersion >= FIRST_LAZER_VERSION ? (value) => value : Math.trunc,
    ...mirroring(mods),
  };

  // Hand-edited files can list objects out of order. Array.prototype.sort is
  // stable, so objects with equal times keep their file order.
  const built = beatmap.hitObjects
    .map((data) => ({ data, object: buildObject(data, context) }))
    .sort((a, b) => a.object.time - b.object.time);
  const hitObjects = built.map(({ object }) => object);

  const breaks = beatmap.events.breaks.map((period) => ({
    startTime: period.startTime + timeOffset,
    endTime: period.endTime + timeOffset,
  }));

  const combos = computeCombos(
    built.map(({ data, object }) => ({
      kind: data.kind,
      time: object.time,
      newCombo: data.newCombo,
      comboColourSkip: data.comboColourSkip,
    })),
    breaks,
  );

  const stackables = hitObjects.map((object) => ({
    kind: object.kind,
    time: object.time,
    endTime: object.endTime,
    position: object.position,
    endPosition: object.endPosition,
    pathEndPosition:
      object.kind === 'slider'
        ? addVec(object.position, pathPositionAt(object.path, 1))
        : object.position,
    stackHeight: 0,
  }));
  applyStacking(
    stackables,
    beatmap.formatVersion,
    difficulty.preempt,
    beatmap.general.stackLeniency,
  );
  const offsetPerLevel = stackOffsetPerLevel(difficulty.radius);

  let maxCombo = 0;
  hitObjects.forEach((object, index) => {
    object.index = index;
    Object.assign(object, combos[index]!);
    object.newComboFlag = built[index]!.data.newCombo;

    const stackHeight = stackables[index]!.stackHeight;
    // Spinners stay centred whatever height the old algorithm gives them.
    const levels = object.kind === 'spinner' ? 0 : stackHeight;
    // `0 * offsetPerLevel` would be -0.
    const shift = levels === 0 ? 0 : levels * offsetPerLevel;
    // With HR the offset keeps its direction (up and left on the flipped
    // playfield): HR replays only match when it does.
    const stackOffset = { x: shift, y: shift };
    object.stackHeight = stackHeight;
    object.stackOffset = stackOffset;
    object.stackedPosition = addVec(object.position, stackOffset);
    object.stackedEndPosition = addVec(object.endPosition, stackOffset);

    if (object.kind === 'slider') {
      object.events = object.events.map((event) => ({
        ...event,
        stackedPosition: addVec(event.stackedPosition, stackOffset),
      }));
      maxCombo += object.events.length;
    } else {
      maxCombo += 1;
    }

    resolveSounds(object, built[index]!.data, context);
  });

  return {
    formatVersion: beatmap.formatVersion,
    timeOffset,
    difficulty,
    baseDifficulty:
      settings === beatmap.difficulty
        ? difficulty
        : processDifficulty(clampedSettings(beatmap.difficulty)),
    timing,
    breaks,
    hitObjects,
    maxCombo,
  };
}
