import { clampUnit } from '@ord/core';

/** What lies over the gameplay picture at a failure. */
export interface FailureShade {
  /** The alpha of the black. */
  readonly dark: number;
  /** The alpha of the red, over the black. */
  readonly red: number;
  readonly redColour: number;
}

/**
 * The shade at `progress` 0–1 of the failure effect. An effect that `rests` on its end stays on the
 * picture for as long as the video goes on, so its red rises and goes back while the dark stays.
 */
export function failureShade(progress: number, rests: boolean): FailureShade {
  const p = clampUnit(progress);
  return rests
    ? { dark: 0.45 * p, red: Math.sin(p * Math.PI) * 0.34 + 0.08 * p, redColour: 0xbe141e }
    : { dark: 0.3 * p, red: 0.4 * p, redColour: 0x8a0a16 };
}
