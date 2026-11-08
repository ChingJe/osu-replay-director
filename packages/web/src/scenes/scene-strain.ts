/**
 * The curve of a beatmap's strain that the scenes draw, and so also what decides whether there is
 * one to draw (see `elementShown`): both use the same skills.
 */

import type { SceneData } from '@ord/core';

/** The skills the strain graph adds up (`aimNoSliders` repeats `aim` and is left out). */
const STRAIN_SKILLS = ['aim', 'speed', 'flashlight'];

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
