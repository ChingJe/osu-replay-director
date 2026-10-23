/**
 * The music clock of an export's playback sessions: a clock the frame clock sets (`set`), which
 * never plays a sound. The video's audio is mixed offline (`audio/`), so the picture follows the
 * frame being drawn instead of an audio clock, however fast or slow the drawing is.
 */

import type { SessionMusic } from '../playback/session.ts';
import type { SessionHitSounds } from '../playback/session.ts';
import { SILENT_SOUND } from '../audio/sample-bank.ts';

export class ManualMusic implements SessionMusic {
  private time = 0;
  private playing = false;

  /** Moves the clock to `time` (beatmap ms). */
  set(time: number): void {
    this.time = time;
  }

  currentTime(): number {
    return this.time;
  }

  /** No audio clock: sounds are never scheduled. */
  contextTimeAt(): number | null {
    return null;
  }

  pause(): void {
    this.playing = false;
  }

  resume(): void {
    this.playing = true;
  }

  seek(time: number): void {
    this.time = time;
  }

  setRate(): void {}

  get isPlaying(): boolean {
    return this.playing;
  }
}

/** Hit sounds that play nothing (the offline mix has them). */
export const SILENT_HIT_SOUNDS: SessionHitSounds = Object.freeze({
  playHitSound: () => SILENT_SOUND,
  playSliderTick: () => SILENT_SOUND,
  playSkinSound: () => SILENT_SOUND,
  startSliderSlide: () => {},
  stopSliderSlide: () => {},
  loopSkinSound: () => SILENT_SOUND,
});
