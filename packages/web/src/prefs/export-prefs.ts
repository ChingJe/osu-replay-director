/**
 * The settings of the Playback and Video export categories that are remembered (part of the
 * prefs, see `prefs.ts`): their shapes, defaults, and how they are read back from storage, where
 * anything may be missing or malformed. Every field that is missing or out of range falls back
 * to its default on its own; the rest is kept.
 *
 * The export defaults are what a new export starts from (the export dialog edits the same copy:
 * what a job is queued with stays as the defaults); the look of an export comes from the player
 * (what the preview shows) and its sound from the project's time line.
 */

import {
  CLASSIC_THEME,
  AAC_BITRATES,
  builtInEncoder,
  DEFAULT_FILE_NAME_TEMPLATE,
  DEFAULT_VIDEO_SETTINGS,
  FFMPEG_VIDEO_ENCODERS,
  FRAME_RATES,
  MAX_TEMPLATE_LENGTH,
  MOTION_BLUR_LIMITS,
  OUTPUT_RESOLUTIONS,
  QUALITY_PRESETS,
  shapedVideo,
  WEBCODECS_CODECS,
  WEBCODECS_HARDWARE,
} from '@ord/core';
import type { EncoderSettings, OutputSettings, SettingsObject, VideoSettings } from '@ord/core';
import { DEFAULT_BACKGROUNDS, DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { TimelineRules } from '@ord/core/edit';
import { optionOr } from './stored-values.ts';

/** The Playback category's defaults for the player. */
export interface PlaybackPrefs {
  /** Background dim behind gameplay, percent (0–100). */
  readonly gameplayDim: number;
  /** Cursor size, 1 being the skin's; 0.5–2, in steps of 0.05. */
  readonly cursorSize: number;
  /**
   * osu!'s automatic cursor size: the cursor also shrinks and grows with the beatmap's circle
   * size (CS after the mods). Off by default, as in osu!.
   */
  readonly automaticCursorSize: boolean;
  /**
   * Audio offset of the preview on this computer, ms (-100–100): positive plays the audio later.
   * Exports are always in sync and ignore it.
   */
  readonly audioOffsetMs: number;
  /**
   * Plays the skin's hit sound samples (or the default ones) instead of those in the beatmap's
   * folder, custom sample indexes and files included; the sample sets, volumes and additions
   * stay the beatmap's, as in osu!. On by default.
   */
  readonly ignoreBeatmapHitsounds: boolean;
  /**
   * Uses the skin's combo and slider colours instead of the beatmap's `[Colours]`, as in
   * osu!. On by default.
   */
  readonly ignoreBeatmapColours: boolean;
  /**
   * Draws only the skin's images, leaving out the skin elements in the beatmap's folder, as
   * osu!'s "ignore beatmap skin". On by default.
   */
  readonly ignoreBeatmapSkin: boolean;
  /**
   * Skips the intro at the start of a playback, as pressing skip at once would (where the
   * beatmap has an intro to skip). Exports start their gameplay at the same point. On by
   * default.
   */
  readonly skipIntro: boolean;
  /**
   * Shows the beatmap's own video behind the gameplay: new projects get it as a clip of their
   * own, and the player draws it. On by default; a beatmap in the library has its video only when
   * it was imported with it.
   */
  readonly beatmapVideo: boolean;
  /**
   * Draws the beatmap's storyboard: new projects get it as a clip of its own when the beatmap has
   * one. On by default.
   */
  readonly beatmapStoryboard: boolean;
}

export const DEFAULT_PLAYBACK_PREFS: PlaybackPrefs = Object.freeze({
  gameplayDim: Math.round(DEFAULT_BACKGROUNDS.gameplay.dim * 100),
  cursorSize: 1,
  automaticCursorSize: false,
  audioOffsetMs: 0,
  ignoreBeatmapHitsounds: true,
  ignoreBeatmapColours: true,
  ignoreBeatmapSkin: true,
  skipIntro: true,
  beatmapVideo: true,
  beatmapStoryboard: true,
});

/** The accent of the classic theme (Sky). */
const DEFAULT_ACCENT = CLASSIC_THEME.accent;

/** The Video export category: what a new export starts from. */
export interface ExportPrefs {
  readonly video: VideoSettings;
  readonly output: OutputSettings;
  readonly youtubeFiles: boolean;
  /**
   * The rules a new project's time line is laid out by (the cards, the failure, the music, the
   * mix). Only the fields the Settings page edits are kept in the settings file, see
   * {@link editableTimelineRules}; the rest are the program's defaults.
   */
  readonly timeline: TimelineRules;
  /** The accent colour of the classic theme the cards and widgets are drawn in, `#rrggbb` (lower case). */
  readonly accent: string;
}

export const DEFAULT_EXPORT_PREFS: ExportPrefs = Object.freeze({
  video: DEFAULT_VIDEO_SETTINGS,
  output: Object.freeze({ folder: null, fileNameTemplate: DEFAULT_FILE_NAME_TEMPLATE }),
  youtubeFiles: false,
  timeline: DEFAULT_TIMELINE_RULES,
  accent: DEFAULT_ACCENT,
});

/** The settings the export dialog edits, which stay as the user left them when a job is queued. */
export interface ExportSettingsChoice {
  readonly video: VideoSettings;
  readonly output: Pick<OutputSettings, 'folder' | 'fileNameTemplate'>;
  readonly youtubeFiles: boolean;
}

/** `prefs` with the Video export settings the dialog was queued with; the rest is kept. */
export function withExportChoice<T extends { readonly export: ExportPrefs }>(
  prefs: T,
  choice: ExportSettingsChoice,
): T {
  const { output, youtubeFiles } = choice;
  return {
    ...prefs,
    export: {
      ...prefs.export,
      // The settings keep one size for both shapes: that of a 16:9 video.
      video: structuredClone(shapedVideo(choice.video, 'horizontal')),
      output: {
        ...prefs.export.output,
        folder: output.folder,
        fileNameTemplate: output.fileNameTemplate,
      },
      youtubeFiles,
    },
  };
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** `value` when it is a finite number within `[min, max]`, else `fallback` (never clamped). */
function inRange(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : fallback;
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * The dim 0.4.1 and earlier stored, `backgroundDim`. Their default, 70, stands for no choice, so
 * it reads as today's default.
 */
function releasedDim(value: unknown): number {
  const { gameplayDim } = DEFAULT_PLAYBACK_PREFS;
  return value === 70 ? gameplayDim : inRange(value, 0, 100, gameplayDim);
}

/** Reads the Playback category's prefs. */
export function parsePlaybackPrefs(value: unknown): PlaybackPrefs {
  const source = record(value);
  const fallback = DEFAULT_PLAYBACK_PREFS;
  return {
    gameplayDim: inRange(source.gameplayDim, 0, 100, releasedDim(source.backgroundDim)),
    cursorSize: inRange(source.cursorSize, 0.5, 2, fallback.cursorSize),
    automaticCursorSize: flag(source.automaticCursorSize, fallback.automaticCursorSize),
    audioOffsetMs: inRange(source.audioOffsetMs, -100, 100, fallback.audioOffsetMs),
    ignoreBeatmapHitsounds: flag(source.ignoreBeatmapHitsounds, fallback.ignoreBeatmapHitsounds),
    ignoreBeatmapColours: flag(source.ignoreBeatmapColours, fallback.ignoreBeatmapColours),
    ignoreBeatmapSkin: flag(source.ignoreBeatmapSkin, fallback.ignoreBeatmapSkin),
    skipIntro: flag(source.skipIntro, fallback.skipIntro),
    beatmapVideo: flag(source.beatmapVideo, fallback.beatmapVideo),
    beatmapStoryboard: flag(source.beatmapStoryboard, fallback.beatmapStoryboard),
  };
}

function parseEncoder(value: unknown): EncoderSettings {
  const source = record(value);
  const fallback = DEFAULT_VIDEO_SETTINGS.encoder;
  if (source.kind === 'ffmpeg') {
    return {
      kind: 'ffmpeg',
      encoder: optionOr(FFMPEG_VIDEO_ENCODERS, source.encoder, 'libx264'),
      audioBitrate: optionOr(AAC_BITRATES, source.audioBitrate, 256_000),
    };
  }
  if (source.kind === 'webcodecs') {
    const codec = fallback.kind === 'webcodecs' ? fallback.codec : 'h264';
    return builtInEncoder(
      optionOr(WEBCODECS_CODECS, source.codec, codec),
      optionOr(WEBCODECS_HARDWARE, source.hardware, 'auto'),
    );
  }
  return { ...fallback };
}

function parseVideo(value: unknown): VideoSettings {
  const source = record(value);
  const fallback = DEFAULT_VIDEO_SETTINGS;
  const size = OUTPUT_RESOLUTIONS.find(
    ({ width, height }) => width === source.width && height === source.height,
  ) ?? { width: fallback.width, height: fallback.height };
  const blur = record(source.motionBlur);
  const { frames, shutter } = MOTION_BLUR_LIMITS;
  const blurFrames = inRange(blur.frames, frames.min, frames.max, fallback.motionBlur.frames);
  return {
    width: size.width,
    height: size.height,
    fps: optionOr(FRAME_RATES, source.fps, fallback.fps),
    quality: optionOr(QUALITY_PRESETS, source.quality, fallback.quality),
    motionBlur: {
      enabled: flag(blur.enabled, fallback.motionBlur.enabled),
      frames: Number.isInteger(blurFrames) ? blurFrames : fallback.motionBlur.frames,
      shutter: inRange(blur.shutter, shutter.min, shutter.max, fallback.motionBlur.shutter),
    },
    encoder: parseEncoder(source.encoder),
  };
}

function parseOutput(value: unknown): OutputSettings {
  const source = record(value);
  const { folder, fileNameTemplate } = source;
  return {
    folder:
      typeof folder === 'string' && folder.length > 0 && !folder.includes('\0') ? folder : null,
    fileNameTemplate:
      typeof fileNameTemplate === 'string' &&
      fileNameTemplate.length > 0 &&
      fileNameTemplate.length <= MAX_TEMPLATE_LENGTH &&
      !fileNameTemplate.includes('\0')
        ? fileNameTemplate
        : DEFAULT_FILE_NAME_TEMPLATE,
  };
}

/**
 * Reads the rules new projects are laid out by. Only what the Settings page can change is
 * taken from the file: the music at the start and whether the mix is normalized. Everything else
 * is the program's default, whatever an older settings file holds.
 */
function parseTimelineRules(value: unknown): ExportPrefs['timeline'] {
  const source = record(value);
  const fallback = DEFAULT_TIMELINE_RULES;
  const intro = record(source.intro);
  const master = record(record(source.mix).master);
  return {
    ...fallback,
    intro: {
      ...fallback.intro,
      music: optionOr(['preview', 'none'] as const, intro.music, fallback.intro.music),
    },
    mix: {
      ...fallback.mix,
      master: {
        ...fallback.mix.master,
        normalize: flag(master.normalize, fallback.mix.master.normalize),
      },
    },
  };
}

/** The fields of the rules that are kept in the settings file: the ones the Settings page edits. */
export function editableTimelineRules(rules: TimelineRules): SettingsObject {
  return {
    intro: { music: rules.intro.music },
    mix: { master: { normalize: rules.mix.master.normalize } },
  };
}

function parseAccent(value: unknown): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value) ? value : DEFAULT_ACCENT;
}

/** Reads the Video export category's prefs. */
export function parseExportPrefs(value: unknown): ExportPrefs {
  const source = record(value);
  return {
    video: parseVideo(source.video),
    output: parseOutput(source.output),
    youtubeFiles: flag(source.youtubeFiles, DEFAULT_EXPORT_PREFS.youtubeFiles),
    timeline: parseTimelineRules(source.timeline),
    accent: parseAccent(source.accent),
  };
}
