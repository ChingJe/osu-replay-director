/**
 * Runs the built-in encoder's export again in software when its hardware attempt stalls. The
 * graphics card's encoder can accept frames and never output one (a driver at fault), and it
 * never reports an error; the attempt then ends with an `EncoderStalledError`, and what the
 * graphics card could not do is done on the CPU, from the first frame. A software attempt that
 * stalls too, or fails otherwise, fails the export: there is nothing left to fall back to.
 */

import type { EncoderSettings } from '@ord/core';
import type { Acceleration } from './codecs.ts';
import { EncoderStalledError } from './encoder-watch.ts';

/** The user's choice: `auto` tries the graphics card's encoder first, `software` never does. */
export type HardwareChoice = 'auto' | 'software';

export interface HardwareFallback {
  choice: HardwareChoice;
  /**
   * One whole attempt at the export (the encoder, the mix, every frame, the end of the file) with
   * the encoder `acceleration` allows. It must leave nothing running when it rejects.
   */
  attempt(acceleration: Acceleration): Promise<void>;
  /**
   * Called when a hardware attempt stalled, before the software one: the export tells the user
   * and empties the file the abandoned attempt wrote. May reject (a cancel): then there is no retry.
   */
  beforeRetry(): Promise<void>;
}

/** The choice a job's settings make: `auto` unless the built-in encoder is set to software only (ffmpeg has none). */
export function hardwareChoiceOf(encoder: EncoderSettings): HardwareChoice {
  return encoder.kind === 'webcodecs' && encoder.hardware === 'software' ? 'software' : 'auto';
}

/** The acceleration of the first attempt. */
export function firstAcceleration(choice: HardwareChoice): Acceleration {
  return choice === 'software' ? 'prefer-software' : 'no-preference';
}

/** Runs the attempts as described above. */
export async function encodeWithFallback(options: HardwareFallback): Promise<void> {
  try {
    await options.attempt(firstAcceleration(options.choice));
    return;
  } catch (error) {
    if (!(error instanceof EncoderStalledError) || !error.hardware) throw error;
  }
  await options.beforeRetry();
  await options.attempt('prefer-software');
}
