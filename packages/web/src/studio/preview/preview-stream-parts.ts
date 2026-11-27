/**
 * Parts of the preview stream that do not touch its ring: the output limiter, the weights of a
 * crossing, the new sound of a crossing kept apart, and the value of a ramp.
 */

/**
 * Where the output limiter starts to turn the sound down while the mix is normalised: -1 dBFS,
 * the peak ceiling the export normalises to. The curve leaves the knee with the slope of 1, so a
 * sample a float above the ceiling comes out as it went in. A mix the export finished stays at or
 * below it, so the limiter leaves every sound that is at the export's level alone, sample for
 * sample.
 */
const LIMIT_KNEE = 10 ** (-1 / 20);
/** What is left above the knee for the limiter's curve to fall into: the output stays below full scale. */
const LIMIT_ROOM = 1 - LIMIT_KNEE;

/**
 * The sound after the master bus's last stage. While the mix is normalised: unchanged up to
 * `LIMIT_KNEE`, and above it bent smoothly (a tangent curve that starts at the slope of 1) toward
 * full scale, which it does not go over. Not normalised (`normalizing` false): the export writes
 * the mix as it is, peaks between -1 dBFS and full scale included, so nothing below full scale is
 * touched and only what goes over it is held at it. The preview mixes with faders and a gain that
 * can take a sound over full scale (a fader moved up, a gain not yet corrected), and the output
 * must not clip then.
 */
export function limit(sample: number, normalizing = true): number {
  const level = Math.abs(sample);
  if (!normalizing) return level <= 1 ? sample : Math.sign(sample);
  if (level <= LIMIT_KNEE) return sample;
  const bent = LIMIT_KNEE + LIMIT_ROOM * Math.tanh((level - LIMIT_KNEE) / LIMIT_ROOM);
  return sample < 0 ? -bent : bent;
}

/** The gains of a crossing at `k` of `length` frames: the old sound's and the new one's. */
export function crossing(k: number, length: number, power: boolean): [number, number] {
  const u = (k + 0.5) / length;
  return power ? [Math.cos((u * Math.PI) / 2), Math.sin((u * Math.PI) / 2)] : [1 - u, u];
}

/**
 * The new sound of a crossing, kept apart from the old sound (which stays in the ring, already
 * faded out), so that each side is multiplied by its own normalisation gain while they cross.
 */
export interface Fade {
  /** The stream index of its first frame, and its length. */
  readonly start: number;
  readonly length: number;
  /** The project whose sound it is. */
  readonly mix: number;
  /**
   * The gain the old sound is at while they cross, null until the join of `mix` fixes it (the
   * output's gain is used until then); it goes on to the target the output's gain was ramping to
   * at the join, at the same step, so that a ramp in progress is not frozen.
   */
  oldNorm: number | null;
  oldTarget: number;
  oldStep: number;
}

/** The value of a ramp from `from` to `target` by `step` a frame, `frames` frames on. */
export function rampValue(from: number, target: number, step: number, frames: number): number {
  if (step === 0 || from === target) return from;
  const value = from + step * frames;
  return step > 0 ? Math.min(target, value) : Math.max(target, value);
}

/** Where a run of the stream's frames is in the video. */
export interface Label {
  /** The stream index of the run's first frame. */
  readonly stream: number;
  /** The video frame of it. */
  readonly video: number;
  readonly gen: number;
  readonly mix: number;
}
