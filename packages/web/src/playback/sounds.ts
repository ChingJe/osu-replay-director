/**
 * Which sound each engine event plays. Pure: the result is a description that
 * `playSoundAction` hands to the `HitSoundPlayer`. `soundTimeline` lists the
 * sounds of a whole playback in time order, so that each can be scheduled
 * ahead of the frame that reaches it.
 *
 * The slide loop is not an event sound: it follows the tracking state, see
 * `PlayStates.slidingSlider`.
 *
 * The spinner's pitch constants come from osu!lazer's `DrawableSpinner`
 * (Copyright (c) ppy Pty Ltd, MIT Licence; see THIRD_PARTY_NOTICES.md).
 */

import { isHit } from '@ord/core';
import type { GameEvent, HitSoundInfo, ProcessedBeatmap, Slider, SpinnerState } from '@ord/core';
import type { HitSoundPlayer } from '../audio/hitsound-player.ts';
import type { SkinSoundName } from '../audio/hitsounds.ts';
import type { SoundHandle } from '../audio/sample-bank.ts';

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
      if (event.objectKind === 'slider' || !isHit(event.result)) return null;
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
    case 'markedFailed':
    case 'completed':
      return null;
  }
}

/**
 * Playback rate of the looping `spinnerspin` sound: it rises with the
 * spinner's progress, from 20 000 Hz at the start by 40 000 Hz per filled
 * spinner to at most 100 000 Hz, relative to a 44 100 Hz sample, as in
 * stable. Constants as in osu!lazer's `DrawableSpinner`,
 * which takes them from stable's audio engine. The progress is not capped at
 * a full spinner, so the pitch rises on during the bonus spins.
 */
export function spinnerSpinRate(state: SpinnerState): number {
  const progress =
    state.requiredSpins > 0 ? state.totalRotation / (2 * Math.PI) / state.requiredSpins : 1;
  return Math.min(100_000, 20_000 + Math.max(0, progress) * 40_000) / 44_100;
}

/** A sound and the beatmap time it belongs to. */
export interface TimedSound {
  readonly time: number;
  readonly action: SoundAction;
}

/**
 * The sounds of `events`, sorted by time (events of the same time keep their
 * order). For Auto these are known in advance: its inputs are fixed, so a
 * playback, however its frames fall, produces the same events.
 */
export function soundTimeline(
  events: readonly GameEvent[],
  beatmap: ProcessedBeatmap,
): TimedSound[] {
  const sounds: TimedSound[] = [];
  for (const event of events) {
    const action = soundActionFor(event, beatmap);
    if (action !== null) sounds.push({ time: event.time, action });
  }
  // `Array.prototype.sort` is stable.
  return sounds.sort((a, b) => a.time - b.time);
}

/**
 * Plays a sound at context time `when` (seconds; now when absent) and
 * returns the handle that cancels it.
 */
export function playSoundAction(
  player: Pick<HitSoundPlayer, 'playHitSound' | 'playSliderTick' | 'playSkinSound'>,
  action: SoundAction,
  when?: number,
  level: Readonly<{ hit: number; effect: number }> | null = null,
): SoundHandle {
  switch (action.type) {
    case 'hit':
      return level === null
        ? player.playHitSound(action.info, when)
        : player.playHitSound(action.info, when, level.hit);
    case 'tick':
      return level === null
        ? player.playSliderTick(action.info, when)
        : player.playSliderTick(action.info, when, level.hit);
    case 'skin':
      return level === null
        ? player.playSkinSound(action.name, when)
        : player.playSkinSound(action.name, when, level.effect);
  }
}
