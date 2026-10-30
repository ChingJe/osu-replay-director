/**
 * Which sample files a hit sound plays, following osu! stable's lookup rules. Pure lookups
 * against the beatmap set's manifest and the skin; nothing is fetched here.
 */

import { HitSoundFlags, SampleSet, lookupFile } from '@ord/core';
import type {
  BeatmapSetManifest,
  HitSoundInfo,
  ProcessedBeatmap,
  ResolvedSampleSet,
} from '@ord/core';
import { beatmapSetFileUrl } from '../library/files.ts';
import { SAMPLE_EXTENSIONS } from '../skin/index.ts';
import type { SkinResolver } from '../skin/types.ts';

/** Where samples are looked up. */
export interface SampleSources {
  /**
   * Manifest of the beatmap set being played; null when there is none or its
   * samples are switched off (skin sounds only).
   */
  readonly beatmap: BeatmapSetManifest | null;
  readonly skin: SkinResolver;
  /**
   * `LayeredHitSounds` of the skin: when true `hitnormal` also plays on
   * objects that have additions.
   */
  readonly layeredHitSounds: boolean;
}

/**
 * Sources for a beatmap set and a skin, with `LayeredHitSounds` taken from the
 * selected skin. Without a beatmap set every custom sample index behaves like
 * index 0 and a custom file named by an object is ignored, so all sounds are
 * the skin's.
 */
export function createSampleSources(
  beatmap: BeatmapSetManifest | null,
  skin: SkinResolver,
): SampleSources {
  return { beatmap, skin, layeredHitSounds: skin.ini.general.layeredHitSounds };
}

/** Skin sounds that are not hit sounds. */
export type SkinSoundName = 'combobreak' | 'spinnerbonus' | 'spinnerspin' | 'failsound';

/** The skin sounds gameplay uses, for preloading. */
const GAMEPLAY_SKIN_SOUNDS: readonly SkinSoundName[] = [
  'combobreak',
  'spinnerbonus',
  'spinnerspin',
  'failsound',
];

const SET_NAMES: Readonly<Record<ResolvedSampleSet, string>> = {
  [SampleSet.Normal]: 'normal',
  [SampleSet.Soft]: 'soft',
  [SampleSet.Drum]: 'drum',
};

const ADDITIONS = HitSoundFlags.Whistle | HitSoundFlags.Finish | HitSoundFlags.Clap;

/** File name prefix of a sample set: `normal`, `soft` or `drum`. */
function sampleSetName(set: ResolvedSampleSet): string {
  return SET_NAMES[set];
}

/**
 * Whether `hitnormal` plays for these hit sound flags: always when there is
 * no addition or the `Normal` bit is set explicitly, otherwise only with
 * layered hit sounds.
 */
export function playsNormal(hitSound: number, layeredHitSounds: boolean): boolean {
  return (
    layeredHitSounds || (hitSound & ADDITIONS) === 0 || (hitSound & HitSoundFlags.Normal) !== 0
  );
}

function findInBeatmap(beatmap: BeatmapSetManifest, baseName: string): string | null {
  for (const extension of SAMPLE_EXTENSIONS) {
    const path = lookupFile(beatmap.files, `${baseName}${extension}`);
    if (path !== null) return beatmapSetFileUrl(beatmap.id, path);
  }
  return null;
}

/**
 * URL of the sample `name` (e.g. `soft-hitclap`) for a custom sample index:
 *
 * - index 0: the skin's sample;
 * - index 1: the beatmap folder's `name` (no number), else the skin's;
 * - index 2 and above: the beatmap folder's `name{index}`, else the skin's.
 *
 * Null when neither has it (nothing plays).
 */
export function sampleUrl(name: string, index: number, sources: SampleSources): string | null {
  if (sources.beatmap !== null && index >= 1) {
    const url = findInBeatmap(sources.beatmap, index === 1 ? name : `${name}${index}`);
    if (url !== null) return url;
  }
  return sources.skin.sample(name);
}

/**
 * URL of a custom sample file named by a hit object. It is looked up in the
 * beatmap folder only: as written, then by its name without extension with
 * each supported extension. Null when the folder lacks it.
 */
export function customSampleUrl(filename: string, sources: SampleSources): string | null {
  if (sources.beatmap === null) return null;
  const path = lookupFile(sources.beatmap.files, filename);
  if (path !== null) return beatmapSetFileUrl(sources.beatmap.id, path);
  const dot = filename.lastIndexOf('.');
  const slash = Math.max(filename.lastIndexOf('/'), filename.lastIndexOf('\\'));
  return findInBeatmap(sources.beatmap, dot > slash + 1 ? filename.slice(0, dot) : filename);
}

function compact(urls: readonly (string | null)[]): string[] {
  return urls.filter((url): url is string => url !== null);
}

/**
 * The samples to play together for a hit: `hitnormal` (or the object's custom
 * file in its place; a custom file the beatmap folder lacks is ignored and the
 * regular `hitnormal` rules apply) followed by `hitwhistle`, `hitfinish` and `hitclap` as
 * flagged. Samples that exist nowhere are left out.
 */
export function hitSoundUrls(info: HitSoundInfo, sources: SampleSources): string[] {
  const normal = sampleSetName(info.normalSet);
  const addition = sampleSetName(info.additionSet);
  const urls: (string | null)[] = [];

  const custom = info.filename === '' ? null : customSampleUrl(info.filename, sources);
  if (custom !== null) {
    urls.push(custom);
  } else if (playsNormal(info.hitSound, sources.layeredHitSounds)) {
    urls.push(sampleUrl(`${normal}-hitnormal`, info.index, sources));
  }
  if (info.hitSound & HitSoundFlags.Whistle) {
    urls.push(sampleUrl(`${addition}-hitwhistle`, info.index, sources));
  }
  if (info.hitSound & HitSoundFlags.Finish) {
    urls.push(sampleUrl(`${addition}-hitfinish`, info.index, sources));
  }
  if (info.hitSound & HitSoundFlags.Clap) {
    urls.push(sampleUrl(`${addition}-hitclap`, info.index, sources));
  }
  return compact(urls);
}

/**
 * The samples to loop while a slider is being tracked, from the slider's body
 * hit sound (`Slider.hitSound`): `sliderslide` wherever `hitnormal` would
 * play, plus `sliderwhistle` when the whistle flag is set.
 */
export function sliderSlideUrls(info: HitSoundInfo, sources: SampleSources): string[] {
  const urls: (string | null)[] = [];
  if (playsNormal(info.hitSound, sources.layeredHitSounds)) {
    urls.push(sampleUrl(`${sampleSetName(info.normalSet)}-sliderslide`, info.index, sources));
  }
  if (info.hitSound & HitSoundFlags.Whistle) {
    urls.push(sampleUrl(`${sampleSetName(info.additionSet)}-sliderwhistle`, info.index, sources));
  }
  return compact(urls);
}

/** The `slidertick` sample for a slider's body hit sound, or null when it exists nowhere. */
export function sliderTickUrl(info: HitSoundInfo, sources: SampleSources): string | null {
  return sampleUrl(`${sampleSetName(info.normalSet)}-slidertick`, info.index, sources);
}

/** The skin sounds a beatmap folder can replace (see {@link skinSoundUrl}). */
const BEATMAP_SKIN_SOUNDS: ReadonlySet<SkinSoundName> = new Set(['combobreak', 'failsound']);

/**
 * URL of a skin sound that is not a hit sound. `combobreak` and `failsound` come from the
 * beatmap folder first when it has them (any case, any supported extension) and its samples
 * are used, then from the skin; the others from the skin only. This follows osu!lazer (MIT):
 * these sounds are looked up as `Gameplay/combobreak` and `Gameplay/failsound` through the skin
 * chain, whose beatmap skin answers sample lookups only while "beatmap hitsounds" is on
 * (`BeatmapSkinProvidingContainer.AllowSampleLookup`). With the beatmap's samples ignored,
 * `sources.beatmap` is null and the skin's play.
 */
export function skinSoundUrl(name: SkinSoundName, sources: SampleSources): string | null {
  if (sources.beatmap !== null && BEATMAP_SKIN_SOUNDS.has(name)) {
    const url = findInBeatmap(sources.beatmap, name);
    if (url !== null) return url;
  }
  return sources.skin.sample(name);
}

/**
 * Every sample URL playing this beatmap can need: the hit sounds of all
 * objects and slider edges, slide and tick sounds, and the gameplay skin
 * sounds. Without duplicates.
 */
export function beatmapSampleUrls(beatmap: ProcessedBeatmap, sources: SampleSources): string[] {
  const urls = new Set<string>();
  const addAll = (list: readonly string[]): void => {
    for (const url of list) urls.add(url);
  };

  for (const object of beatmap.hitObjects) {
    if (object.kind === 'slider') {
      for (const edge of object.edgeSounds) addAll(hitSoundUrls(edge, sources));
      addAll(sliderSlideUrls(object.hitSound, sources));
      const tick = sliderTickUrl(object.hitSound, sources);
      if (tick !== null) urls.add(tick);
    } else {
      addAll(hitSoundUrls(object.hitSound, sources));
    }
  }
  for (const name of GAMEPLAY_SKIN_SOUNDS) {
    const url = skinSoundUrl(name, sources);
    if (url !== null) urls.add(url);
  }
  return [...urls];
}
