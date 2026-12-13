/**
 * A built-in style is what its JSON says: the style a folder or an archive holds is its manifest
 * written out, so a copy that went through JSON has to draw the same frames as the built-in one,
 * in every case the look checks have and in each of the shipped fonts. Anything a built-in style
 * carries outside its data (a function on a node, a property that is not enumerable) shows here.
 */
import { describe, expect, it } from 'vitest';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { FONT_IDS } from '../src/theme/theme.ts';
import { lookCases } from './look-cases.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';

const copy = (manifest: StylePackManifest): StylePackManifest =>
  JSON.parse(JSON.stringify(manifest)) as StylePackManifest;

describe('a built-in style through JSON', () => {
  for (const font of FONT_IDS) {
    it(`draws the same frames in every case, all text in ${font}`, () => {
      const adapt = <T extends { fonts: object }>(theme: T): T => ({
        ...theme,
        fonts: { display: font, body: font, numbers: font },
      });
      const own = lookCases(adapt);
      const copied = lookCases(adapt, copy);
      expect(copied.length).toBe(own.length);
      const differ: string[] = [];
      for (const [at, entry] of own.entries()) {
        const other = copied[at]!;
        const moment = entry.moments[0]!;
        if (
          JSON.stringify(entry.frame(MEASURER, moment)) !==
          JSON.stringify(other.frame(MEASURER, moment))
        ) {
          differ.push(`${entry.pack} (${entry.where})`);
        }
      }
      expect(differ).toEqual([]);
    });
  }
});
