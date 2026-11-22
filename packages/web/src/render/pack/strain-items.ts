/**
 * The strain graph's list `strains`: the beatmap's strain peaks smoothed over three sections and
 * scaled to 0–1, one item per section of the graph.
 */

import { STYLE_PACK_LIMITS } from '@ord/core';
import type { Item, StrainPeaks, Value } from '@ord/core';

/** A peak as it counts: finite and positive, else 0. */
const clean = (value: number | undefined): number =>
  value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;

/** Each value with its neighbours' weights ¼, ½, ¼ (a missing neighbour counts 0). */
function smoothed(values: readonly number[]): number[] {
  return values.map(
    (value, i) => (values[i - 1] ?? 0) * 0.25 + value * 0.5 + (values[i + 1] ?? 0) * 0.25,
  );
}

const cache = new WeakMap<StrainPeaks, readonly Item[]>();

/**
 * One item per section (at most `STYLE_PACK_LIMITS.strainSections`, the longest of the skills
 * counts): `x` is the middle of the section, 0–1 of the graph; `aim`, `speed` and `reading` are
 * each skill smoothed over its own sections and divided by the highest of the three (0 past a
 * skill's end); `total` is the sum of aim, speed, reading and flashlight, smoothed, divided by its
 * own highest; `readingPart` is the share of `total` that reading makes up (`total` times the
 * smoothed reading over the smoothed sum), so it never passes `total`. A peak that is not a
 * positive number counts 0. No value without strain data; an empty list when there is no
 * section. The items are shared between frames and are not to be changed.
 */
export function strainItems(strains: StrainPeaks | undefined): Value {
  if (strains === undefined) return null;
  const known = cache.get(strains);
  if (known !== undefined) return known as Item[];
  const cleaned = (name: string): number[] =>
    (strains.skills[name] ?? []).slice(0, STYLE_PACK_LIMITS.strainSections).map(clean);
  const aimPeaks = cleaned('aim');
  const speedPeaks = cleaned('speed');
  const readingPeaks = cleaned('reading');
  const flashlightPeaks = cleaned('flashlight');
  const sections = Math.max(
    aimPeaks.length,
    speedPeaks.length,
    readingPeaks.length,
    flashlightPeaks.length,
  );
  const aim = smoothed(aimPeaks);
  const speed = smoothed(speedPeaks);
  const reading = smoothed(readingPeaks);
  const summed = Array.from(
    { length: sections },
    (_, i) =>
      (aimPeaks[i] ?? 0) +
      (speedPeaks[i] ?? 0) +
      (readingPeaks[i] ?? 0) +
      (flashlightPeaks[i] ?? 0),
  );
  const total = smoothed(summed);
  const skillsHighest = Math.max(0, ...aim, ...speed, ...reading);
  const totalHighest = Math.max(0, ...total);
  const items: readonly Item[] = Array.from({ length: sections }, (_, i): Item => {
    const share = (value: number | undefined, highest: number): number =>
      highest > 0 ? (value ?? 0) / highest : 0;
    const totalShare = share(total[i], totalHighest);
    // Smoothing is linear, so the smoothed reading is at most the smoothed sum; the minimum only
    // guards the last bit of rounding.
    const readingShare = total[i]! > 0 ? Math.min(1, (reading[i] ?? 0) / total[i]!) : 0;
    return {
      x: (i + 0.5) / sections,
      aim: share(aim[i], skillsHighest),
      speed: share(speed[i], skillsHighest),
      reading: share(reading[i], skillsHighest),
      total: totalShare,
      readingPart: totalShare * readingShare,
    };
  });
  cache.set(strains, items);
  return items as Item[];
}

/**
 * The highest `reading` of the sections of `strainItems`, 0–1 of the graph's height: how tall the
 * reading part of the graph gets anywhere. No value without strain data.
 */
export function readingPeak(strains: StrainPeaks | undefined): Value {
  const items = strainItems(strains);
  if (items === null) return null;
  return Math.max(0, ...(items as Item[]).map((item) => item.reading as number));
}
