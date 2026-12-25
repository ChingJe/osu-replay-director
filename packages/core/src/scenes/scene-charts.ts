/**
 * The figures behind the charts and lists of the scenes: the beatmap's strain curve, the
 * player's plays per month, the judgement bars and the player's best scores with this play among
 * them. They are plain data worked out from a play's `SceneData`, so the scene's renderer and the
 * values a style pack reads (`sceneValues`) share one computation, in the same order of
 * arithmetic, which a card that must look the same either way depends on.
 */

import type { SceneData } from './scene-data.ts';
import { sceneText } from './scene-data.ts';
import { formatClockTime } from '../text.ts';

// ---------------------------------------------------------------------------
// Strain
// ---------------------------------------------------------------------------

/**
 * The skills the strain graph adds up, in the order they are summed and stacked (`aimNoSliders`
 * repeats `aim` and is left out). osu!lazer's difficulty is made of aim, speed and reading, with
 * flashlight when the play has it.
 */
export const STRAIN_SKILLS = ['aim', 'speed', 'reading', 'flashlight'] as const;
export type StrainSkill = (typeof STRAIN_SKILLS)[number];

/** The fewest sections a beatmap's strain needs to be drawn as a curve. */
const MIN_STRAIN_SECTIONS = 2;

/** `values` smoothed over three sections; the ends keep to the sections they have. */
function smoothed(values: readonly number[], length: number): number[] {
  return Array.from({ length }, (_, i) => {
    let sum = 0;
    let count = 0;
    for (let at = Math.max(0, i - 1); at <= Math.min(length - 1, i + 1); at++) {
      sum += values[at] ?? 0;
      count++;
    }
    return sum / count;
  });
}

/**
 * The strain graph's values by skill: each known skill smoothed over three sections on its own
 * (a section past a skill's end counts 0), all as long as the longest skill. A skill the
 * calculator did not report (flashlight without FL, reading from an older calculator) is all 0.
 */
function strainSkillCurves(
  strains: NonNullable<SceneData['beatmap']['strains']>,
): Record<StrainSkill, number[]> {
  const length = Math.max(0, ...STRAIN_SKILLS.map((name) => strains.skills[name]?.length ?? 0));
  const curve = (name: StrainSkill): number[] => smoothed(strains.skills[name] ?? [], length);
  return {
    aim: curve('aim'),
    speed: curve('speed'),
    reading: curve('reading'),
    flashlight: curve('flashlight'),
  };
}

/**
 * The strain graph's values: the skills' smoothed curves added up per section (aim, speed,
 * reading, flashlight, in that order), so that the parts of a stacked graph add up to it.
 */
export function strainCurve(strains: NonNullable<SceneData['beatmap']['strains']>): number[] {
  const parts = strainSkillCurves(strains);
  return parts.aim.map(
    (aim, i) => aim + parts.speed[i]! + parts.reading[i]! + parts.flashlight[i]!,
  );
}

/**
 * A point of the strain curve: along the beatmap (0–1), and how high, as a share of the highest
 * of the added-up curve. `value` is the sum of the four skills' shares (to float rounding), so
 * a graph that stacks them ends on the curve.
 */
export interface StrainPoint {
  readonly x: number;
  readonly value: number;
  readonly aim: number;
  readonly speed: number;
  readonly reading: number;
  readonly flashlight: number;
}

/**
 * The strain curve as points to draw; empty when the beatmap has fewer than two sections. The
 * highest point of `value` is 1 (a beatmap with no strain at all stays at 0).
 */
export function strainPoints(strains: SceneData['beatmap']['strains']): StrainPoint[] {
  if (strains === null) return [];
  const parts = strainSkillCurves(strains);
  const curve = strainCurve(strains);
  if (curve.length < MIN_STRAIN_SECTIONS) return [];
  const peak = Math.max(...curve, 1e-9);
  return curve.map((value, index) => ({
    x: index / Math.max(1, curve.length - 1),
    value: value / peak,
    aim: parts.aim[index]! / peak,
    speed: parts.speed[index]! / peak,
    reading: parts.reading[index]! / peak,
    flashlight: parts.flashlight[index]! / peak,
  }));
}

/**
 * The points thinned to about `max`: one for each stretch of an even division of the curve, the
 * highest of the stretch (the whole point, so the skills still add up to it), so that the peaks
 * stay. The curve still runs from end to end: the first and the last point are kept as well, so
 * the first and the last stretch give two points each, and the result has at most `max + 2`
 * points. A curve of at most `max` points is returned as it is.
 */
export function thinnedPoints(points: readonly StrainPoint[], max: number): readonly StrainPoint[] {
  const length = points.length;
  if (length <= max) return points;
  const kept: StrainPoint[] = [];
  for (let bin = 0; bin < max; bin++) {
    const from = Math.floor((bin * length) / max);
    const to = Math.floor(((bin + 1) * length) / max);
    let best = from;
    for (let at = from + 1; at < to; at++) if (points[at]!.value > points[best]!.value) best = at;
    if (bin === 0 && best !== 0) kept.push(points[0]!);
    kept.push(points[best]!);
    if (bin === max - 1 && best !== length - 1) kept.push(points[length - 1]!);
  }
  return kept;
}

/** Whether the strain has a flashlight skill, so that a legend lists it. */
export function hasFlashlightStrain(strains: SceneData['beatmap']['strains']): boolean {
  return (strains?.skills.flashlight?.length ?? 0) > 0;
}

/** The steps of the time axis under the strain curve, seconds, shortest first. */
const TICK_STEPS_S = [15, 30, 60, 120, 300, 600] as const;

/** The most ticks the time axis has, the one at 0 included, whenever a step makes that few. */
const MAX_STRAIN_TICKS = 6;

/** A tick of the time axis under the strain curve. */
export interface StrainTick {
  /** Along the curve, 0–1. */
  readonly x: number;
  /** The time it marks, `m:ss`. */
  readonly label: string;
}

/**
 * The time axis under the strain curve: ticks from 0 every 15, 30, 60, 120, 300 or 600 seconds,
 * the shortest step that gives at most {@link MAX_STRAIN_TICKS} ticks (the longest when none
 * does). The curve covers `rangeMs` of the play's own time, first section to last; a tick's `x`
 * is its time over that range. Empty for a range of nothing.
 */
export function strainTicks(rangeMs: number): StrainTick[] {
  if (!(rangeMs > 0) || !Number.isFinite(rangeMs)) return [];
  const rangeS = rangeMs / 1000;
  const step =
    TICK_STEPS_S.find((candidate) => Math.floor(rangeS / candidate) + 1 <= MAX_STRAIN_TICKS) ??
    TICK_STEPS_S[TICK_STEPS_S.length - 1]!;
  const ticks: StrainTick[] = [];
  for (let time = 0; time <= rangeS; time += step) {
    ticks.push({ x: (time * 1000) / rangeMs, label: formatClockTime(time, 'floor') });
  }
  return ticks;
}

/**
 * How much play time the strain curve covers, ms: from its first section to its last, at the
 * play's clock rate (`strains.sectionMs` is in beatmap time, which a rate stretches). 0 without
 * a curve.
 */
export function strainRangeMs(strains: SceneData['beatmap']['strains'], rate: number): number {
  if (strains === null || !(rate > 0)) return 0;
  const sections = strainCurve(strains).length;
  return sections < MIN_STRAIN_SECTIONS ? 0 : ((sections - 1) * strains.sectionMs) / rate;
}

// ---------------------------------------------------------------------------
// Plays per month
// ---------------------------------------------------------------------------

/** A round step for an axis with `max` at the top: 1, 2 or 5 times a power of ten. */
export function niceStep(max: number, ticks = 2.5): number {
  if (!(max > 0)) return 1;
  const raw = max / ticks;
  const power = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / power;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * power;
}

/** A tick's number written short: `800`, `1.5k`. */
export function shortNumber(value: number): string {
  return value >= 1000 ? `${value / 1000}k` : String(value);
}

export const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** The most year labels the axis of the plays per month carries. */
const YEAR_LABELS = 9;

/** One month of the plays-per-month chart. */
export interface MonthlyPlay {
  /** Along the chart, 0–1. */
  readonly x: number;
  /** How high, as a share of the axis's top (`count` ÷ the top the ticks reach). */
  readonly y: number;
  readonly count: number;
  /** `Mar 2024`. */
  readonly month: string;
  readonly year: string;
  /** The year, for the month under which the axis writes it (a January, not every year); else null. */
  readonly yearLabel: string | null;
  /** The month with the most plays (the first of them). */
  readonly peak: boolean;
}

export interface MonthlyPlays {
  readonly points: readonly MonthlyPlay[];
  /** The axis: where each tick is as a share of the top, and what it says. */
  readonly ticks: readonly { readonly y: number; readonly label: string }[];
  /** The span of years, `2019 – 2025`. */
  readonly span: string;
  /** The highest count (at least 1), the one the chart's `Peak` writes. */
  readonly peakCount: number;
}

/** The empty chart: a player with fewer than two months of plays has none. */
const NO_PLAYS: MonthlyPlays = { points: [], ticks: [], span: '', peakCount: 1 };

/**
 * Every month from the first of `months` (oldest first, `month` as `YYYY-MM`) to the last, 0 for
 * those it has no count of: a stretch without plays is as long on the chart as it was. Of more than
 * `most`, the newest.
 */
export function everyMonth(
  months: readonly { month: string; count: number }[],
  most: number,
): { month: string; count: number }[] {
  const at = (month: string): number =>
    Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
  const counts = new Map(months.map(({ month, count }) => [at(month), count]));
  const [first, last] = [months[0], months.at(-1)];
  if (first === undefined || last === undefined) return [];
  const start = Math.max(at(first.month), at(last.month) - most + 1);
  return Array.from({ length: at(last.month) - start + 1 }, (_, index) => {
    const month = start + index;
    const year = String(Math.floor(month / 12)).padStart(4, '0');
    return {
      month: `${year}-${String((month % 12) + 1).padStart(2, '0')}`,
      count: counts.get(month) ?? 0,
    };
  });
}

/** The plays per month (oldest first, `month` as `YYYY-MM`) as the chart draws them. */
export function monthlyPlays(months: readonly { month: string; count: number }[]): MonthlyPlays {
  if (months.length < 2) return NO_PLAYS;
  const year = (month: string): string => month.slice(0, 4);
  const peak = Math.max(...months.map((m) => m.count), 1);
  const step = niceStep(peak);
  const top = Math.ceil((peak * 1.08) / step) * step;
  const years = [...new Set(months.map((m) => year(m.month)))];
  const every = Math.max(1, Math.ceil(years.length / YEAR_LABELS));
  const peakIndex = months.findIndex((m) => m.count === peak);
  const points = months.map((month, index): MonthlyPlay => {
    const labelled = month.month.endsWith('-01') && years.indexOf(year(month.month)) % every === 0;
    return {
      x: index / Math.max(1, months.length - 1),
      y: month.count / top,
      count: month.count,
      month: `${MONTH_NAMES[Number(month.month.slice(5, 7)) - 1] ?? ''} ${year(month.month)}`,
      year: year(month.month),
      yearLabel: labelled ? year(month.month) : null,
      peak: index === peakIndex,
    };
  });
  const ticks: { y: number; label: string }[] = [];
  for (let value = 0; value <= top; value += step) {
    ticks.push({ y: value / top, label: shortNumber(value) });
  }
  return {
    points,
    ticks,
    span: `${year(months[0]!.month)} – ${year(months[months.length - 1]!.month)}`,
    peakCount: peak,
  };
}

// ---------------------------------------------------------------------------
// Judgements
// ---------------------------------------------------------------------------

/** The judgements in order, with their names, kinds and the field of their counts. */
const JUDGEMENT_KINDS = [
  { name: '300', kind: 'great', field: 'play.count300', count: 'count300' },
  { name: '100', kind: 'ok', field: 'play.count100', count: 'count100' },
  { name: '50', kind: 'meh', field: 'play.count50', count: 'count50' },
  { name: 'Miss', kind: 'miss', field: 'play.countMiss', count: 'countMiss' },
] as const;

/** One judgement of a play with its share of all the judgements. */
export interface JudgementItem {
  readonly name: string;
  readonly kind: string;
  readonly count: number;
  /** The count as written (`1,284`). */
  readonly text: string;
  /** The count as a share of all four. */
  readonly share: number;
  /**
   * The counts of the judgements before this one added up (a whole number, so a bar that puts
   * this one at `room * countBefore / total` gets the same float as any other way of writing it).
   */
  readonly countBefore: number;
  /** How many of the judgements before this one have a count (a bar puts a gap after each). */
  readonly usedBefore: number;
}

/** How many judgements a play has in all: the four counts added up. */
export function judgementTotal(data: SceneData): number {
  const { counts } = data.play;
  return JUDGEMENT_KINDS.reduce((sum, judgement) => sum + counts[judgement.count], 0);
}

/** The four judgements of a play, with where each stands in a bar of the counts. */
export function judgementItems(data: SceneData): JudgementItem[] {
  const { counts } = data.play;
  const total = judgementTotal(data);
  let countBefore = 0;
  let usedBefore = 0;
  return JUDGEMENT_KINDS.map((judgement) => {
    const count = counts[judgement.count];
    const share = total > 0 ? count / total : 0;
    const item: JudgementItem = {
      name: judgement.name,
      kind: judgement.kind,
      count,
      text: sceneText(data, judgement.field) ?? '0',
      share,
      countBefore,
      usedBefore,
    };
    countBefore += count;
    if (count > 0) usedBefore += 1;
    return item;
  });
}

// ---------------------------------------------------------------------------
// Best scores
// ---------------------------------------------------------------------------

/**
 * How long ago `then` was before `now`: `today`, `5d ago`, `3mo ago`, `2y ago`. A time after
 * `now` was not ago at all and reads `later`, so that it is not taken for today.
 */
export function agoText(then: number, now: number): string {
  if (then > now) return 'later';
  const days = Math.floor((now - then) / 86_400_000);
  if (days < 1) return 'today';
  if (days < 31) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30.44)}mo ago`;
  // A year is 365.25 days, so the 365th day is a whole year old, not none.
  return `${Math.max(1, Math.floor(days / 365.25))}y ago`;
}

/** How many rows of the best scores a card shows at once. */
const TOP_PLAYS_VIEW_ROWS = 8;

/** How many rows above this play a card shows, so that the play is not at the very top. */
const TOP_PLAYS_ROWS_ABOVE = 3;

/**
 * The first row a card shows of the best scores (`length` rows with this play among them, at
 * row `index` from 0): three rows above this play, kept within the list so that a list that
 * has {@link TOP_PLAYS_VIEW_ROWS} rows or more always fills the view. 0 when this play takes no
 * place among them (`index` null).
 */
export function topPlayWindow(index: number | null, length: number): number {
  if (index === null) return 0;
  const last = Math.max(0, length - TOP_PLAYS_VIEW_ROWS);
  return Math.min(Math.max(0, index - TOP_PLAYS_ROWS_ABOVE), last);
}

/**
 * How many rows, from the first in view, have a picture: the rows in view, and the one that
 * the play's insertion pushes out of it.
 */
export const TOP_PLAYS_PICTURE_ROWS = TOP_PLAYS_VIEW_ROWS + 1;

/** A row of the player's best scores: a score of the website, a score the user added, or this play. */
export interface TopPlayRow {
  readonly grade: SceneData['play']['grade'];
  readonly mods: readonly string[];
  readonly maxCombo: number;
  readonly accuracy: number;
  readonly pp: number | null;
  /** When it was set; null for this play and for a score the user added. */
  readonly endedAt: number | null;
}

/** The play of the scene as a row. */
export function thisPlayRow(data: SceneData): TopPlayRow {
  return {
    grade: data.play.grade,
    mods: (sceneText(data, 'play.mods') ?? 'NM').split(' '),
    maxCombo: data.play.maxCombo,
    accuracy: data.play.accuracy,
    pp: data.play.pp,
    endedAt: null,
  };
}

/**
 * The time the rows' ages are counted from: when the website's data was had (the player's
 * profile, which a job keeps), else the newest score. The best scores are the player's list as
 * of then, not as of the play, so counting from the play would put the scores set after it in
 * the future. Never before the newest score, in case the profile came from an older answer.
 */
export function topPlaysNow(data: SceneData): number {
  const scores = data.online?.topPlays ?? [];
  const newest = Math.max(0, ...scores.map((s) => s.endedAt));
  return Math.max(newest, data.player.online?.fetchedAt ?? 0);
}
