/**
 * Turns a parsed beatmap into processed, playable hit objects: times shifted
 * for old formats, slider paths and timing, scoring points, stacking, combo
 * information and resolved hit sounds.
 */

import { clamp } from '../math.ts';
import type { Vec2 } from '../types.ts';
import type { Beatmap, BeatmapDifficulty, HitObjectData, SliderData } from '../beatmap/types.ts';
import { normalizeMods } from '../rules/mods.ts';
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

/** Shallowly writable version of a processed type, for use while building it. */
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** Path lengths below this are treated as zero. */
const ZERO_LENGTH_EPSILON = 1e-7;

function addVec(a: Readonly<Vec2>, b: Readonly<Vec2>): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

function processDifficulty(settings: Readonly<BeatmapDifficulty>): ProcessedDifficulty {
  // Stable clamps the settings to these ranges when loading a beatmap.
  const circleSize = clamp(settings.circleSize, 0, 10);
  const approachRate = clamp(settings.approachRate, 0, 10);
  const overallDifficulty = clamp(settings.overallDifficulty, 0, 10);
  const preempt = approachPreempt(approachRate);
  return {
    circleSize,
    approachRate,
    overallDifficulty,
    hpDrainRate: clamp(settings.hpDrainRate, 0, 10),
    sliderMultiplier: clamp(settings.sliderMultiplier, 0.4, 3.6),
    sliderTickRate: clamp(settings.sliderTickRate, 0.5, 8),
    radius: circleRadius(circleSize),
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
}

function buildSlider(data: SliderData, context: Context): Mutable<Slider> {
  const { beatmap, difficulty, timing, coordinate } = context;
  const time = data.time + context.timeOffset;
  const position = { x: coordinate(clamp(data.x, 0, 512)), y: coordinate(clamp(data.y, 0, 512)) };

  const controlPoints: Vec2[] = [{ x: 0, y: 0 }];
  for (const point of data.curvePoints) {
    controlPoints.push({
      x: coordinate(point.x) - position.x,
      y: coordinate(point.y) - position.y,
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
  const { coordinate, timeOffset } = context;
  const time = data.time + timeOffset;
  switch (data.kind) {
    case 'slider':
      return buildSlider(data, context);
    case 'spinner': {
      // Spinners are always centred, whatever the file says.
      const endTime = Math.max(time, data.endTime + timeOffset);
      return {
        kind: 'spinner',
        ...baseFields(time, endTime, { ...PLAYFIELD_CENTRE }, { ...PLAYFIELD_CENTRE }),
      };
    }
    case 'circle': {
      const position = {
        x: coordinate(clamp(data.x, 0, 512)),
        y: coordinate(clamp(data.y, 0, 512)),
      };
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

/**
 * The difficulty settings as the mods leave them. This is where mods that
 * change the settings (HR, EZ, DA) will apply; none of the supported mods
 * does yet.
 */
function difficultyWithMods(
  settings: Readonly<BeatmapDifficulty>,
  _mods: readonly AppliedMod[],
): Readonly<BeatmapDifficulty> {
  return settings;
}

/**
 * Processes a parsed beatmap into playable hit objects, with the effects of
 * `options.mods` on the beatmap itself. The input is not modified.
 */
export function processBeatmap(beatmap: Beatmap, options: ProcessOptions = {}): ProcessedBeatmap {
  const mods = normalizeMods(options.mods ?? []);
  const timeOffset = beatmap.formatVersion < EARLY_VERSION_LIMIT ? EARLY_VERSION_TIME_OFFSET : 0;
  const difficulty = processDifficulty(difficultyWithMods(beatmap.difficulty, mods));
  const timing = createTimingLookup(beatmap.timingPoints, timeOffset);
  const context: Context = {
    beatmap,
    difficulty,
    timing,
    timeOffset,
    coordinate: beatmap.formatVersion >= FIRST_LAZER_VERSION ? (value) => value : Math.trunc,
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

    const stackHeight = stackables[index]!.stackHeight;
    // Spinners stay centred whatever height the old algorithm gives them.
    const levels = object.kind === 'spinner' ? 0 : stackHeight;
    // `0 * offsetPerLevel` would be -0.
    const shift = levels === 0 ? 0 : levels * offsetPerLevel;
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
    timing,
    breaks,
    hitObjects,
    maxCombo,
  };
}
