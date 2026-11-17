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
 * The same holds for a time that double-precision arithmetic puts a hair
 * above a whole millisecond. Beatmap files hold single-precision values
 * written out in double precision (a slider length of 89.9999976158143, a
 * multiplier of 1.79999990463257), so the double-precision end of such a
 * slider is a few millionths of a millisecond above the whole one, a
 * difference that stable's single-precision arithmetic does not have.
 * Replays judge these sliders as if the time were exactly the whole
 * millisecond, so the time is rounded to single precision first.
 *
 * Rounding the finished double to single precision only approximates
 * stable's arithmetic, which rounds at each step. It also makes the window
 * grow with the time: half the spacing of single-precision numbers is
 * about 0.004 ms at 100 000 ms, 0.016 ms at 500 000 ms and 0.125 ms at
 * 3 600 000 ms. The replays at hand have no slider past 205 000 ms whose
 * judgement depends on this, and none at later times that tells it from a
 * fixed window of a millisecond's thousandth, so the single-precision
 * model is kept as the one that explains the data at small times.
 */

/**
 * The last whole millisecond strictly before `time` once `time` is rounded
 * to single precision (so a time within rounding of a whole millisecond
 * counts as that millisecond).
 */
export function stableSliderTime(time: number): number {
  return Math.ceil(Math.fround(time)) - 1;
}
