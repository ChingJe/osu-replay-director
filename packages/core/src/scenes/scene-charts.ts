/**
 * The figures behind the charts and lists of the scenes: the beatmap's strain curve, the
 * player's plays per month, the judgement bars and the player's best scores with this play among
 * them. They are plain data worked out from a play's `SceneData`, so the scene's renderer and the
 * values a style pack reads (`sceneValues`) share one computation, in the same order of
 * arithmetic, which a card that must look the same either way depends on.
 */

import type { OsuScore } from '../api-osu.ts';
import type { SceneData } from './scene-data.ts';
import { sceneText } from './scene-data.ts';

// ---------------------------------------------------------------------------
// Strain
// ---------------------------------------------------------------------------

/** The skills the strain graph adds up (`aimNoSliders` repeats `aim` and is left out). */
const STRAIN_SKILLS = ['aim', 'speed', 'flashlight'];

/** The fewest sections a beatmap's strain needs to be drawn as a curve. */
export const MIN_STRAIN_SECTIONS = 2;

/** The strain graph's values: the known skills summed per section, smoothed over 3 sections. */
export function strainCurve(strains: NonNullable<SceneData['beatmap']['strains']>): number[] {
  const skills = STRAIN_SKILLS.map((name) => strains.skills[name]).filter((v) => v !== undefined);
  const length = Math.max(0, ...skills.map((values) => values.length));
  const sums = Array.from({ length }, (_, i) =>
    skills.reduce((sum, values) => sum + (values[i] ?? 0), 0),
  );
  return sums.map((_, i) => {
    const window = sums.slice(Math.max(0, i - 1), i + 2);
    return window.reduce((sum, value) => sum + value, 0) / window.length;
  });
}

/** A point of the strain curve: along the beatmap (0–1) and how high, as a share of the highest. */
export interface StrainPoint {
  readonly x: number;
  readonly value: number;
}

/**
 * The strain curve as points to draw; empty when the beatmap has fewer than two sections. The
 * highest point is 1 (a beatmap with no strain at all stays at 0).
 */
export function strainPoints(strains: SceneData['beatmap']['strains']): StrainPoint[] {
  const curve = strains === null ? [] : strainCurve(strains);
  if (curve.length < MIN_STRAIN_SECTIONS) return [];
  const peak = Math.max(...curve, 1e-9);
  return curve.map((value, index) => ({
    x: index / Math.max(1, curve.length - 1),
    value: value / peak,
  }));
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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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
      month: `${MONTHS[Number(month.month.slice(5, 7)) - 1] ?? ''} ${year(month.month)}`,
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
export const JUDGEMENT_KINDS = [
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

/** How long ago `then` was before `now`: `today`, `5d ago`, `3mo ago`, `2y ago`. */
export function agoText(then: number, now: number): string {
  const days = Math.floor((now - then) / 86_400_000);
  if (days < 1) return 'today';
  if (days < 31) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30.44)}mo ago`;
  return `${Math.floor(days / 365.25)}y ago`;
}

/** A row of the player's best scores: a score of the website, or this play. */
export interface TopPlayRow {
  readonly grade: SceneData['play']['grade'];
  readonly mods: readonly string[];
  readonly maxCombo: number;
  readonly accuracy: number;
  readonly pp: number | null;
  /** When it was set; null for this play. */
  readonly endedAt: number | null;
}

/** The mods of a website score as the scenes write them (`NM` for none). */
function scoreMods(data: SceneData, score: OsuScore): string[] {
  const text = sceneText({ ...data, play: { ...data.play, mods: score.mods } }, 'play.mods');
  return (text ?? 'NM').split(' ');
}

/** A website score as a row. */
export function scoreRow(data: SceneData, score: OsuScore): TopPlayRow {
  return {
    grade: score.rank,
    mods: scoreMods(data, score),
    maxCombo: score.maxCombo,
    accuracy: score.accuracy,
    pp: score.pp,
    endedAt: score.endedAt,
  };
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

/** The time the rows' ages are counted from: when the play was set, else the newest score. */
export function topPlaysNow(data: SceneData): number {
  const scores = data.online?.topPlays ?? [];
  return data.player.playedAt ?? Math.max(0, ...scores.map((s) => s.endedAt));
}
