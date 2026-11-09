/**
 * What the preview knows of the loudness the export will normalise the mix to: not measured, being
 * measured, or measured (the integrated loudness of the whole mix and the gain that brings it to
 * the target). The mix worker measures; the mixer shows this and asks for a new measure.
 */

export type LoudnessReading =
  /** Nothing known yet: the mix is not normalised, or it was not measured for this project yet. */
  | { readonly state: 'none' }
  /** The preview has no sound (no audio output), so nothing can be measured; the export still normalises. */
  | { readonly state: 'unavailable' }
  | { readonly state: 'measuring' }
  /** `lufs` is -Infinity for a silent mix; `gainDb` is what the export multiplies the mix by. */
  | { readonly state: 'measured'; readonly lufs: number; readonly gainDb: number }
  | { readonly state: 'failed' };

/** What a measure came to, as the worker tells it: null when the mix could not be measured. */
export interface LoudnessResult {
  readonly lufs: number;
  /** The linear gain the export applies (1 for a silent mix, lowered where the peak would clip). */
  readonly gain: number;
}

/** The reading of `result`. */
export function readingOf(result: LoudnessResult | null): LoudnessReading {
  if (result === null) return { state: 'failed' };
  return { state: 'measured', lufs: result.lufs, gainDb: 20 * Math.log10(result.gain) };
}

/** The loudness reading, kept for whoever shows it; `subscribe` is called on every change. */
export class LoudnessStatus {
  private current: LoudnessReading = { state: 'none' };
  private readonly listeners = new Set<() => void>();

  get reading(): LoudnessReading {
    return this.current;
  }

  set(reading: LoudnessReading): void {
    const before = this.current;
    if (
      before.state === reading.state &&
      (before.state !== 'measured' ||
        (reading.state === 'measured' &&
          before.lufs === reading.lufs &&
          before.gainDb === reading.gainDb))
    ) {
      return;
    }
    this.current = reading;
    for (const listener of this.listeners) listener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
