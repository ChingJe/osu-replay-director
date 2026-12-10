/**
 * The looping sounds of a playback: the slide sound of the slider that is tracked and the spin
 * sound of the spinner that is spun. They follow the state of the play every frame.
 */

import type { ObjectState, ProcessedBeatmap } from '@ord/core';
import type { SoundHandle } from '../audio/sample-bank.ts';
import type { PlayStates } from './play-states.ts';
import type { ChosenHitSounds, SessionHitSounds } from './session.ts';
import { spinnerSpinRate } from './sounds.ts';

export class LoopSounds {
  private readonly beatmap: ProcessedBeatmap;
  /** The player of the playback itself: it plays where nothing else is chosen. */
  private readonly own: SessionHitSounds;
  /** The skin's `SpinnerFrequencyModulate` of the playback itself. */
  private readonly ownModulates: boolean;
  private spinLoop: SoundHandle | null = null;
  /** Whether the spin sound that is looping rises in pitch (the skin it was started with). */
  private spinModulates = true;
  /** The player whose slide sound is looping, so that it is stopped by the one that started it. */
  private slidePlayer: SessionHitSounds | null = null;

  constructor(beatmap: ProcessedBeatmap, own: SessionHitSounds, ownModulates: boolean) {
    this.beatmap = beatmap;
    this.own = own;
    this.ownModulates = ownModulates;
  }

  /**
   * Keeps the looping sounds in step with what is being tracked and spun.
   * @param heard What the project hears at `now`: `'none'` where it has no game sound (the loops
   *   stop), null where the playback's own is heard.
   */
  update(
    now: number,
    heard: ChosenHitSounds | 'none' | null,
    states: PlayStates,
    objects: readonly ObjectState[],
  ): void {
    // Where the project has no game sound the loops do not play, and a loop that is on stops.
    const silent = heard === 'none';
    const chosen = silent ? null : heard;
    const hitSounds = chosen?.player ?? this.own;
    const sliding = states.slidingSlider;
    const slider = sliding === null ? undefined : this.beatmap.hitObjects[sliding];
    // Asked for on every frame of tracking: the player starts it once its samples are there.
    if (slider && !silent) {
      // A slide that goes on into a moment heard with another player is stopped where it started.
      if (this.slidePlayer !== null && this.slidePlayer !== hitSounds) {
        this.slidePlayer.stopSliderSlide();
      }
      this.slidePlayer = hitSounds;
      hitSounds.startSliderSlide(slider.hitSound, chosen?.level?.hit);
    } else this.stopSlide();

    const spinning = silent ? null : states.spinningSpinner(objects, now);
    if (spinning !== null && this.spinLoop === null) {
      this.spinLoop = hitSounds.loopSkinSound('spinnerspin', chosen?.level?.effect);
      this.spinModulates = chosen?.spinnerFrequencyModulate ?? this.ownModulates;
    } else if (spinning === null && this.spinLoop !== null) {
      this.spinLoop.stop();
      this.spinLoop = null;
    }
    const state = spinning === null ? undefined : objects[spinning];
    // The level of the mix at this moment, as the export applies it over the whole loop.
    if (this.spinLoop !== null) this.spinLoop.setVolume(chosen?.level?.effect ?? 1);
    if (this.spinLoop !== null && state?.kind === 'spinner') {
      this.spinLoop.setRate(this.spinModulates ? spinnerSpinRate(state) : 1);
    }
  }

  /** Stops the slide sound, wherever it was started. */
  private stopSlide(): void {
    (this.slidePlayer ?? this.own).stopSliderSlide();
    this.slidePlayer = null;
  }

  /** Stops both loops. */
  stop(): void {
    this.stopSlide();
    this.spinLoop?.stop();
    this.spinLoop = null;
  }
}
