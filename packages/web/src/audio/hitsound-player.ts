import type { HitSoundInfo, ProcessedBeatmap } from '@ord/core';
import {
  beatmapSampleUrls,
  hitSoundUrls,
  skinSoundUrl,
  sliderSlideUrls,
  sliderTickUrl,
} from './hitsounds.ts';
import type { SampleSources, SkinSoundName } from './hitsounds.ts';
import type { LoopHandle, SampleBank } from './sample-bank.ts';

/** Converts a hit sound volume (0-100) to a gain (0..1). */
function gainOf(info: HitSoundInfo): number {
  return info.volume / 100;
}

/**
 * Plays the sounds of gameplay: resolves each sound to its sample files for
 * the current beatmap set and skin and plays them through a
 * {@link SampleBank}. Sounds play immediately when asked for; nothing is
 * scheduled ahead. The effect volume is the bank's volume.
 */
export class HitSoundPlayer {
  private readonly bank: SampleBank;
  private sources: SampleSources;
  private slide: { readonly key: string; readonly loops: readonly LoopHandle[] } | null = null;

  constructor(bank: SampleBank, sources: SampleSources) {
    this.bank = bank;
    this.sources = sources;
  }

  /** Switches beatmap set and/or skin. Stops the slide sound. */
  setSources(sources: SampleSources): void {
    this.stopSliderSlide();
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

  /** Effect volume, 0..1. */
  setVolume(volume: number): void {
    this.bank.setVolume(volume);
  }

  /** Plays the hit sound of a circle, a spinner or one slider edge. */
  playHitSound(info: HitSoundInfo): void {
    const volume = gainOf(info);
    for (const url of hitSoundUrls(info, this.sources)) this.bank.play(url, volume);
  }

  /** Plays the tick sound of a slider; `info` is the slider's `hitSound`. */
  playSliderTick(info: HitSoundInfo): void {
    const url = sliderTickUrl(info, this.sources);
    if (url !== null) this.bank.play(url, gainOf(info));
  }

  /**
   * Starts looping the slide sound of a slider; `info` is the slider's
   * `hitSound`. One slide sound plays at a time: starting the one already
   * playing does nothing, starting a different one replaces it.
   *
   * When one of its samples is not loaded yet nothing starts (the loading is
   * started instead) and the call does not count: calling again, e.g. on the
   * next frame of tracking, starts the sound once the samples are there.
   */
  startSliderSlide(info: HitSoundInfo): void {
    const urls = sliderSlideUrls(info, this.sources);
    const volume = gainOf(info);
    const key = `${volume}|${urls.join('|')}`;
    if (this.slide !== null && this.slide.key === key) return;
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
  playSkinSound(name: SkinSoundName, volume = 1): void {
    const url = skinSoundUrl(name, this.sources);
    if (url !== null) this.bank.play(url, volume);
  }

  /** Loops a non-hit skin sound (e.g. `spinnerspin`) until the handle is stopped. */
  loopSkinSound(name: SkinSoundName, volume = 1): LoopHandle {
    const url = skinSoundUrl(name, this.sources);
    return url === null ? { setVolume() {}, stop() {} } : this.bank.playLoop(url, volume);
  }
}
