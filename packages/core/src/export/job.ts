/**
 * A video export job: what is played (a replay or Auto), how it looks (the style packs
 * and files), its time line (the edit time line: the tracks of clips that make the video and its
 * sound, see `edit/`; every clip carries its own style, options and theme), and how the video and
 * its audio are encoded and named.
 *
 * A job is plain data. The page builds it from what the player shows (the skin, the time line
 * the user edited, whose mix is the video's sound: the volumes the user listens at are not part
 * of it), so the video is what the preview showed; it travels over IPC
 * (`export.enqueue`), is kept in the export queue across restarts, and is the format of the job
 * files the command line accepts. Every entry point reads a job with `parseExportJob`
 * (`parse-job.ts`): only a job of the current version is read, and `checkExportJob`
 * (`validate.ts`) checks it.
 *
 * Units: times in milliseconds, sizes in pixels of the output frame, bitrates in bits per second.
 */

import type { ExportLoudness } from './loudness.ts';
import type { NormalizedAutoCursor } from '../auto/auto-cursor.ts';
import type { EditTimeline, OtherPlay } from '../edit/edit-timeline.ts';
import type { AppliedMod } from '../mods.ts';
import type { TextToken } from '../text-template.ts';
import type { AssetRef } from '../asset-refs.ts';
import type { InstalledStylePack } from '../api-style-packs.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import type { ExportOnline } from './online.ts';
import type { ExportLocal } from '../widgets/local-rows.ts';

/**
 * The version of a job of one play. `parseExportJob` reads this version and
 * `NEWEST_EXPORT_JOB_VERSION`; a job of any other version is rejected (a job of version 1, made by
 * 0.1.0 to 0.2.2, is not converted: the queue drops it and a job file of it is made again).
 */
export const EXPORT_JOB_VERSION = 2;

/**
 * The version of a job with what 0.4 does not read: more than one play (`others`) or a
 * `songOffsetMs`; and of no other.
 */
export const NEWEST_EXPORT_JOB_VERSION = 3;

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
 *   1970.
 *
 * `utcOffset` is the zone the video's `{date}` is written in, minutes ahead of UTC (an integer
 * within ±`MAX_UTC_OFFSET`): that of the computer the job was made on, at the play's date, so that
 * the date is the one the user saw wherever the video is made. Null writes it in the zone of the
 * computer that makes the video. File names are not written with it: they keep the local date.
 *
 * `skipIntro` is "Skip intro automatically": the play starts where skipping the intro lands (the
 * skip target, when the beatmap has an intro to skip) instead of the player's start; the intro
 * cards still come first. It is part of what is played: it decides the extent the time line is cut
 * from.
 */
export type ExportSource =
  | {
      kind: 'replay';
      replayId: string;
      beatmap: ExportBeatmap;
      utcOffset: number | null;
      skipIntro: boolean;
    }
  | {
      kind: 'auto';
      beatmap: ExportBeatmap;
      mods: AppliedMod[];
      cursor: NormalizedAutoCursor;
      playedAt: number;
      utcOffset: number | null;
      skipIntro: boolean;
    };

// ---------------------------------------------------------------------------
// How it looks
// ---------------------------------------------------------------------------

/**
 * How the gameplay looks, as the skin part of a layout preset keeps it, every switch given: the
 * playfield clips take the first five (see `PlayfieldLook`), the game sound clips the hit sound
 * choice and the project the intro skip, when a layout preset is applied.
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
  cursorSize: number;
  automaticCursorSize: boolean;
  hideHit300: boolean;
  skipIntro: boolean;
  ignoreBeatmapHitsounds: boolean;
  ignoreBeatmapColours: boolean;
  ignoreBeatmapSkin: boolean;
}

/**
 * How the video looks, complete in itself: a job does not refer to a layout preset or preset
 * (it carries what they resolved to), so a queued job renders the same whatever changes later;
 * only files are referred to, by their content hash. The skin of each playfield clip and the hit
 * sound choice of each game sound clip are on the clips of the time line.
 */
export interface ExportLook {
  /**
   * The style packs the time line's element and card clips use, each as it was installed when the
   * job was made (see `job-packs.ts`); empty when every one is in a style of the application's own.
   */
  stylePacks: InstalledStylePack[];
  /**
   * Every file the job reads, each once and no others, with the name it had when it was added
   * (shown on the placeholder of a missing file): the files the time line's element and card clips name
   * (pictures and videos) and the files of its sound clips. The export reads them from the library by their
   * hashes. A missing file is not an error of the job: the video draws a placeholder where it
   * would show and is silent for it.
   */
  assets: AssetRef[];
}

// ---------------------------------------------------------------------------
// Video
// ---------------------------------------------------------------------------

/** The output sizes offered, as a horizontal video has them (see {@link outputSize}). */
export const OUTPUT_RESOLUTIONS = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
  { width: 3840, height: 2160 },
] as const;

/** `size` as a video of `shape` has it: its longer side is the height of a vertical one. */
export function outputSize(
  { width, height }: Readonly<{ width: number; height: number }>,
  shape: FrameShape,
): { width: number; height: number } {
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  return shape === 'vertical' ? { width: short, height: long } : { width: long, height: short };
}

export function outputSizes(shape: FrameShape): { width: number; height: number }[] {
  return OUTPUT_RESOLUTIONS.map((size) => outputSize(size, shape));
}

export const FRAME_RATES = [30, 60, 120, 240] as const;
export type FrameRate = (typeof FRAME_RATES)[number];

/**
 * Quality presets: the target video bitrate, see {@link videoBitrate}. Draft is quick to
 * encode and large for its quality; archive is near-lossless and very large.
 */
export const QUALITY_PRESETS = ['draft', 'balanced', 'high', 'archive'] as const;
export type QualityPreset = (typeof QUALITY_PRESETS)[number];

/** Target bitrate of each preset at 1920x1080 and 60 fps (the settings show these). */
const QUALITY_BITRATES_1080P60: Readonly<Record<QualityPreset, number>> = Object.freeze({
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
 * Which video encoder the built-in encoder may use. `auto`: the browser's choice, the graphics
 * card's when there is one, and software encoding instead when that stops answering. `software`:
 * the CPU's only.
 */
export const WEBCODECS_HARDWARE = ['auto', 'software'] as const;
export type WebCodecsHardware = (typeof WEBCODECS_HARDWARE)[number];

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

/** The family of an ffmpeg encoder: what its presets and its input pixel format depend on. */
export type FfmpegEncoderFamily = 'libx264' | 'nvenc' | 'qsv' | 'amf';

export function ffmpegEncoderFamily(encoder: FfmpegVideoEncoder): FfmpegEncoderFamily {
  if (encoder === 'libx264') return 'libx264';
  if (encoder.endsWith('_nvenc')) return 'nvenc';
  if (encoder.endsWith('_qsv')) return 'qsv';
  return 'amf';
}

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
 * - `webcodecs`: built in, nothing to install; Opus audio at {@link OPUS_BITRATE}. `hardware`
 *   absent is `auto` (what every version before it was added did).
 * - `ffmpeg`: the user's own ffmpeg (hardware encoders); AAC audio at `audioBitrate`.
 */
export type EncoderSettings =
  | { kind: 'webcodecs'; codec: WebCodecsCodec; hardware?: WebCodecsHardware }
  | { kind: 'ffmpeg'; encoder: FfmpegVideoEncoder; audioBitrate: AacBitrate };

/**
 * The built-in encoder with `codec`. Only Software only is written (as `hardware: 'software'`):
 * Auto is the absence of the field, which is what every version before the choice existed saved,
 * so a setting that was never changed reads and saves as it always did.
 */
export function builtInEncoder(
  codec: WebCodecsCodec,
  hardware?: WebCodecsHardware,
): Extract<EncoderSettings, { kind: 'webcodecs' }> {
  return hardware === 'software'
    ? { kind: 'webcodecs', codec, hardware }
    : { kind: 'webcodecs', codec };
}

export interface VideoSettings {
  /** One of {@link OUTPUT_RESOLUTIONS}; in a job, by the shape of its time line. */
  width: number;
  height: number;
  fps: FrameRate;
  quality: QualityPreset;
  motionBlur: MotionBlurSettings;
  encoder: EncoderSettings;
}

/** `video` with its size as a video of `shape` has it. */
export function shapedVideo(video: Readonly<VideoSettings>, shape: FrameShape): VideoSettings {
  return { ...video, ...outputSize(video, shape) };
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
  'range',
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
  version: typeof EXPORT_JOB_VERSION | typeof NEWEST_EXPORT_JOB_VERSION;
  source: ExportSource;
  /** The plays the time line names besides the first, in its order; there exactly when it has some. */
  others?: OtherJobPlay[];
  look: ExportLook;
  timeline: EditTimeline;
  video: VideoSettings;
  /**
   * Where and under which name, and `range`: only video ms `[start, end)` (from the in point to
   * the out point; `start` on a frame of the video), the frames of which are the whole video's
   * own; null for the whole video.
   */
  output: OutputSettings & { range: { start: number; end: number } | null };
  /**
   * What the osu! website told of the play when the job was made (`online.ts`), which the video
   * draws instead of asking again: it asks the website nothing.
   */
  online: ExportOnline;
  /**
   * The library's replays of the difficulty the leaderboards that take their scores from Local or
   * Both list (their values, not the files), read when the job was made so that the video draws
   * what the preview did. Present exactly when a clip of the job lists them; absent or null
   * otherwise.
   */
  local?: ExportLocal | null;
  /**
   * The ids of the card clips of the timeline that draw the play's place, when the maker of the job
   * could tell (it had the play's data); the others draw none and need no leaderboard. Absent in a
   * job made by an earlier version, or by a maker that could not tell: every card then counts as
   * drawing it. Each id is that of a card clip of the timeline.
   */
  placeCards?: string[];
  /** What the preview measured of the whole video's loudness; absent or null when it has not. */
  loudness?: ExportLoudness | null;
  /** The online offset of the song, whole milliseconds (`songOffsetOf`); absent: none. */
  songOffsetMs?: number;
}

export type JobPlay = Pick<ExportJob, 'source' | 'online' | 'local'>;

/** A play of the first one's difficulty, at its speed. */
export interface OtherJobPlay extends JobPlay {
  play: OtherPlay;
  source: Extract<ExportSource, { kind: 'replay' }>;
}
