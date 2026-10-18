/** Spinner rules shared by every rule set. */

/**
 * Completed fraction of a spinner; `rotations` may be fractional. A spinner
 * that requires no rotation is complete from the start.
 */
export function spinnerProgress(rotations: number, requiredSpins: number): number {
  return requiredSpins > 0 ? rotations / requiredSpins : 1;
}
