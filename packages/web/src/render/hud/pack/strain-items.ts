/**
 * The strain graph's list `strains`: the beatmap's strain peaks smoothed over three sections and
 * scaled to 0–1, one item per section of the graph.
 */

import { STYLE_PACK_LIMITS } from '@ord/core';
import type { Item, StrainPeaks, Value } from '@ord/core';

/**
 * The skills the combined curve adds up. `aimNoSliders` is aim measured another way, not a skill
 * of its own; skills a newer calculator adds are left out until they are known.
 */
const SUMMED_SKILLS = ['aim', 'speed', 'flashlight'] as const;

/** A peak as it counts: finite and positive, else 0. */
const clean = (value: number | undefined): number =>
  value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;

/** Each value with its neighbours' weights ¼, ½, ¼ (a missing neighbour counts 0). */
function smoothed(values: readonly number[]): number[] {
  return values.map(
    (value, i) => (values[i - 1] ?? 0) * 0.25 + value * 0.5 + (values[i + 1] ?? 0) * 0.25,
  );
}

/** `values` divided by `highest`; all 0 when there is no positive highest. */
const scaled = (values: readonly number[], highest: number): number[] =>
  values.map((value) => (highest > 0 ? value / highest : 0));

const cache = new WeakMap<StrainPeaks, readonly Item[]>();

/**
 * One item per section (at most `STYLE_PACK_LIMITS.strainSections`): `x` is the middle of the
 * section, 0–1 of the graph; `aim` and `speed` are each skill smoothed and divided by the highest
 * of the two; `total` is the sum of aim, speed and flashlight, smoothed, divided by its own
 * highest. A peak that is not a positive number counts 0. The skills have one value per section
 * (the calculator gives them the same length). No value without strain data; an empty list when
 * there is no section.
 */
export function strainItems(strains: StrainPeaks | undefined): Value {
  if (strains === undefined) return null;
  const known = cache.get(strains);
  if (known !== undefined) return known as Item[];
  let sections = 0;
  for (const name of SUMMED_SKILLS) {
    sections = Math.max(sections, strains.skills[name]?.length ?? 0);
  }
  sections = Math.min(sections, STYLE_PACK_LIMITS.strainSections);
  const skill = (name: string): number[] =>
    Array.from({ length: sections }, (_, i) => clean(strains.skills[name]?.[i]));
  const aim = smoothed(skill('aim'));
  const speed = smoothed(skill('speed'));
  const summed = Array.from({ length: sections }, (_, i) => {
    let sum = 0;
    for (const name of SUMMED_SKILLS) sum += clean(strains.skills[name]?.[i]);
    return sum;
  });
  const total = smoothed(summed);
  const skillsHighest = Math.max(0, ...aim, ...speed);
  const totalHighest = Math.max(0, ...total);
  const aimScaled = scaled(aim, skillsHighest);
  const speedScaled = scaled(speed, skillsHighest);
  const totalScaled = scaled(total, totalHighest);
  const items = Array.from({ length: sections }, (_, i): Item => ({
    x: (i + 0.5) / sections,
    aim: aimScaled[i]!,
    speed: speedScaled[i]!,
    total: totalScaled[i]!,
  }));
  cache.set(strains, items);
  return items;
}
