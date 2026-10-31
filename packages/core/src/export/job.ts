/**
 * A video export job: what is played (a replay or Auto), how it looks (the layout, theme and
 * scenes), its time line (which parts of the play make the video and what comes between them,
 * see `timeline.ts`), and how the video and its audio are encoded and named.
 *
 * A job is plain data. The page builds it from what the player shows (the skin, the volumes,
 * the segments the user kept), so the video is what the preview showed; it travels over IPC
 * (`export.enqueue`), is kept in the export queue across restarts, and is the format of the job
 * files the command line accepts. Every entry point reads a job with `parseExportJob`
 * (`migrate-job.ts`): a job of an earlier version is migrated, then `checkExportJob`
 * (`validate.ts`) checks it.
 *
 * Units: times in milliseconds, sizes in pixels of the output frame, volumes in percent (0–100,
 * as the player's sliders), bitrates in bits per second.
 */

import type { NormalizedAutoCursor } from '../auto/auto-cursor.ts';
import type { AppliedMod } from '../mods.ts';
import type { TextToken } from '../text-template.ts';
import type { AssetRef, AvatarRef } from '../asset-refs.ts';
import type { VideoLayout } from '../layout/layout.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { SceneLook } from '../scenes/scene-styles.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type { Timeline } from './timeline.ts';

/**
 * The version of the job format. Jobs of versions 1 to 4 are migrated (`parseExportJob`); other
 * versions are rejected. Version 3 added `GameplayLook.ignoreBeatmapSkin`, version 4 the date of
 * an Auto play (`playedAt` of its source) and the zone the play's date is written in
 * (`utcOffset` of its source), version 5 the players' profile pictures (`ExportLook.avatars`).
 */
export const EXPORT_JOB_VERSION = 5;

// ---------------------------------------------------------------------------
// What is played
// ---------------------------------------------------------------------------

/**
 * A difficulty of the library: a listed beatmap set's library id and the MD5 of one of its
 * `.osu` files (as `BeatmapKey` of the pp channels).
 */
export interface ExportBeatmap {
  setId: string;
  md5: string;
}

/** The highest `utcOffset` there can be either way, minutes (UTC±18:00, as ISO 8601 allows). */
export const MAX_UTC_OFFSET = 18 * 60;

/**
 * What the video plays.
 *
 * - `replay`: a replay of the library (`ReplayInfo.id`), played on `beatmap`, which must be the
 *   difficulty whose MD5 the replay names (the job names the set, since one MD5 can be listed
 *   in several sets).
 * - `auto`: Auto on `beatmap` with `mods` (as `AutoSettings.mods`: normalised by the page) and
 *   `cursor` (every field filled in, as `normalizeAutoCursor` returns it). `playedAt` dates the
 *   play, as a replay's date does (the video's `{date}`): when its playback was loaded, ms since
 *   1970; null for a job made before jobs carried it (its `{date}` is empty).
 *
 * `utcOffset` is the zone the video's `{date}` is written in, minutes ahead of UTC (an integer
 * within ±`MAX_UTC_OFFSET`): that of the computer the job was made on, at the play's date, so that
 * the date is the one the user saw wherever the video is made. Null writes it in the zone of the
 * computer that makes the video, as jobs made before jobs carried it did. File names are not
 * written with it: they keep the local date.
 */
export type ExportSource =
  | { kind: 'replay'; replayId: string; beatmap: ExportBeatmap; utcOffset: number | null }
  | {
      kind: 'auto';
      beatmap: ExportBeatmap;
      mods: AppliedMod[];
      cursor: NormalizedAutoCursor;
      playedAt: number | null;
      utcOffset: number | null;
    };

/** What a job of version 3 or before plays: the same, without the date of an Auto play. */
export type ExportSourceV3 =
  | Omit<Extract<ExportSource, { kind: 'replay' }>, 'utcOffset'>
  | Omit<Extract<ExportSource, { kind: 'auto' }>, 'playedAt' | 'utcOffset'>;

// ---------------------------------------------------------------------------
// How it looks
// ---------------------------------------------------------------------------

/**
 * How the gameplay looks: the player's settings when the job was made, every one given.
 * - `backgroundDim`: 0 (none) to 1 (black).
 * - `cursorSize`: 1 being the skin's; 0.5–2.
 * - `automaticCursorSize`: osu!'s automatic cursor size: the cursor size is also scaled by the
 *   beatmap's circle size (`automaticCursorScale`).
 * - `hideHit300`: whether 300 judgements are left out.
 * - `skipIntro`: "Skip intro automatically": the gameplay starts where skipping the intro lands
 *   (the skip target, when the beatmap has an intro to skip) instead of the player's start; the
 *   intro cards still come first.
 * - `ignoreBeatmapHitsounds`: osu!'s "ignore beatmap hitsounds": every hit sound is the skin's
 *   (the beatmap folder's samples are left out).
 * - `ignoreBeatmapColours`: osu!'s "ignore beatmap colours": the skin's combo and slider colours
 *   instead of the beatmap's `[Colours]`.
 * - `ignoreBeatmapSkin`: osu!'s "ignore beatmap skin": every image is the skin's (the skin
 *   elements in the beatmap's folder are left out).
 */
export interface GameplayLook {
  backgroundDim: number;
  cursorSize: number;
  automaticCursorSize: boolean;
  hideHit300: boolean;
  skipIntro: boolean;
  ignoreBeatmapHitsounds: boolean;
  ignoreBeatmapColours: boolean;
  ignoreBeatmapSkin: boolean;
}

/**
 * How the video looks, complete in itself: a job does not refer to a style profile or preset
 * (it carries what they resolved to), so a queued job renders the same whatever changes later;
 * only files are referred to, by their content hash.
 */
export interface ExportLook {
  /** Library id of the skin. */
  skinId: string;
  gameplay: GameplayLook;
  /** Every style registered (`BUILTIN_STYLES`), every option valid (see `resolveLayout`). */
  layout: VideoLayout;
  theme: ComponentTheme;
  /** Each scene's style and the template it draws. */
  scenes: Record<SceneKind, SceneLook>;
  /**
   * The files the layout's drawn elements name (pictures and videos of added elements; a hidden
   * element's are not needed), each once and no others; the export reads them from the library
   * by their hashes and fails when one is not there.
   */
  assets: AssetRef[];
  /**
   * The players' profile pictures the preview had (`WidgetSources.avatars`: the leaderboard's
   * players and the player), by the hashes the application keeps them under: the video draws
   * these and no others (a player not listed gets their initial), so that it draws what the
   * preview did however much later, or offline, it is made. The export fails when one is no
   * longer kept (the API cache was cleared). Empty without the API.
   */
  avatars: AvatarRef[];
}

// ---------------------------------------------------------------------------
// Video
// ---------------------------------------------------------------------------

/** The output sizes offered (16:9; vertical video is for later). */
export const OUTPUT_RESOLUTIONS = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
  { width: 3840, height: 2160 },
] as const;

export const FRAME_RATES = [30, 60, 120, 240] as const;
export type FrameRate = (typeof FRAME_RATES)[number];

/**
 * Quality presets: the target video bitrate, see {@link videoBitrate}. Draft is quick to
 * encode and large for its quality; archive is near-lossless and very large.
 */
export const QUALITY_PRESETS = ['draft', 'balanced', 'high', 'archive'] as const;
export type QualityPreset = (typeof QUALITY_PRESETS)[number];

/** Target bitrate of each preset at 1920x1080 and 60 fps (the settings show these). */
export const QUALITY_BITRATES_1080P60: Readonly<Record<QualityPreset, number>> = Object.freeze({
  draft: 8_000_000,
  balanced: 16_000_000,
  high: 28_000_000,
  archive: 80_000_000,
});

/**
 * Target video bitrate (bits per second) of a preset at a size and frame rate: the 1080p60
 * figure scaled by the pixel count, and by the square root of the frame rate's ratio to 60
 * (consecutive frames at a high frame rate differ less, so each needs fewer bits). Rounded to
 * 100 kbit/s.
 */
export function videoBitrate(
  quality: QualityPreset,
  width: number,
  height: number,
  fps: number,
): number {
  const pixels = (width * height) / (1920 * 1080);
  const bits = QUALITY_BITRATES_1080P60[quality] * pixels * Math.sqrt(fps / 60);
  return Math.max(100_000, Math.round(bits / 100_000) * 100_000);
}

/**
 * Motion blur: every video frame is the average of `frames` subframes spread over `shutter` of
 * the frame's interval, centred on the frame's time (see `subframeTimes`). Rendering takes about
 * `frames` times as long.
 */
export interface MotionBlurSettings {
  enabled: boolean;
  /** Subframes per frame, 2–16 (used only when enabled). */
  frames: number;
  /**
   * Fraction of the frame interval the subframes cover, 0.1–1 (1: the whole interval, the
   * smoothest trails). Not offered in the settings yet; jobs carry the default.
   */
  shutter: number;
}

export const MOTION_BLUR_LIMITS = Object.freeze({
  frames: { min: 2, max: 16 },
  shutter: { min: 0.1, max: 1 },
});

/** The video codecs of the built-in encoder (WebCodecs): H.264 plays everywhere, AV1 is smaller. */
export const WEBCODECS_CODECS = ['h264', 'av1'] as const;
export type WebCodecsCodec = (typeof WEBCODECS_CODECS)[number];

/**
 * The video encoders the application can drive in a user-installed ffmpeg, by ffmpeg's own
 * names: software H.264 (libx264), and the hardware encoders of NVIDIA (NVENC), Intel (Quick
 * Sync) and AMD (AMF). Which ones work on a computer is found by trying them (`ffmpeg.status`).
 */
export const FFMPEG_VIDEO_ENCODERS = [
  'libx264',
  'h264_nvenc',
  'hevc_nvenc',
  'av1_nvenc',
  'h264_qsv',
  'hevc_qsv',
  'av1_qsv',
  'h264_amf',
  'hevc_amf',
  'av1_amf',
] as const;
export type FfmpegVideoEncoder = (typeof FFMPEG_VIDEO_ENCODERS)[number];

/** AAC bitrates offered with ffmpeg. */
export const AAC_BITRATES = [192_000, 256_000, 320_000] as const;
export type AacBitrate = (typeof AAC_BITRATES)[number];

/**
 * Bitrate of the built-in encoder's audio: Opus (WebCodecs cannot encode AAC in Electron), in
 * an MP4 file, which YouTube accepts.
 */
export const OPUS_BITRATE = 192_000;

/**
 * Which encoder makes the file. Both write MP4 (H.264, HEVC or AV1 video), 48 kHz stereo.
 * - `webcodecs`: built in, nothing to install; Opus audio at {@link OPUS_BITRATE}.
 * - `ffmpeg`: the user's own ffmpeg (hardware encoders); AAC audio at `audioBitrate`.
 */
export type EncoderSettings =
  | { kind: 'webcodecs'; codec: WebCodecsCodec }
  | { kind: 'ffmpeg'; encoder: FfmpegVideoEncoder; audioBitrate: AacBitrate };

export interface VideoSettings {
  /** One of {@link OUTPUT_RESOLUTIONS}. */
  width: number;
  height: number;
  fps: FrameRate;
  quality: QualityPreset;
  motionBlur: MotionBlurSettings;
  encoder: EncoderSettings;
}

export const DEFAULT_VIDEO_SETTINGS: Readonly<VideoSettings> = Object.freeze({
  width: 1920,
  height: 1080,
  fps: 60,
  quality: 'high',
  motionBlur: Object.freeze({ enabled: false, frames: 8, shutter: 1 }),
  encoder: Object.freeze({ kind: 'webcodecs', codec: 'h264' }),
});

// ---------------------------------------------------------------------------
// Audio
// ---------------------------------------------------------------------------

/** Sample rate and channels of every exported video's audio. */
export const EXPORT_SAMPLE_RATE = 48_000;
export const EXPORT_AUDIO_CHANNELS = 2;

/** The integrated loudness YouTube plays at, LUFS. */
export const DEFAULT_TARGET_LUFS = -14;
/** The loudness targets accepted, LUFS. */
export const TARGET_LUFS_LIMITS = Object.freeze({ min: -24, max: -9 });

/**
 * How the audio is mixed. The volumes are the player's music and effect sliders when the job was
 * made (what the preview played); the master slider is the listener's own and is not applied.
 */
export interface AudioSettings {
  /** Music volume, percent (0–100), on the player's curve (`volumeGain`). */
  music: number;
  /** Hit sound (effects) volume, percent. */
  effects: number;
  /**
   * Scale the finished mix to `targetLufs` integrated loudness (ITU-R BS.1770-4, gated), but
   * never so far that a sample peak goes above -1 dBFS (no limiter: the gain is lowered
   * instead). Off: the mix is written at the volumes as they are.
   */
  normalize: boolean;
  targetLufs: number;
  /** The music fades in over this at the start of the video, 0–5,000 ms. */
  fadeInMs: number;
  /** The video's sound fades out over this at its end, 0–10,000 ms. */
  fadeOutMs: number;
}

/** Default fades and loudness; the volumes come from the player. */
export const DEFAULT_AUDIO_MIX = Object.freeze({
  normalize: true,
  targetLufs: DEFAULT_TARGET_LUFS,
  fadeInMs: 1000,
  fadeOutMs: 2000,
});

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

/**
 * The tokens of a file name template, written `{name}` (see `formatFileName` and the shared
 * token registry, `TEXT_TOKENS`): player name ("Auto" for Auto), the song's artist and title,
 * the difficulty name, the mods (acronyms, `NM` without any), the accuracy (two decimals, no
 * `%`), the pp (rounded; empty when unknown) and the date of the play (`YYYY-MM-DD`; the
 * export's date for Auto).
 */
export const FILE_NAME_TOKENS = [
  'player',
  'artist',
  'title',
  'diff',
  'mods',
  'acc',
  'pp',
  'date',
] as const satisfies readonly TextToken[];
export type FileNameToken = (typeof FILE_NAME_TOKENS)[number];

export const DEFAULT_FILE_NAME_TEMPLATE = '{player} - {artist} - {title} [{diff}] {mods} {acc}%';

export interface OutputSettings {
  /**
   * The folder the video is written to, absolute; null for the default, a folder
   * `osu-replay-director` in the system's Videos folder (created when missing).
   */
  folder: string | null;
  /** File name without the extension (always `.mp4`), with tokens; at most 200 characters. */
  fileNameTemplate: string;
}

// ---------------------------------------------------------------------------
// The job
// ---------------------------------------------------------------------------

export interface ExportJob {
  version: typeof EXPORT_JOB_VERSION;
  source: ExportSource;
  look: ExportLook;
  timeline: Timeline;
  video: VideoSettings;
  audio: AudioSettings;
  output: OutputSettings;
}
