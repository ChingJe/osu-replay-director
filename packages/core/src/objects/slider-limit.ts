/**
 * The most points the sliders of a beatmap may have together: the vertices of their paths, and
 * their heads, ticks, repeats and tails.
 */
export const MAX_SLIDER_POINTS = 2_000_000;

/** The sliders of a beatmap have more than {@link MAX_SLIDER_POINTS} points. */
export class BeatmapTooLargeError extends Error {
  constructor() {
    super(`The sliders of the beatmap have more than ${MAX_SLIDER_POINTS} points`);
    this.name = 'BeatmapTooLargeError';
  }
}

/** Throws {@link BeatmapTooLargeError} when a path of `vertices` is over the bound by itself. */
export function checkPathSize(vertices: number): void {
  if (vertices > MAX_SLIDER_POINTS) throw new BeatmapTooLargeError();
}

/** Counts the points of a beatmap's sliders as they are built. */
export class SliderPointCount {
  #count = 0;

  /** Throws {@link BeatmapTooLargeError} once the points together are over the bound. */
  add(points: number): void {
    this.#count += points;
    if (this.#count > MAX_SLIDER_POINTS) throw new BeatmapTooLargeError();
  }
}
