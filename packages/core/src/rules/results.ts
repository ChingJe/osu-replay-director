/**
 * The results a judgement can have, and the statistics kept of them.
 *
 * The set follows osu!lazer's `HitResult` for osu!standard, so that both
 * stable's and lazer's rules can say what they judged. The four results of a
 * circle, a spinner or a whole slider are written as osu! shows them, 300,
 * 100, 50 and 0 for a miss (lazer calls them great, ok, meh and miss); the
 * others use lazer's names.
 */

/** A 300, 100, 50 or miss (0). */
export type BaseResult = 300 | 100 | 50 | 0;

/**
 * Every result a judgement can have:
 *
 * - `BaseResult`: circles, spinners, whole sliders, and lazer's slider heads.
 * - `largeTickHit` / `largeTickMiss`: slider ticks and repeats (and stable's
 *   heads); they count towards the combo.
 * - `smallTickHit` / `smallTickMiss`: points that do not count towards the
 *   combo (lazer's classic slider tails).
 * - `sliderTailHit`: a slider tail that adds to the combo.
 * - `ignoreHit` / `ignoreMiss`: judged without counting towards accuracy
 *   (lazer's slider bodies; `ignoreMiss` is a missed tail that keeps the combo).
 * - `smallBonus` / `largeBonus`: spinner rotations.
 */
export type HitResult =
  | BaseResult
  | 'largeTickHit'
  | 'largeTickMiss'
  | 'smallTickHit'
  | 'smallTickMiss'
  | 'sliderTailHit'
  | 'ignoreHit'
  | 'ignoreMiss'
  | 'smallBonus'
  | 'largeBonus';

const MISSES: ReadonlySet<HitResult> = new Set<HitResult>([
  0,
  'largeTickMiss',
  'smallTickMiss',
  'ignoreMiss',
]);

/** Whether `result` counts as hit (every result but the misses). */
export function isHit(result: HitResult): boolean {
  return !MISSES.has(result);
}

/**
 * Results that leave the combo alone, hit or missed (as in lazer, where
 * they do not affect the combo): small ticks, ignored results and spinner
 * bonuses.
 */
const COMBO_NEUTRAL: ReadonlySet<HitResult> = new Set<HitResult>([
  'smallTickHit',
  'smallTickMiss',
  'ignoreHit',
  'ignoreMiss',
  'smallBonus',
  'largeBonus',
]);

/** Whether `result` adds to the combo when hit, or breaks it when missed. */
export function affectsCombo(result: HitResult): boolean {
  return !COMBO_NEUTRAL.has(result);
}

/** Whether `result` is ignored: judged, but worth no score and no combo. */
export function isIgnored(result: HitResult): boolean {
  return result === 'ignoreHit' || result === 'ignoreMiss';
}

/** How many judgements of each result a play has had; a missing key is 0. */
export type HitStatistics = Partial<Record<HitResult, number>>;

/** The number of 300s, 100s, 50s and misses: what stable's score screen shows. */
export interface HitCounts {
  count300: number;
  count100: number;
  count50: number;
  countMiss: number;
}

/** The 300s, 100s, 50s and misses among `statistics`. */
export function hitCounts(statistics: Readonly<HitStatistics>): HitCounts {
  return {
    count300: statistics[300] ?? 0,
    count100: statistics[100] ?? 0,
    count50: statistics[50] ?? 0,
    countMiss: statistics[0] ?? 0,
  };
}
