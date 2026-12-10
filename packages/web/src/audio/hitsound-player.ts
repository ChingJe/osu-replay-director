import type { HitSoundInfo, ProcessedBeatmap } from '@ord/core';
import {
  beatmapSampleUrls,
  hitSoundUrls,
  skinSoundUrl,
  sliderSlideUrls,
  sliderTickUrl,
} from './hitsounds.ts';
import type { SampleSources, SkinSoundName } from './hitsounds.ts';
import { SILENT_SOUND } from './sample-bank.ts';
import type { SampleBank, SoundHandle } from './sample-bank.ts';

/** Converts a hit sound volume (0-100) to a gain (0..1). */
function gainOf(info: HitSoundInfo): number {
  return info.volume / 100;
}

/** One handle for the samples a sound is made of. */
function combined(handles: readonly SoundHandle[]): SoundHandle {
  if (handles.length === 0) return SILENT_SOUND;
  if (handles.length === 1) return handles[0]!;
  return {
    setRate(rate) {
      for (const handle of handles) handle.setRate(rate);
    },
    setVolume(volume) {
      for (const handle of handles) handle.setVolume(volume);
    },
    stop() {
      for (const handle of handles) handle.stop();
    },
  };
}

/**
 * Plays the sounds of gameplay: resolves each sound to its sample files for
 * the beatmap set and skin and plays them through a {@link SampleBank}.
 * One-shot sounds play at a given context time (now by default), so that
 * they can be scheduled ahead of the frame; the returned handle cancels one
 * that has not played yet. The effect volume is the bank's volume.
 */
export class HitSoundPlayer {
  private readonly bank: SampleBank;
  private readonly sources: SampleSources;
  private slide: { readonly key: string; readonly loops: readonly SoundHandle[] } | null = null;

  constructor(bank: SampleBank, sources: SampleSources) {
    this.bank = bank;
    this.sources = sources;
  }

  /**
   * Loads every sample the beatmap can play. Await it before starting play:
   * samples that are not loaded when asked for are skipped. Resolves to the
   * URLs that could not be fetched.
   */
  preload(beatmap: ProcessedBeatmap): Promise<string[]> {
    return this.bank.preload(beatmapSampleUrls(beatmap, this.sources));
  }

  /**
   * Plays the hit sound of a circle, a spinner or one slider edge.
   * @param when Context time in seconds; now when absent.
   */
  playHitSound(info: HitSoundInfo, when?: number, level = 1): SoundHandle {
    const volume = gainOf(info) * level;
    return combined(this.playAll(hitSoundUrls(info, this.sources), volume, when));
  }

  /** Plays the tick sound of a slider; `info` is the slider's `hitSound`. */
  playSliderTick(info: HitSoundInfo, when?: number, level = 1): SoundHandle {
    const url = sliderTickUrl(info, this.sources);
    return combined(url === null ? [] : this.playAll([url], gainOf(info) * level, when));
  }

  /**
   * Starts looping the slide sound of a slider; `info` is the slider's
   * `hitSound`. One slide sound plays at a time: starting the one already
   * playing does not restart it (the level follows, see below), starting a different one replaces it.
   *
   * `level` is the level of the video's mix now: the slide that is playing takes it at every
   * call, with a short ramp, so that a fade or a volume line is heard over the whole slide.
   *
   * When one of its samples is not loaded yet nothing starts (the loading is
   * started instead) and the call does not count: calling again, e.g. on the
   * next frame of tracking, starts the sound once the samples are there.
   */
  startSliderSlide(info: HitSoundInfo, level = 1): void {
    const urls = sliderSlideUrls(info, this.sources);
    const volume = gainOf(info) * level;
    // A change of level does not restart the slide: the loops follow it.
    const key = `${gainOf(info)}|${urls.join('|')}`;
    if (this.slide !== null && this.slide.key === key) {
      for (const loop of this.slide.loops) loop.setVolume(volume);
      return;
    }
    this.stopSliderSlide();

    const missing = urls.filter((url) => !this.bank.isLoaded(url));
    if (missing.length > 0) {
      for (const url of missing) this.bank.request(url);
      return;
    }
    this.slide = { key, loops: urls.map((url) => this.bank.playLoop(url, volume)) };
  }

  /** Stops the slide sound, if any. */
  stopSliderSlide(): void {
    const slide = this.slide;
    if (slide === null) return;
    this.slide = null;
    for (const loop of slide.loops) loop.stop();
  }

  /** Plays a non-hit skin sound once, e.g. `combobreak`. */
  playSkinSound(name: SkinSoundName, when?: number, level = 1): SoundHandle {
    const url = skinSoundUrl(name, this.sources);
    return combined(url === null ? [] : this.playAll([url], level, when));
  }

  /**
   * Loops a non-hit skin sound (e.g. `spinnerspin`) from now until the handle is stopped; its
   * `setVolume` follows the level of the mix.
   */
  loopSkinSound(name: SkinSoundName, level = 1): SoundHandle {
    const url = skinSoundUrl(name, this.sources);
    return url === null ? SILENT_SOUND : this.bank.playLoop(url, level);
  }

  private playAll(urls: Iterable<string>, volume: number, when?: number): SoundHandle[] {
    const handles: SoundHandle[] = [];
    for (const url of urls) {
      const handle = this.bank.play(url, volume, when);
      if (handle !== null) handles.push(handle);
    }
    return handles;
  }
}
