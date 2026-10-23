/**
 * The sample files a sound of the mix plays and their gains: the `HitSoundPlayer`'s lookup and
 * volumes, without playing anything. This is what the mix plan's `samplesOf` is given.
 */

import type { HitSoundInfo } from '@ord/core';
import {
  hitSoundUrls,
  skinSoundUrl,
  sliderSlideUrls,
  sliderTickUrl,
} from '../../audio/hitsounds.ts';
import type { SampleSources } from '../../audio/hitsounds.ts';
import type { SoundAction } from '../../playback/sounds.ts';

/**
 * A sound the plan looks up: one of `soundTimeline`'s, or the slide loop of a slider (its body
 * hit sound, `Slider.hitSound`). The spinner's spin loop is the skin sound `spinnerspin`.
 */
export type MixSoundAction = SoundAction | { readonly type: 'slide'; readonly info: HitSoundInfo };

export interface MixSample {
  url: string;
  gain: number;
}

/** A hit sound's volume (0–100) as a gain, as the player plays it. */
function gainOf(info: HitSoundInfo): number {
  return info.volume / 100;
}

/** The samples of each sound, looked up in `sources` as the player does. */
export function mixSampleLookup(
  sources: SampleSources,
): (action: MixSoundAction) => readonly MixSample[] {
  const all = (urls: readonly (string | null)[], gain: number): MixSample[] =>
    urls.filter((url): url is string => url !== null).map((url) => ({ url, gain }));
  return (action) => {
    switch (action.type) {
      case 'hit':
        return all(hitSoundUrls(action.info, sources), gainOf(action.info));
      case 'tick':
        return all([sliderTickUrl(action.info, sources)], gainOf(action.info));
      case 'slide':
        return all(sliderSlideUrls(action.info, sources), gainOf(action.info));
      case 'skin':
        // Skin sounds play at full volume, under the effects volume only.
        return all([skinSoundUrl(action.name, sources)], 1);
    }
  };
}
