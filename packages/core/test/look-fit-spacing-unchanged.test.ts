/**
 * `fitSpacing` changes nothing where the letter spacing is no wider than the style was made for:
 * every card, pack of a set and standalone style that reads the theme's spacing is drawn with and
 * without the property, in its own theme and at half the spacing it was made for, and the whole
 * frame trees (shrink, text widths, letter spacing) are the same, with each of the three measurers.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { lookCases } from './look-cases.ts';
import type { LookCase } from './look-cases.ts';
import {
  SPACING_READERS,
  designSpacingOf,
  spacedTheme,
  withoutFitSpacing,
} from './look-spacing.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';

const strip = (manifest: StylePackManifest): StylePackManifest =>
  withoutFitSpacing(manifest) as StylePackManifest;

/** The cases of the packs that read the spacing, in the theme `adapt` makes of the pack's own. */
function readers(
  adapt: (theme: LookCase['request']['theme'], pack: string) => LookCase['request']['theme'],
  dress?: (manifest: StylePackManifest) => StylePackManifest,
): LookCase[] {
  return lookCases(adapt, dress).filter(
    (one) => SPACING_READERS.has(one.pack) && designSpacingOf(one.pack) !== null,
  );
}

function differences(
  adapt: Parameters<typeof readers>[0],
  surface: (one: LookCase) => boolean,
): string[] {
  const kept = readers(adapt).filter(surface);
  const stripped = readers(adapt, strip).filter(surface);
  expect(kept.length).toBeGreaterThan(50);
  expect(stripped).toHaveLength(kept.length);
  const different: string[] = [];
  kept.forEach((one, at) => {
    const measurers = [MEASURER, PESSIMISTIC_MEASURER, fontMeasurer(one.request.theme.fonts)];
    for (const measuring of measurers) {
      for (const moment of one.moments) {
        const a = JSON.stringify(one.frame(measuring, moment));
        const b = JSON.stringify(stripped[at]!.frame(measuring, moment));
        if (a !== b) different.push(`${one.pack} | ${one.where} | ${moment}`);
      }
    }
  });
  return [...new Set(different)];
}

const SURFACES: readonly [string, (one: LookCase) => boolean][] = [
  ['cards', (one) => one.surface === 'card'],
  ['packs of the sets', (one) => one.surface === 'hud' && one.look !== 'other'],
  ['standalone styles', (one) => one.surface === 'hud' && one.look === 'other'],
];

describe('a style that says fitSpacing, with the letter spacing it was made for or less', () => {
  for (const [name, surface] of SURFACES) {
    it(`draws the ${name} as without it in their own theme`, () => {
      expect(differences((theme) => theme, surface)).toEqual([]);
    }, 300_000);

    it(`draws the ${name} as without it at half the spacing they were made for`, () => {
      const half = (theme: Parameters<typeof spacedTheme>[0], pack: string) =>
        spacedTheme(theme, theme.fonts, designSpacingOf(pack)! / 2);
      expect(differences(half, surface)).toEqual([]);
    }, 300_000);
  }
});
