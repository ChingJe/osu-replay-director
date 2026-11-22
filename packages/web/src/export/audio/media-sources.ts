/**
 * The files the time line's media sound clips play (a video element's sound, a sound clip's
 * file), as the mix plan takes them, with their sound ready for the mixer. A sound file (MP3,
 * Ogg, WAV, FLAC) is fetched and decoded whole, at the export's sample rate, its length that of
 * the decoded sound. A container file (a video, and later MOV, MKV and M4A) is opened as a
 * `MediaFile` for its index: its duration (where a looping video wraps) comes from there, and its
 * first sound track is a `SparsePcm` that the mix fills with the windows it plays
 * (`ready`; `sound-windows.ts`), at the track's own rate and channels. A file without sound, or
 * whose sound cannot be decoded, is left out (silent), with a warning in the console; so is a
 * missing file.
 */

import { EXPORT_SAMPLE_RATE, jobElements, resolveOptions, resolveStyle } from '@ord/core';
import type { AssetRef, VideoLayout } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';

import { volumeGain } from '../../audio/volume.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { decodeSound, isAudioType } from '../../assets/audio-files.ts';
import { assetBytes } from '../../render/media/asset-bytes.ts';
import { MediaFile } from '../../render/media/media-file.ts';
import { SparsePcm } from '../../render/media/sparse-pcm.ts';
import { SoundWindows, soundProblem } from '../../render/media/sound-windows.ts';
import { SLAB_MS, slabMarginMs } from './media-speed.ts';
import { mediaKey } from './mix-plan.ts';
import type { MediaCue, MixPlan, MixSound } from './mix-types.ts';

/** The URL a file of the library is read from; with a track number other than the first, the key of that track's sound in the mix. */
const assetUrl = (sha256: string, stream = 0): string =>
  stream === 0 ? `ord://asset/${sha256}` : `ord://asset/${sha256}#${stream}`;

/** The windows of a sound that are kept for the mixer at most (about 8 s of each is read at a time, with the neighbours). */
const HELD_WINDOWS = 6;

/** A sound of a media file that cannot be played, said for the user (a window the decoder gave in another shape, say). */
export class MediaSoundError extends Error {}

/** A file's duration and its sound (null when it has none that decodes). */
interface DecodedFile {
  durationMs: number;
  /** Why the file has a sound this computer cannot play, as a sentence; null when it has no problem. */
  problem?: string;
  sound: MixSound | null;
  /** For a sparse sound: what fills it. */
  windows: SoundWindows | null;
}

/** Reads the sound file `sha256`: its length and its sound at the export's sample rate. */
async function decodeSoundFile(sha256: string): Promise<DecodedFile | null> {
  try {
    const bytes = await assetBytes(sha256);
    if (bytes === null) return null;
    const { durationMs, sampleRate, channels } = await decodeSound(bytes, EXPORT_SAMPLE_RATE);
    return { durationMs, sound: { sampleRate, channels }, windows: null };
  } catch (error) {
    console.warn(`The sound file ${sha256} cannot be decoded:`, error);
    return null;
  }
}

/** Opens the container file `sha256`: its duration and the windows of its sound track `stream`. */
async function openContainer(sha256: string, stream: number): Promise<DecodedFile | null> {
  let file: MediaFile | null;
  try {
    file = await MediaFile.open(sha256);
  } catch (error) {
    console.warn(`Could not read the file ${sha256}:`, error);
    return null;
  }
  if (file === null) return null;
  const { video, sounds } = file.header;
  const track = sounds[stream];
  const durationMs =
    video !== null
      ? video.durationUs / 1000
      : track === undefined
        ? 0
        : (Math.max(0, track.outputFrames - track.primingFrames) * 1000) / track.sampleRate;
  if (track === undefined) {
    file.close();
    return { durationMs, sound: null, windows: null };
  }
  const problem = await soundProblem(track);
  if (problem !== null) {
    console.warn(`The file ${sha256} has no sound that can be decoded: ${problem}`);
    file.close();
    return { durationMs, sound: null, windows: null, problem };
  }
  const windows = new SoundWindows(file, stream);
  return {
    durationMs,
    sound: new SparsePcm(track.sampleRate, windows.endFrame, track.channels),
    windows,
  };
}

/** What was decoded of the sound tracks already, by `mediaKey`: kept by a caller that makes the plan again and again. */
export type MediaDecodeCache = Map<string, DecodedFile>;

/** Lets go of the files of `cache` (their bytes and decoded windows) and empties it: the caller that kept it is done with them. */
export function closeMedia(cache: MediaDecodeCache): void {
  for (const file of cache.values()) file.windows?.close();
  cache.clear();
}

/** What the mix plan takes of the media sound clips (`MixSources.files`, `MixSources.mediaGain`), and their sound. */
export interface MixedMedia {
  /** By the track's `mediaKey`: the key of its sound in `sounds`, and the file's duration, ms. */
  readonly files: Map<string, { sample: string; durationMs: number }>;
  /** The sounds by key: whole for a sound file, sparse for a container's. */
  readonly sounds: Map<string, MixSound>;
  /** What keeps the sound of a file the plan plays from being played, as sentences for the user (empty when nothing does). */
  readonly problems: readonly string[];
  /** The base volume of a media clip, linear: a video element's volume option; 1 for a sound clip. */
  gainOf(clipId: string): number;
  /**
   * Fills the sparse sounds with the windows the cues of the plans of `needs` play between their
   * video times `from` and `to` (ms) and, with `trim`, lets go of those that none of them needs
   * and are not near; a whole sound needs nothing. `listener` is told of each window the cues need
   * (its sound's key, its number and its channels), whether it was there or just read, and of each
   * let go of.
   */
  ready(needs: readonly WindowNeed[], listener?: WindowListener, trim?: boolean): Promise<void>;
  /** How many windows the cues of `plan` play between video times `from` and `to`, all sparse sounds together. */
  windowsNeeded(plan: Pick<MixPlan, 'media'>, from: number, to: number): number;
}

/** The part of a plan to have the windows of: its cues between video times `from` and `to`, ms. */
export interface WindowNeed {
  readonly plan: Pick<MixPlan, 'media'>;
  readonly from: number;
  readonly to: number;
}

/** What `ready` tells of the windows it fills. */
export interface WindowListener {
  needed?(key: string, window: number, channels: readonly Float32Array[]): void;
  dropped?(key: string, window: number): void;
}

/**
 * The source frames (on the sound's own clock) a media cue plays between video times `from` and
 * `to`: [first, end) ranges, more than one where a looping file wraps. The mixer reads a frame or
 * two either side of a position, so the ranges are widened by that.
 */
export function cueFrames(
  cue: MediaCue,
  sampleRate: number,
  from: number,
  to: number,
): [number, number][] {
  const start = Math.max(cue.at, from);
  const end = Math.min(cue.at + cue.duration, to);
  if (!(end > start)) return [];
  const toFrames = (ms: number): number => (ms * sampleRate) / 1000;
  let first = cue.from + (start - cue.at) * cue.speed;
  let last = cue.from + (end - cue.at) * cue.speed;
  if (cue.speed !== 1) {
    // A cue at a speed reads whole slabs of the file (`MediaSpeedVoice`): the cells of the file's
    // time it plays in, and the margin of each slab beyond them.
    const margin = slabMarginMs(cue.speed);
    first = Math.floor(first / SLAB_MS) * SLAB_MS - margin;
    last = (Math.floor(last / SLAB_MS) + 1) * SLAB_MS + margin;
  }
  const margin = 4 + sampleRate / EXPORT_SAMPLE_RATE;
  const range = (a: number, b: number): [number, number] => [
    Math.max(0, Math.floor(toFrames(a) - margin)),
    Math.ceil(toFrames(b) + margin),
  ];
  const period = cue.period ?? 0;
  if (period <= 0) return [range(first, last)];
  if (last - first >= period) return [range(0, period)];
  const wrapped = ((first % period) + period) % period;
  const stop = wrapped + (last - first);
  return stop <= period
    ? [range(wrapped, stop)]
    : [range(wrapped, period), range(0, stop - period)];
}

/**
 * The numbers of the windows of `sound` (the sound `key` of `plan`'s cues) that the cues play between video times `from` and `to`.
 * @internal Tests check that the mixer reads nothing else; the mix asks for them through `ready`.
 */
export function neededWindows(
  plan: Pick<MixPlan, 'media'>,
  key: string,
  sound: SparsePcm,
  from: number,
  to: number,
): Set<number> {
  const needed = new Set<number>();
  for (const cue of plan.media) {
    if (cue.sample !== key) continue;
    for (const [a, b] of cueFrames(cue, sound.sampleRate, from, to)) {
      for (const w of SparsePcm.windowsOf(a, Math.min(b, sound.frames))) needed.add(w);
    }
  }
  return needed;
}

/**
 * The files of `job`'s enabled media sound clips, opened, and the clips' base volumes; the files
 * in `offline` (missing) are left out. `cache` keeps what was opened for the next call.
 */
export async function mixMediaOf(
  job: {
    readonly timeline: Readonly<EditTimeline>;
    readonly look: { readonly layout: Readonly<VideoLayout>; readonly assets: readonly AssetRef[] };
  },
  offline: ReadonlySet<string>,
  cache: MediaDecodeCache = new Map(),
): Promise<MixedMedia> {
  const elements = jobElements(job.look.layout, job.look.assets);
  const volumes = new Map<string, number>();
  const wanted = new Map<string, { asset: AssetRef; stream: number }>();
  for (const track of job.timeline.audio) {
    if (track.muted) continue;
    for (const clip of track.clips) {
      if (clip.disabled || clip.kind !== 'media') continue;
      const { source } = clip;
      let asset = null;
      if (source.kind === 'asset') asset = source.asset;
      else {
        asset = elements.get(source.elementId)?.asset ?? null;
        const placed = job.look.layout.elements.find((e) => e.id === source.elementId);
        if (placed !== undefined) {
          const { style, warning } = resolveStyle(currentStyles(), placed.type, placed.styleId);
          const options =
            style === null
              ? {}
              : resolveOptions(style.options, warning === null ? placed.options : {}).values;
          volumes.set(clip.id, volumeGain(Number(options.volume ?? 100)));
        }
      }
      if (asset === null || offline.has(asset.sha256)) continue;
      // A sound file has one track; the numbers of a container's tracks are the clip's own.
      const streams = isAudioType(asset.type) ? [0] : (clip.streams ?? [clip.stream]);
      for (const stream of streams) wanted.set(mediaKey(asset.sha256, stream), { asset, stream });
    }
  }
  const files = new Map<string, { sample: string; durationMs: number }>();
  const sounds = new Map<string, MixSound>();
  const filling = new Map<string, DecodedFile>();
  const problems: string[] = [];
  for (const [key, { asset, stream }] of wanted) {
    const hash = asset.sha256;
    let file = cache.get(key) ?? null;
    if (file === null) {
      file = isAudioType(asset.type)
        ? await decodeSoundFile(hash)
        : await openContainer(hash, stream);
      // A file that could not be read is asked for again next time (it may be there by then).
      if (file !== null) cache.set(key, file);
    }
    if (file?.problem != null && !problems.includes(file.problem)) problems.push(file.problem);
    if (file?.sound == null) continue;
    sounds.set(assetUrl(hash, stream), file.sound);
    files.set(key, { sample: assetUrl(hash, stream), durationMs: file.durationMs });
    if (file.windows !== null) filling.set(assetUrl(hash, stream), file);
  }
  return {
    files,
    sounds,
    problems,
    gainOf: (clipId) => volumes.get(clipId) ?? 1,
    async ready(needs, listener, trim = true) {
      for (const [key, file] of filling) {
        const sound = file.sound as SparsePcm;
        const needed = new Set<number>();
        for (const need of needs) {
          for (const w of neededWindows(need.plan, key, sound, need.from, need.to)) needed.add(w);
        }
        for (const w of [...needed].sort((a, b) => a - b)) {
          // Read from a window the sound holds already, or decoded now: the track is in use here.
          file.windows!.note(w);
          if (!sound.has(w)) {
            let decoded: Awaited<ReturnType<SoundWindows['window']>>;
            try {
              decoded = await file.windows!.window(w);
            } catch (error) {
              throw new MediaSoundError(
                error instanceof Error ? error.message : 'A sound of a video cannot be played.',
                { cause: error },
              );
            }
            if (decoded === null) continue;
            sound.set(w, decoded.channels);
          }
          listener?.needed?.(key, w, sound.get(w)!);
        }
        // Past a few windows, the ones furthest from what is needed go.
        const held = sound.held();
        if (trim && held.length > HELD_WINDOWS) {
          const middle = needed.size === 0 ? 0 : Math.min(...needed);
          held.sort((a, b) => Math.abs(b - middle) - Math.abs(a - middle));
          for (const w of held.slice(0, held.length - HELD_WINDOWS)) {
            if (needed.has(w)) continue;
            sound.delete(w);
            listener?.dropped?.(key, w);
          }
        }
      }
    },
    windowsNeeded(plan, from, to) {
      let count = 0;
      for (const [key, file] of filling) {
        count += neededWindows(plan, key, file.sound as SparsePcm, from, to).size;
      }
      return count;
    },
  };
}
