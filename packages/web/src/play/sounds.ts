/**
 * Which sound each engine event plays. Pure: the result is a description that
 * `playSoundAction` hands to the `HitSoundPlayer`.
 *
 * The slide loop is not an event sound: it follows the tracking state, see
 * `PlayStates.slidingSlider`.
 */

import type { GameEvent, HitSoundInfo, ProcessedBeatmap, Slider } from '@ord/core';
import type { HitSoundPlayer } from '../audio/hitsound-player.ts';
import type { SkinSoundName } from '../audio/hitsounds.ts';

export type SoundAction =
  /** The hit sound of a circle, a spinner or one slider edge. */
  | { readonly type: 'hit'; readonly info: HitSoundInfo }
  /** A slider tick. */
  | { readonly type: 'tick'; readonly info: HitSoundInfo }
  /** A skin sound that is not a hit sound. */
  | { readonly type: 'skin'; readonly name: SkinSoundName };

/**
 * The `combobreak` sound plays when the lost combo is greater than this, as
 * in stable.
 */
export const COMBO_BREAK_SOUND_COMBO = 20;

/**
 * Index into `Slider.edgeSounds` of a scoring point: head 0, a repeat
 * `spanIndex + 1`, the tail `slides`. Null for a tick (it has no edge sound).
 */
export function edgeSoundIndex(slider: Slider, eventIndex: number): number | null {
  const event = slider.events[eventIndex];
  if (!event) return null;
  switch (event.kind) {
    case 'head':
      return 0;
    case 'repeat':
      return event.spanIndex + 1;
    case 'tail':
      return slider.slides;
    case 'tick':
      return null;
  }
}

function sliderAt(beatmap: ProcessedBeatmap, objectIndex: number): Slider | null {
  const object = beatmap.hitObjects[objectIndex];
  return object && object.kind === 'slider' ? object : null;
}

/** The sound an engine event plays, or null when it is silent. */
export function soundActionFor(event: GameEvent, beatmap: ProcessedBeatmap): SoundAction | null {
  switch (event.type) {
    case 'judgement': {
      // A slider's own judgement is silent: its points and its end sound.
      if (event.objectKind === 'slider' || event.result === 0) return null;
      const object = beatmap.hitObjects[event.objectIndex];
      return object ? { type: 'hit', info: object.hitSound } : null;
    }
    case 'sliderPoint': {
      if (!event.hit) return null;
      const slider = sliderAt(beatmap, event.objectIndex);
      if (!slider) return null;
      if (event.kind === 'tick') return { type: 'tick', info: slider.hitSound };
      // The tail is judged up to 36 ms early; its sound belongs to `sliderEnd`.
      if (event.kind === 'tail') return null;
      const index = edgeSoundIndex(slider, event.eventIndex);
      const info = index === null ? undefined : slider.edgeSounds[index];
      return info ? { type: 'hit', info } : null;
    }
    case 'sliderEnd': {
      if (!event.tailHit) return null;
      const slider = sliderAt(beatmap, event.objectIndex);
      const info = slider?.edgeSounds[slider.slides];
      return info ? { type: 'hit', info } : null;
    }
    case 'spinnerSpin':
      return event.bonus ? { type: 'skin', name: 'spinnerbonus' } : null;
    case 'comboBreak':
      return event.combo > COMBO_BREAK_SOUND_COMBO ? { type: 'skin', name: 'combobreak' } : null;
    case 'failed':
      return { type: 'skin', name: 'failsound' };
    case 'sliderTracking':
    case 'shake':
    case 'completed':
      return null;
  }
}

export function playSoundAction(
  player: Pick<HitSoundPlayer, 'playHitSound' | 'playSliderTick' | 'playSkinSound'>,
  action: SoundAction,
): void {
  switch (action.type) {
    case 'hit':
      player.playHitSound(action.info);
      return;
    case 'tick':
      player.playSliderTick(action.info);
      return;
    case 'skin':
      player.playSkinSound(action.name);
      return;
  }
}
