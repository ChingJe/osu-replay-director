/**
 * `.osu` file parser.
 *
 * Targets format v14 and tolerates older files by filling in defaults for
 * fields that are missing. Malformed lines are skipped rather than failing the
 * whole file; only a missing format header is treated as "not a beatmap".
 */

import { SampleSet } from '../types.ts';
import type { Rgb } from '../types.ts';
import {
  normalizePathSeparators,
  parseInteger,
  parseKeyValue,
  parseNumber,
  parseRgb,
  parseSectionHeader,
  splitLines,
} from '../text.ts';
import type {
  Beatmap,
  HitObjectData,
  HitSample,
  SliderCurveSegment,
  SliderEdgeSet,
  TimingPoint,
} from './types.ts';

export class BeatmapParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BeatmapParseError';
  }
}

/** Bits of the hit object `type` field. */
const TYPE_CIRCLE = 1;
const TYPE_SLIDER = 2;
const TYPE_NEW_COMBO = 4;
const TYPE_SPINNER = 8;
const TYPE_COLOUR_SKIP_MASK = 0b0111_0000;
const TYPE_COLOUR_SKIP_SHIFT = 4;

/** Formats from this version on are written by osu!lazer. */
export const FIRST_LAZER_VERSION = 128;

/** Upper bound on slider traversals; guards against absurd values in broken files. */
const MAX_SLIDES = 9000;

/** An object with a position, a control point or a length beyond this is dropped, osu! pixels. */
const MAX_DISTANCE = 1_000_000;

const HEADER_PATTERN = /^osu file format v(\d+)/;

function createEmptyBeatmap(formatVersion: number): Beatmap {
  return {
    formatVersion,
    general: {
      audioFilename: '',
      audioLeadIn: 0,
      previewTime: -1,
      sampleSet: SampleSet.Normal,
      stackLeniency: 0.7,
      mode: 0,
    },
    metadata: {
      title: '',
      titleUnicode: '',
      artist: '',
      artistUnicode: '',
      creator: '',
      version: '',
      beatmapId: null,
      beatmapSetId: null,
    },
    difficulty: {
      hpDrainRate: 5,
      circleSize: 5,
      overallDifficulty: 5,
      approachRate: 5,
      sliderMultiplier: 1.4,
      sliderTickRate: 1,
    },
    events: { background: null, video: null, breaks: [] },
    timingPoints: [],
    colours: { combo: [], sliderBorder: null, sliderTrackOverride: null },
    hitObjects: [],
  };
}

/** Parses the content of a `.osu` file. Throws {@link BeatmapParseError} when it has no format header. */
export function parseBeatmap(text: string): Beatmap {
  const lines = splitLines(text);

  let lineIndex = 0;
  let formatVersion: number | null = null;
  for (; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex]!.trim();
    if (line === '') continue;
    const match = HEADER_PATTERN.exec(line);
    if (match) formatVersion = Number(match[1]);
    lineIndex++;
    break;
  }
  if (formatVersion === null) {
    throw new BeatmapParseError('Missing "osu file format" header');
  }

  const beatmap = createEmptyBeatmap(formatVersion);
  const comboColours = new Map<number, Rgb>();
  let approachRateSeen = false;
  let section = '';

  for (; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex]!.trim();
    if (line === '' || line.startsWith('//')) continue;

    const header = parseSectionHeader(line);
    if (header !== null) {
      section = header;
      continue;
    }

    switch (section) {
      case 'General':
        parseGeneralLine(beatmap, line);
        break;
      case 'Metadata':
        parseMetadataLine(beatmap, line);
        break;
      case 'Difficulty':
        if (parseDifficultyLine(beatmap, line)) approachRateSeen = true;
        break;
      case 'Events':
        parseEventLine(beatmap, line);
        break;
      case 'TimingPoints': {
        const point = parseTimingPoint(line);
        if (point) beatmap.timingPoints.push(point);
        break;
      }
      case 'Colours':
        parseColourLine(beatmap, comboColours, line);
        break;
      case 'HitObjects': {
        const object = parseHitObject(line, formatVersion);
        if (object) beatmap.hitObjects.push(object);
        break;
      }
      default:
        break;
    }
  }

  if (!approachRateSeen) {
    beatmap.difficulty.approachRate = beatmap.difficulty.overallDifficulty;
  }
  beatmap.colours.combo = [...comboColours.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, colour]) => colour);

  return beatmap;
}

function toSampleSet(value: number): SampleSet {
  return value === 1 || value === 2 || value === 3 ? value : SampleSet.None;
}

function parseSampleSetName(value: string): SampleSet {
  switch (value.toLowerCase()) {
    case 'normal':
      return SampleSet.Normal;
    case 'soft':
      return SampleSet.Soft;
    case 'drum':
      return SampleSet.Drum;
    default:
      return SampleSet.None;
  }
}

function parseGeneralLine(beatmap: Beatmap, line: string): void {
  const pair = parseKeyValue(line);
  if (!pair) return;
  const [key, value] = pair;
  const general = beatmap.general;
  switch (key) {
    case 'AudioFilename':
      general.audioFilename = normalizePathSeparators(value);
      break;
    case 'AudioLeadIn':
      general.audioLeadIn = parseNumber(value, general.audioLeadIn);
      break;
    case 'PreviewTime':
      general.previewTime = parseInteger(value, general.previewTime);
      break;
    case 'SampleSet':
      general.sampleSet = parseSampleSetName(value);
      break;
    case 'StackLeniency':
      general.stackLeniency = parseNumber(value, general.stackLeniency);
      break;
    case 'Mode':
      general.mode = parseInteger(value, general.mode);
      break;
    default:
      break;
  }
}

/** An id on the osu! website as a `.osu` file gives it; null for none (-1, 0, not a number). */
function onlineId(value: string): number | null {
  const id = Number(value.trim());
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function parseMetadataLine(beatmap: Beatmap, line: string): void {
  const pair = parseKeyValue(line);
  if (!pair) return;
  const [key, value] = pair;
  const metadata = beatmap.metadata;
  switch (key) {
    case 'Title':
      metadata.title = value;
      break;
    case 'TitleUnicode':
      metadata.titleUnicode = value;
      break;
    case 'Artist':
      metadata.artist = value;
      break;
    case 'ArtistUnicode':
      metadata.artistUnicode = value;
      break;
    case 'Creator':
      metadata.creator = value;
      break;
    case 'Version':
      metadata.version = value;
      break;
    case 'BeatmapID':
      metadata.beatmapId = onlineId(value);
      break;
    case 'BeatmapSetID':
      metadata.beatmapSetId = onlineId(value);
      break;
    default:
      break;
  }
}

/** Returns true when the line set `ApproachRate`. */
function parseDifficultyLine(beatmap: Beatmap, line: string): boolean {
  const pair = parseKeyValue(line);
  if (!pair) return false;
  const [key, value] = pair;
  const difficulty = beatmap.difficulty;
  switch (key) {
    case 'HPDrainRate':
      difficulty.hpDrainRate = parseNumber(value, difficulty.hpDrainRate);
      return false;
    case 'CircleSize':
      difficulty.circleSize = parseNumber(value, difficulty.circleSize);
      return false;
    case 'OverallDifficulty':
      difficulty.overallDifficulty = parseNumber(value, difficulty.overallDifficulty);
      return false;
    case 'ApproachRate': {
      const parsed = parseNumber(value, Number.NaN);
      if (Number.isNaN(parsed)) return false;
      difficulty.approachRate = parsed;
      return true;
    }
    case 'SliderMultiplier':
      difficulty.sliderMultiplier = parseNumber(value, difficulty.sliderMultiplier);
      return false;
    case 'SliderTickRate':
      difficulty.sliderTickRate = parseNumber(value, difficulty.sliderTickRate);
      return false;
    default:
      return false;
  }
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * The extensions of video files osu!lazer accepts for a beatmap's video (its `SupportedExtensions`,
 * MIT license). A `Video` event naming any other file is an old beatmap that used the video type
 * for its background picture.
 */
const VIDEO_EXTENSIONS: readonly string[] = [
  '.mp4',
  '.mov',
  '.avi',
  '.flv',
  '.mpg',
  '.wmv',
  '.m4v',
];

/** Whether a file name has the extension of a video osu!lazer plays. */
export function isVideoFile(filename: string): boolean {
  const dot = filename.lastIndexOf('.');
  return dot >= 0 && VIDEO_EXTENSIONS.includes(filename.slice(dot).toLowerCase());
}

/**
 * Handles background, video and break events; every other event type is ignored. The video and
 * background events follow osu!lazer's decoders (MIT license): `Video,<offset>,"<file>"` or
 * `1,<offset>,"<file>"`; a `Video` event whose file is no video replaces the background picture.
 */
function parseEventLine(beatmap: Beatmap, line: string): void {
  const parts = line.split(',');
  const type = parts[0]!.trim();
  if (type === '1' || type === 'Video') {
    if (parts.length < 3) return;
    const filename = normalizePathSeparators(unquote(parts[2]!));
    if (filename === '') return;
    if (isVideoFile(filename)) {
      beatmap.events.video = { filename, offset: Math.trunc(parseNumber(parts[1], 0)) };
    } else {
      beatmap.events.background = { filename, xOffset: 0, yOffset: 0 };
    }
  } else if (type === '0' || type === 'Background') {
    if (parts.length < 3) return;
    const filename = normalizePathSeparators(unquote(parts[2]!));
    if (filename === '') return;
    beatmap.events.background = {
      filename,
      xOffset: parseNumber(parts[3], 0),
      yOffset: parseNumber(parts[4], 0),
    };
  } else if (type === '2' || type === 'Break') {
    const startTime = parseNumber(parts[1], Number.NaN);
    const endTime = parseNumber(parts[2], Number.NaN);
    if (Number.isNaN(startTime) || Number.isNaN(endTime)) return;
    beatmap.events.breaks.push({ startTime, endTime });
  }
}

function parseTimingPoint(line: string): TimingPoint | null {
  const parts = line.split(',');
  const time = parseNumber(parts[0], Number.NaN);
  const beatLength = parseNumber(parts[1], Number.NaN);
  const uninherited = parseInteger(parts[6], 1) !== 0;
  if (Number.isNaN(time)) return null;
  // Some beatmaps write NaN on a green line on purpose (see `TimingPoint.beatLength`).
  if (Number.isNaN(beatLength) && (uninherited || !/^[+-]?nan$/i.test(parts[1]!.trim())))
    return null;
  return {
    time,
    beatLength,
    meter: parseInteger(parts[2], 4),
    sampleSet: toSampleSet(parseInteger(parts[3], 0)),
    sampleIndex: parseInteger(parts[4], 0),
    volume: parseInteger(parts[5], 100),
    uninherited,
    effects: parseInteger(parts[7], 0),
  };
}

function parseColourLine(beatmap: Beatmap, comboColours: Map<number, Rgb>, line: string): void {
  const pair = parseKeyValue(line);
  if (!pair) return;
  const [key, value] = pair;
  const colour = parseRgb(value);
  if (!colour) return;

  const comboMatch = /^Combo(\d+)$/.exec(key);
  if (comboMatch) {
    comboColours.set(Number(comboMatch[1]), colour);
  } else if (key === 'SliderBorder') {
    beatmap.colours.sliderBorder = colour;
  } else if (key === 'SliderTrackOverride') {
    beatmap.colours.sliderTrackOverride = colour;
  }
}

function parseHitSample(value: string | undefined): HitSample {
  const parts = value === undefined ? [] : value.split(':');
  return {
    normalSet: toSampleSet(parseInteger(parts[0], 0)),
    additionSet: toSampleSet(parseInteger(parts[1], 0)),
    index: parseInteger(parts[2], 0),
    volume: parseInteger(parts[3], 0),
    filename: (parts[4] ?? '').trim(),
  };
}

function isTooFar(distance: number): boolean {
  return Math.abs(distance) > MAX_DISTANCE;
}

/**
 * The start of a curve segment (`L`, `B3`), without its points; null for anything else. The
 * degree counts only when `segmented` (see {@link parseCurve}).
 */
function parseCurveType(token: string, segmented: boolean): SliderCurveSegment | null {
  const type = token.charAt(0).toUpperCase();
  if (type !== 'L' && type !== 'P' && type !== 'B' && type !== 'C') return null;
  const degree = segmented && type === 'B' ? parseInteger(token.slice(1), 0) : 0;
  return { type, ...(degree > 0 && { degree }), points: [] };
}

/**
 * `<type>|x:y|x:y|...`. From format v128 on the type may change part way and a bezier may have a
 * degree, as osu!lazer's `ConvertHitObjectParser` reads them; in the formats before, the first
 * type is that of the whole curve. Null when the curve cannot be read.
 */
function parseCurve(value: string, formatVersion: number): SliderCurveSegment[] | null {
  const segmented = formatVersion >= FIRST_LAZER_VERSION;
  const [first, ...tokens] = value.split('|');
  const head = parseCurveType(first!.trim(), segmented);
  if (head === null) return null;
  const curve = [head];
  for (const token of tokens) {
    const segment = segmented ? parseCurveType(token.trim(), segmented) : null;
    if (segment !== null) {
      curve.push(segment);
      continue;
    }
    const coords = token.split(':');
    if (coords.length !== 2) continue;
    const x = parseNumber(coords[0], Number.NaN);
    const y = parseNumber(coords[1], Number.NaN);
    if (Number.isNaN(x) || Number.isNaN(y)) continue;
    if (isTooFar(x) || isTooFar(y)) return null;
    curve.at(-1)!.points.push({ x, y });
  }
  // A later segment without a point has nowhere to start.
  return curve.slice(1).some((segment) => segment.points.length === 0) ? null : curve;
}

function parseHitObject(line: string, formatVersion: number): HitObjectData | null {
  const parts = line.split(',');
  const x = parseNumber(parts[0], Number.NaN);
  const y = parseNumber(parts[1], Number.NaN);
  const time = parseNumber(parts[2], Number.NaN);
  const type = parseInteger(parts[3], Number.NaN);
  if (Number.isNaN(x) || Number.isNaN(y) || Number.isNaN(time) || Number.isNaN(type)) {
    return null;
  }
  if (isTooFar(x) || isTooFar(y)) return null;

  const common = {
    x,
    y,
    time,
    newCombo: (type & TYPE_NEW_COMBO) !== 0,
    comboColourSkip: (type & TYPE_COLOUR_SKIP_MASK) >> TYPE_COLOUR_SKIP_SHIFT,
    hitSound: parseInteger(parts[4], 0),
  };

  if (type & TYPE_CIRCLE) {
    return { kind: 'circle', ...common, hitSample: parseHitSample(parts[5]) };
  }

  if (type & TYPE_SLIDER) {
    if (parts[5] === undefined) return null;
    const curve = parseCurve(parts[5], formatVersion);
    if (!curve) return null;

    const slides = Math.min(MAX_SLIDES, Math.max(1, parseInteger(parts[6], 1)));
    const length = Math.max(0, parseNumber(parts[7], 0));
    if (isTooFar(length)) return null;
    const hitSample = parseHitSample(parts[10]);

    const edgeSoundTokens = parts[8] ? parts[8].split('|') : [];
    const edgeSetTokens = parts[9] ? parts[9].split('|') : [];
    const edgeSounds: number[] = [];
    const edgeSets: SliderEdgeSet[] = [];
    for (let edge = 0; edge <= slides; edge++) {
      edgeSounds.push(parseInteger(edgeSoundTokens[edge], common.hitSound));

      const setToken = edgeSetTokens[edge];
      if (setToken === undefined) {
        edgeSets.push({ normalSet: hitSample.normalSet, additionSet: hitSample.additionSet });
      } else {
        const sets = setToken.split(':');
        edgeSets.push({
          normalSet: toSampleSet(parseInteger(sets[0], 0)),
          additionSet: toSampleSet(parseInteger(sets[1], 0)),
        });
      }
    }

    return {
      kind: 'slider',
      ...common,
      hitSample,
      curve,
      slides,
      length,
      edgeSounds,
      edgeSets,
    };
  }

  if (type & TYPE_SPINNER) {
    const endTime = parseNumber(parts[5], Number.NaN);
    if (Number.isNaN(endTime)) return null;
    return { kind: 'spinner', ...common, endTime, hitSample: parseHitSample(parts[6]) };
  }

  // Mania hold notes and unknown types are not part of osu!standard.
  return null;
}
