/**
 * Synthetic `.osu` beatmap files for tests, made at test time. Nothing here
 * is a third-party asset.
 */

/**
 * The lines of one section: given as an array, they are written verbatim
 * (and replace the defaults); given as key-value pairs, they are merged over
 * the defaults, and a key set to `undefined` leaves a default out.
 */
export type OsuSection = readonly string[] | Readonly<Record<string, string | number | undefined>>;

export interface OsuFileOptions {
  /** The `osu file format v<N>` version. Default: 14. */
  readonly formatVersion?: number;
  /** Default: `StackLeniency: 0` (no stacking). */
  readonly general?: OsuSection;
  /** Default: none. */
  readonly metadata?: OsuSection;
  /** Default: {@link DEFAULT_DIFFICULTY}. */
  readonly difficulty?: OsuSection;
  /** Default: none. */
  readonly events?: readonly string[];
  /** Default: one line, 120 BPM in 4/4 from time 0. */
  readonly timingPoints?: readonly string[];
  /** Default: none. */
  readonly colours?: readonly string[];
  /** Default: none. */
  readonly hitObjects?: readonly string[];
}

const DEFAULT_GENERAL = { StackLeniency: 0 };

/**
 * HP 6, CS 4 (radius 36.48), OD 8, AR 9 (preempt 600), SliderMultiplier 1.4
 * (0.28 px/ms at 120 BPM) and tick rate 1 (a tick every 140 px / 500 ms).
 */
export const DEFAULT_DIFFICULTY = {
  HPDrainRate: 6,
  CircleSize: 4,
  OverallDifficulty: 8,
  ApproachRate: 9,
  SliderMultiplier: 1.4,
  SliderTickRate: 1,
};

/** 120 BPM in 4/4 from time 0, normal sample set at 100 % volume. */
const DEFAULT_TIMING_POINT = '0,500,4,1,0,100,1,0';

function isLines(section: OsuSection): section is readonly string[] {
  return Array.isArray(section);
}

function sectionLines(
  section: OsuSection | undefined,
  defaults: Readonly<Record<string, string | number>>,
  separator: string,
): readonly string[] {
  if (section !== undefined && isLines(section)) return section;
  const values: Record<string, string | number | undefined> = { ...defaults, ...section };
  return Object.entries(values)
    .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
    .map(([key, value]) => `${key}${separator}${value}`);
}

/** Builds the text of a `.osu` file; see {@link OsuFileOptions} for the defaults. */
export function osuFile(options: OsuFileOptions = {}): string {
  const section = (name: string, lines: readonly string[]): string[] => [`[${name}]`, ...lines, ''];
  return [
    `osu file format v${options.formatVersion ?? 14}`,
    '',
    ...section('General', sectionLines(options.general, DEFAULT_GENERAL, ': ')),
    ...(options.metadata ? section('Metadata', sectionLines(options.metadata, {}, ':')) : []),
    ...section('Difficulty', sectionLines(options.difficulty, DEFAULT_DIFFICULTY, ':')),
    ...section('Events', options.events ?? []),
    ...section('TimingPoints', options.timingPoints ?? [DEFAULT_TIMING_POINT]),
    ...(options.colours ? section('Colours', options.colours) : []),
    ...section('HitObjects', options.hitObjects ?? []),
  ].join('\n');
}

export interface SampleOsuFileOptions {
  readonly version?: string;
  readonly mode?: number;
  readonly title?: string;
  readonly audio?: string;
  readonly background?: string;
}

/**
 * A small but complete beatmap with metadata, an audio file and a background,
 * as a beatmap set holds it: two circles, a slider and a spinner, 4 seconds
 * long.
 */
export function sampleOsuFile(options: SampleOsuFileOptions = {}): string {
  const {
    version = 'Easy',
    mode = 0,
    title = 'Test Song',
    audio = 'audio.mp3',
    background = 'bg.jpg',
  } = options;
  return osuFile({
    general: { AudioFilename: audio, Mode: mode, StackLeniency: undefined },
    metadata: { Title: title, Artist: 'Test Artist', Creator: 'Test Mapper', Version: version },
    difficulty: { HPDrainRate: 4, CircleSize: 3.5, OverallDifficulty: 6, ApproachRate: 7 },
    events: [`0,0,"${background}",0,0`],
    hitObjects: [
      '100,100,1000,5,0,0:0:0:0:',
      '200,100,1500,1,0,0:0:0:0:',
      '300,100,2000,2,0,L|400:100,1,100',
      '256,192,3000,12,0,4000,0:0:0:0:',
    ],
  });
}
