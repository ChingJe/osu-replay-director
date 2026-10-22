/**
 * The looping sounds of a play for the offline mix: when a slider's slide sound plays (while its
 * ball is tracked) and when a spinner's spin sound plays (while it is spun) with its rising
 * pitch. The player starts and stops these loops frame by frame from the engine's state
 * (`PlayStates.slidingSlider`, `spinningSpinner`, `spinnerSpinRate`); this runs the same engine
 * over the whole play in steps of `stepMs` and records the same decisions, so the mix sounds as
 * the preview did.
 */

import type { Game, GameFrame, HitSoundInfo, ProcessedBeatmap } from '@ord/core';

/** One stretch of a looping sound, beatmap ms. */
export type LoopSpan =
  | {
      readonly kind: 'slide';
      readonly start: number;
      readonly end: number;
      readonly info: HitSoundInfo;
    }
  /** `rates`: the spin sound's playback rate (`spinnerSpinRate`) at each step, in time order. */
  | {
      readonly kind: 'spin';
      readonly start: number;
      readonly end: number;
      readonly rates: readonly { readonly time: number; readonly rate: number }[];
    };

/**
 * The loops of a play: a fresh engine fed `frames` (the session's frames with their updates,
 * `framesWithUpdates`) and advanced every `stepMs` (10 by default) of beatmap time from the
 * first frame to the end. `spinnerFrequencyModulate` false keeps the spin rate at 1.
 */
export function loopSpans(
  game: Game,
  frames: Iterable<GameFrame>,
  beatmap: ProcessedBeatmap,
  options: { stepMs?: number; spinnerFrequencyModulate: boolean },
): LoopSpan[] {
  void game;
  void frames;
  void beatmap;
  void options;
  throw new Error('not implemented');
}
