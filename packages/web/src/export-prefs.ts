/**
 * The settings of the Playback and Video export categories that are remembered (part of the
 * prefs, see `prefs.ts`): their shapes, defaults, and how they are read back from storage, where
 * anything may be missing or malformed. Every field that is missing or out of range falls back
 * to its default on its own; the rest is kept.
 *
 * The export defaults are what a new export starts from (the export dialog may change them for
 * one job); the look and the volumes of an export come from the player (what the preview shows).
 */

import {
  AAC_BITRATES,
  DEFAULT_AUDIO_MIX,
  DEFAULT_FILE_NAME_TEMPLATE,
  DEFAULT_SCENE_STYLE,
  DEFAULT_VIDEO_SETTINGS,
  FFMPEG_VIDEO_ENCODERS,
  FRAME_RATES,
  MAX_TEMPLATE_LENGTH,
  MOTION_BLUR_LIMITS,
  OUTPUT_RESOLUTIONS,
  QUALITY_PRESETS,
  TARGET_LUFS_LIMITS,
  WEBCODECS_CODECS,
} from '@ord/core';
import type {
  AudioSettings,
  EncoderSettings,
  OutputSettings,
  SceneStyle,
  VideoSettings,
} from '@ord/core';
import {
  DEFAULT_MIX_RULES,
  DEFAULT_TIMELINE_RULES,
  FAILURE_STYLES,
  FAIL_CLIP_LIMITS,
  HUD_CONTINUITY,
  SCENE_CLIP_LIMITS,
  VOLUME_LIMITS,
  checkTimelineRules,
} from '@ord/core/edit';
import type { CardRule, TimelineRules } from '@ord/core/edit';

/** The Playback category's defaults for the player. */
export interface PlaybackPrefs {
  /** Background dim behind gameplay, percent (0–100); 70 by default. */
  readonly backgroundDim: number;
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
   * stay the beatmap's, as in osu!. Off by default.
   */
  readonly ignoreBeatmapHitsounds: boolean;
  /**
   * Uses the skin's combo and slider colours instead of the beatmap's `[Colours]`, as in
   * osu!. Off by default.
   */
  readonly ignoreBeatmapColours: boolean;
  /**
   * Draws only the skin's images, leaving out the skin elements in the beatmap's folder, as
   * osu!'s "ignore beatmap skin". Off by default (the beatmap's elements are drawn).
   */
  readonly ignoreBeatmapSkin: boolean;
  /**
   * Skips the intro at the start of a playback, as pressing skip at once would (where the
   * beatmap has an intro to skip). Exports start their gameplay at the same point. On by
   * default.
   */
  readonly skipIntro: boolean;
}

export const DEFAULT_PLAYBACK_PREFS: PlaybackPrefs = Object.freeze({
  backgroundDim: 70,
  cursorSize: 1,
  automaticCursorSize: false,
  audioOffsetMs: 0,
  ignoreBeatmapHitsounds: false,
  ignoreBeatmapColours: false,
  ignoreBeatmapSkin: false,
  skipIntro: true,
});

/** The Video export category: what a new export starts from. */
export interface ExportPrefs {
  readonly video: VideoSettings;
  /** The audio settings but the volumes (those are the player's). */
  readonly audio: Omit<AudioSettings, 'music' | 'effects'>;
  readonly output: OutputSettings;
  /** The rules a new project's time line is laid out by (the cards, the failure, the music). */
  readonly timeline: TimelineRules;
  readonly scenes: SceneStyle;
}

export const DEFAULT_EXPORT_PREFS: ExportPrefs = Object.freeze({
  video: DEFAULT_VIDEO_SETTINGS,
  audio: DEFAULT_AUDIO_MIX,
  output: Object.freeze({ folder: null, fileNameTemplate: DEFAULT_FILE_NAME_TEMPLATE }),
  timeline: DEFAULT_TIMELINE_RULES,
  scenes: DEFAULT_SCENE_STYLE,
});

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function oneOf<T>(options: readonly T[], value: unknown, fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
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

/** Reads the Playback category's prefs. */
export function parsePlaybackPrefs(value: unknown): PlaybackPrefs {
  const source = record(value);
  const fallback = DEFAULT_PLAYBACK_PREFS;
  return {
    backgroundDim: inRange(source.backgroundDim, 0, 100, fallback.backgroundDim),
    cursorSize: inRange(source.cursorSize, 0.5, 2, fallback.cursorSize),
    automaticCursorSize: flag(source.automaticCursorSize, fallback.automaticCursorSize),
    audioOffsetMs: inRange(source.audioOffsetMs, -100, 100, fallback.audioOffsetMs),
    ignoreBeatmapHitsounds: flag(source.ignoreBeatmapHitsounds, fallback.ignoreBeatmapHitsounds),
    ignoreBeatmapColours: flag(source.ignoreBeatmapColours, fallback.ignoreBeatmapColours),
    ignoreBeatmapSkin: flag(source.ignoreBeatmapSkin, fallback.ignoreBeatmapSkin),
    skipIntro: flag(source.skipIntro, fallback.skipIntro),
  };
}

function parseEncoder(value: unknown): EncoderSettings {
  const source = record(value);
  const fallback = DEFAULT_VIDEO_SETTINGS.encoder;
  if (source.kind === 'ffmpeg') {
    return {
      kind: 'ffmpeg',
      encoder: oneOf(FFMPEG_VIDEO_ENCODERS, source.encoder, 'libx264'),
      audioBitrate: oneOf(AAC_BITRATES, source.audioBitrate, 256_000),
    };
  }
  if (source.kind === 'webcodecs') {
    const codec = fallback.kind === 'webcodecs' ? fallback.codec : 'h264';
    return { kind: 'webcodecs', codec: oneOf(WEBCODECS_CODECS, source.codec, codec) };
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
    fps: oneOf(FRAME_RATES, source.fps, fallback.fps),
    quality: oneOf(QUALITY_PRESETS, source.quality, fallback.quality),
    motionBlur: {
      enabled: flag(blur.enabled, fallback.motionBlur.enabled),
      frames: Number.isInteger(blurFrames) ? blurFrames : fallback.motionBlur.frames,
      shutter: inRange(blur.shutter, shutter.min, shutter.max, fallback.motionBlur.shutter),
    },
    encoder: parseEncoder(source.encoder),
  };
}

function parseAudio(value: unknown): ExportPrefs['audio'] {
  const source = record(value);
  const fallback = DEFAULT_AUDIO_MIX;
  return {
    normalize: flag(source.normalize, fallback.normalize),
    targetLufs: inRange(
      source.targetLufs,
      TARGET_LUFS_LIMITS.min,
      TARGET_LUFS_LIMITS.max,
      fallback.targetLufs,
    ),
    fadeInMs: inRange(source.fadeInMs, 0, 5000, fallback.fadeInMs),
    fadeOutMs: inRange(source.fadeOutMs, 0, 10_000, fallback.fadeOutMs),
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

function parseCard(value: unknown, fallback: CardRule): CardRule {
  const source = record(value);
  return {
    enabled: flag(source.enabled, fallback.enabled),
    duration: inRange(
      source.duration,
      SCENE_CLIP_LIMITS.min,
      SCENE_CLIP_LIMITS.max,
      fallback.duration,
    ),
  };
}

/** A fader, dB; the default for a value that is not one within the faders' range. */
function fader(value: unknown, fallback: number): number {
  return inRange(value, VOLUME_LIMITS.track.min, VOLUME_LIMITS.track.max, fallback);
}

function parseMix(value: unknown): TimelineRules['mix'] {
  const source = record(value);
  const fallback = DEFAULT_MIX_RULES;
  const gameplay = record(source.gameplay);
  const stems = record(gameplay.stems);
  const master = record(source.master);
  return {
    gameplay: {
      volumeDb: fader(gameplay.volumeDb, fallback.gameplay.volumeDb),
      stems: {
        musicDb: fader(stems.musicDb, fallback.gameplay.stems.musicDb),
        hitsoundsDb: fader(stems.hitsoundsDb, fallback.gameplay.stems.hitsoundsDb),
        effectsDb: fader(stems.effectsDb, fallback.gameplay.stems.effectsDb),
      },
    },
    cardMusic: { volumeDb: fader(record(source.cardMusic).volumeDb, fallback.cardMusic.volumeDb) },
    master: {
      volumeDb: fader(master.volumeDb, fallback.master.volumeDb),
      normalize: flag(master.normalize, fallback.master.normalize),
      targetLufs: inRange(
        master.targetLufs,
        TARGET_LUFS_LIMITS.min,
        TARGET_LUFS_LIMITS.max,
        fallback.master.targetLufs,
      ),
    },
  };
}

function parseTimelineRules(value: unknown): ExportPrefs['timeline'] {
  const source = record(value);
  const fallback = DEFAULT_TIMELINE_RULES;
  const intro = record(source.intro);
  const outro = record(source.outro);
  const failure = record(source.failure);
  const parsed: TimelineRules = {
    intro: {
      playerCard: parseCard(intro.playerCard, fallback.intro.playerCard),
      beatmapCard: parseCard(intro.beatmapCard, fallback.intro.beatmapCard),
      music: oneOf(['preview', 'none'] as const, intro.music, fallback.intro.music),
    },
    outro: {
      results: parseCard(outro.results, fallback.outro.results),
      music: oneOf(['continue', 'none'] as const, outro.music, fallback.outro.music),
    },
    failure: {
      style: oneOf(FAILURE_STYLES, failure.style, fallback.failure.style),
      effectMs: inRange(
        failure.effectMs,
        FAIL_CLIP_LIMITS.min,
        FAIL_CLIP_LIMITS.max,
        fallback.failure.effectMs,
      ),
      card: parseCard(failure.card, fallback.failure.card),
      continueToOutro: flag(failure.continueToOutro, fallback.failure.continueToOutro),
    },
    hudContinuity: oneOf(HUD_CONTINUITY, source.hudContinuity, fallback.hudContinuity),
    transition: fallback.transition,
    mix: parseMix(source.mix),
  };
  try {
    const withTransition = { ...parsed, transition: source.transition };
    checkTimelineRules(withTransition, 'timeline');
    return withTransition as TimelineRules;
  } catch {
    return parsed;
  }
}

function parseSceneStyle(value: unknown): SceneStyle {
  const source = record(value);
  return {
    accent:
      typeof source.accent === 'string' && /^#[0-9a-f]{6}$/.test(source.accent)
        ? source.accent
        : DEFAULT_SCENE_STYLE.accent,
    align: oneOf(['center', 'left'] as const, source.align, DEFAULT_SCENE_STYLE.align),
  };
}

/** Reads the Video export category's prefs. */
export function parseExportPrefs(value: unknown): ExportPrefs {
  const source = record(value);
  return {
    video: parseVideo(source.video),
    audio: parseAudio(source.audio),
    output: parseOutput(source.output),
    timeline: parseTimelineRules(source.timeline),
    scenes: parseSceneStyle(source.scenes),
  };
}
