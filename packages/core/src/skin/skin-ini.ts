/**
 * `skin.ini` parser with osu! stable defaults.
 *
 * Only `[General]`, `[Colours]` and `[Fonts]` are read; `[Mania]`,
 * `[CatchTheBeat]` and unknown keys are ignored.
 */

import type { Rgb } from '../types.ts';
import {
  normalizePathSeparators,
  parseKeyValue,
  parseNumber,
  parseRgb,
  parseSectionHeader,
  splitLines,
} from '../text.ts';

/** Numeric value used for `Version: latest`. */
export const SKIN_VERSION_LATEST = 2.7;

/** Version stable assumes when a `skin.ini` exists but does not state one. */
const SKIN_VERSION_UNSPECIFIED = 1.0;

export interface SkinGeneral {
  name: string;
  author: string;
  /** Skin format version; `latest` is represented as {@link SKIN_VERSION_LATEST}. */
  version: number;
  /** Frames per second for animated elements; -1 lets each element decide. */
  animationFramerate: number;
  cursorCentre: boolean;
  cursorExpand: boolean;
  cursorRotate: boolean;
  cursorTrailRotate: boolean;
  hitCircleOverlayAboveNumber: boolean;
  sliderBallFlip: boolean;
  allowSliderBallTint: boolean;
  layeredHitSounds: boolean;
  spinnerFadePlayfield: boolean;
  /** Whether the pitch of the spin sound rises as a spinner fills up. */
  spinnerFrequencyModulate: boolean;
}

export interface SkinColours {
  /** `Combo1`..`Combo8` in ascending index order. Stable's four defaults when the skin defines none. */
  combo: Rgb[];
  sliderBorder: Rgb;
  /** Null means the slider track uses the current combo colour. */
  sliderTrackOverride: Rgb | null;
  sliderBall: Rgb;
  spinnerBackground: Rgb;
  /** The text on the key overlay's keys; black when the skin sets none, as in lazer. */
  inputOverlayText: Rgb;
}

export interface SkinFonts {
  /** Font prefixes use `/` as the path separator (a `\` in the file is converted). */
  hitCirclePrefix: string;
  hitCircleOverlap: number;
  scorePrefix: string;
  scoreOverlap: number;
  comboPrefix: string;
  comboOverlap: number;
}

export interface SkinIni {
  general: SkinGeneral;
  colours: SkinColours;
  fonts: SkinFonts;
}

const MAX_COMBO_COLOURS = 8;

/** Keys whose value is taken verbatim, without trailing-comment stripping. */
const FREE_TEXT_KEYS: ReadonlySet<string> = new Set(['Name', 'Author']);

function defaultComboColours(): Rgb[] {
  return [
    { r: 255, g: 192, b: 0 },
    { r: 0, g: 202, b: 0 },
    { r: 18, g: 124, b: 255 },
    { r: 242, g: 24, b: 57 },
  ];
}

/**
 * The configuration stable uses for a skin folder that has no `skin.ini` at
 * all: every default, with the version treated as `latest`.
 */
export function defaultSkinIni(): SkinIni {
  return {
    general: {
      name: '',
      author: '',
      version: SKIN_VERSION_LATEST,
      animationFramerate: -1,
      cursorCentre: true,
      cursorExpand: true,
      cursorRotate: true,
      cursorTrailRotate: true,
      hitCircleOverlayAboveNumber: true,
      sliderBallFlip: true,
      allowSliderBallTint: false,
      layeredHitSounds: true,
      spinnerFadePlayfield: false,
      spinnerFrequencyModulate: true,
    },
    colours: {
      combo: defaultComboColours(),
      sliderBorder: { r: 255, g: 255, b: 255 },
      sliderTrackOverride: null,
      sliderBall: { r: 2, g: 170, b: 255 },
      spinnerBackground: { r: 100, g: 100, b: 100 },
      inputOverlayText: { r: 0, g: 0, b: 0 },
    },
    fonts: {
      hitCirclePrefix: 'default',
      hitCircleOverlap: -2,
      scorePrefix: 'score',
      scoreOverlap: 0,
      comboPrefix: 'score',
      comboOverlap: 0,
    },
  };
}

function stripInlineComment(line: string): string {
  const idx = line.indexOf('//');
  return idx < 0 ? line : line.slice(0, idx);
}

function parseBool(value: string, fallback: boolean): boolean {
  const n = parseNumber(value, Number.NaN);
  return Number.isNaN(n) ? fallback : n !== 0;
}

function parseVersion(value: string): number {
  if (value.toLowerCase() === 'latest') return SKIN_VERSION_LATEST;
  return parseNumber(value, SKIN_VERSION_UNSPECIFIED);
}

/** Parses the content of a `skin.ini`. Never throws; unknown or malformed lines are ignored. */
export function parseSkinIni(text: string): SkinIni {
  const ini = defaultSkinIni();
  ini.general.version = SKIN_VERSION_UNSPECIFIED;

  const comboColours = new Map<number, Rgb>();
  let section = '';

  for (const rawLine of splitLines(text)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('//')) continue;

    const header = parseSectionHeader(stripInlineComment(line).trim());
    if (header !== null) {
      section = header;
      continue;
    }

    const pair = parseKeyValue(line);
    if (!pair) continue;
    const key = pair[0];
    // Free-text values may legitimately contain "//" (e.g. a URL as the author).
    const value = FREE_TEXT_KEYS.has(key) ? pair[1] : stripInlineComment(pair[1]).trim();

    switch (section) {
      case 'General':
        parseGeneral(ini.general, key, value);
        break;
      case 'Colours':
        parseColours(ini.colours, comboColours, key, value);
        break;
      case 'Fonts':
        parseFonts(ini.fonts, key, value);
        break;
      default:
        break;
    }
  }

  if (comboColours.size > 0) {
    ini.colours.combo = [...comboColours.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, colour]) => colour);
  }

  return ini;
}

function parseGeneral(general: SkinGeneral, key: string, value: string): void {
  switch (key) {
    case 'Name':
      general.name = value;
      break;
    case 'Author':
      general.author = value;
      break;
    case 'Version':
      general.version = parseVersion(value);
      break;
    case 'AnimationFramerate':
      general.animationFramerate = parseNumber(value, general.animationFramerate);
      break;
    case 'CursorCentre':
      general.cursorCentre = parseBool(value, general.cursorCentre);
      break;
    case 'CursorExpand':
      general.cursorExpand = parseBool(value, general.cursorExpand);
      break;
    case 'CursorRotate':
      general.cursorRotate = parseBool(value, general.cursorRotate);
      break;
    case 'CursorTrailRotate':
      general.cursorTrailRotate = parseBool(value, general.cursorTrailRotate);
      break;
    case 'HitCircleOverlayAboveNumber':
    // Stable also accepts this historical misspelling.
    case 'HitCircleOverlayAboveNumer':
      general.hitCircleOverlayAboveNumber = parseBool(value, general.hitCircleOverlayAboveNumber);
      break;
    case 'SliderBallFlip':
      general.sliderBallFlip = parseBool(value, general.sliderBallFlip);
      break;
    case 'AllowSliderBallTint':
      general.allowSliderBallTint = parseBool(value, general.allowSliderBallTint);
      break;
    case 'LayeredHitSounds':
      general.layeredHitSounds = parseBool(value, general.layeredHitSounds);
      break;
    case 'SpinnerFadePlayfield':
      general.spinnerFadePlayfield = parseBool(value, general.spinnerFadePlayfield);
      break;
    case 'SpinnerFrequencyModulate':
      general.spinnerFrequencyModulate = parseBool(value, general.spinnerFrequencyModulate);
      break;
    default:
      break;
  }
}

function parseColours(
  colours: SkinColours,
  comboColours: Map<number, Rgb>,
  key: string,
  value: string,
): void {
  const colour = parseRgb(value);
  if (!colour) return;

  const comboMatch = /^Combo(\d+)$/.exec(key);
  if (comboMatch) {
    const index = Number(comboMatch[1]);
    if (index >= 1 && index <= MAX_COMBO_COLOURS) comboColours.set(index, colour);
    return;
  }

  switch (key) {
    case 'SliderBorder':
      colours.sliderBorder = colour;
      break;
    case 'SliderTrackOverride':
      colours.sliderTrackOverride = colour;
      break;
    case 'SliderBall':
      colours.sliderBall = colour;
      break;
    case 'SpinnerBackground':
      colours.spinnerBackground = colour;
      break;
    case 'InputOverlayText':
      colours.inputOverlayText = colour;
      break;
    default:
      break;
  }
}

function parseFonts(fonts: SkinFonts, key: string, value: string): void {
  switch (key) {
    case 'HitCirclePrefix':
      if (value !== '') fonts.hitCirclePrefix = normalizePathSeparators(value);
      break;
    case 'HitCircleOverlap':
      fonts.hitCircleOverlap = parseNumber(value, fonts.hitCircleOverlap);
      break;
    case 'ScorePrefix':
      if (value !== '') fonts.scorePrefix = normalizePathSeparators(value);
      break;
    case 'ScoreOverlap':
      fonts.scoreOverlap = parseNumber(value, fonts.scoreOverlap);
      break;
    case 'ComboPrefix':
      if (value !== '') fonts.comboPrefix = normalizePathSeparators(value);
      break;
    case 'ComboOverlap':
      fonts.comboOverlap = parseNumber(value, fonts.comboOverlap);
      break;
    default:
      break;
  }
}
