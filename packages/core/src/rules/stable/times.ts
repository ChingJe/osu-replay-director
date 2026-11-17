/**
 * The whole milliseconds stable judges slider and spinner times at.
 *
 * Stable keeps object times in whole milliseconds. A slider's scoring
 * points and end are sums of floating-point durations that it truncates,
 * and replays show that a time which is exactly a whole millisecond in
 * exact arithmetic lands one millisecond earlier: the sums come out just
 * below it. So a slider time `t` becomes the last whole millisecond before
 * `t`. (Spinner and circle times come from the file and are whole already.)
 *
 * The same holds for a time that exact arithmetic puts a hair above a whole
 * millisecond. Beatmap files hold single-precision values written out in
 * double precision (a slider length of 89.9999976158143, a multiplier of
 * 1.79999990463257), so the double-precision end of such a slider is a few
 * millionths of a millisecond above the whole one, a difference that
 * single precision does not have. Replays judge these sliders as if the
 * time were exactly the whole millisecond, so the time is rounded to single
 * precision first.
 */

/** The last whole millisecond strictly before `time`, as a single-precision number. */
export function stableSliderTime(time: number): number {
  return Math.ceil(Math.fround(time)) - 1;
}
