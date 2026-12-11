// Draws every built-in look in every case made from real answers of the osu! API (players of every
// rank tier and name shape, beatmaps of every kind, scores with unusual mods, leaderboard places;
// recorded in the local data folder) with the real `PackRenderer` and the fonts of the page, and
// runs the text box checker on the nodes it measured: the unit tests' version of this
// (`packages/web/test/variety-looks-real.test.ts`) measures with the widths of the shipped fonts,
// this one with the fonts themselves. What is let pass is in `variety-looks-known.ts` and, for the
// system's fonts, in `look-text-boxes-allowed.ts`. The cases
// are named by their category in the recording, never by a player, a beatmap or a score.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { varietyLookCases } from '../packages/core/test/variety-look-checks.ts';
import type { LookCase } from '../packages/core/test/look-cases.ts';
import { shapeProblems, staleEntries, unlisted } from '../test-support/look-allowlist.ts';
import type { Checked } from '../test-support/look-allowlist.ts';
import { LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { varietyCases } from '../test-support/variety-looks.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';
import { REAL_FONT_ALLOWED } from './look-text-boxes-allowed.ts';
import { REAL_FONT_VARIETY_KNOWN } from './variety-looks-known.ts';

describeWithLocalData(
  'the text boxes of the built-in styles in the real fonts, drawn from real answers',
  [LOCAL_FILES.apiFixturesVarietyManifest],
  () => {
    let harness: HarnessPage;
    let cases: LookCase[];
    const checked: Checked[] = [];

    beforeAll(async () => {
      cases = varietyLookCases(varietyCases());
      harness = await openHarness('card-shot-harness', 'window.__lookChecks !== undefined');
      const { page } = harness;
      for (const found of cases) {
        const moments = await page.evaluate(
          ([request, options]) => window.__lookChecks!.run(request, options),
          [found.request, { pictures: false }] as const,
        );
        if (moments.map((moment) => moment.name).join() !== found.moments.join()) {
          throw new Error(
            `${found.pack} | ${found.where}: the page drew ${moments.map((m) => m.name)}`,
          );
        }
        // A case is one place in the list whichever moment shows the problem.
        for (const moment of moments) {
          checked.push({
            pack: found.pack,
            where: found.where,
            measurer: 'real-font',
            platform: process.platform,
            tier: found.tier,
            report: moment.report,
          });
        }
      }
    }, 1_800_000);

    afterAll(async () => {
      await harness?.close();
    });

    it('draws every look in every case, with texts', () => {
      expect(harness.errors).toEqual([]);
      expect(checked.length).toBe(cases.reduce((total, found) => total + found.moments.length, 0));
      for (const kind of ['playerCard', 'beatmapCard', 'results', 'leaderboard', 'thumbnail']) {
        const texts = checked.filter((entry) => entry.pack.startsWith(`builtin:${kind}.`));
        expect(texts.length, kind).toBeGreaterThan(0);
        expect(
          texts.some((entry) => entry.report.texts.length > 0),
          kind,
        ).toBe(true);
      }
    });

    it('have no overlap, overflow or squeeze that is not on the list of known ones', () => {
      // The problems of the system's fonts that the made-up data shows are the same here.
      expect(unlisted(checked, [...REAL_FONT_ALLOWED, ...REAL_FONT_VARIETY_KNOWN], true)).toEqual(
        [],
      );
    });

    it('leave no entry of the list of known ones that does not match where it says it does', () => {
      expect(staleEntries(checked, REAL_FONT_VARIETY_KNOWN, process.platform)).toEqual([]);
    });

    it('give every known one a reason, the real-font measurer and a tier', () => {
      expect(shapeProblems(REAL_FONT_VARIETY_KNOWN, ['real-font'])).toEqual([]);
      for (const entry of REAL_FONT_VARIETY_KNOWN) expect(entry.measurers).toEqual(['real-font']);
    });
  },
);
