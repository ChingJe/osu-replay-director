/**
 * What the built-in styles show of a country set to be its flag: the flag in its own shape, the
 * code where there is no flag, and nothing where there is no country.
 */
import { describe, expect, it } from 'vitest';
import { flagRatio } from '../src/style-packs/run/flags.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { COUNTRY_STYLES, framesWith, themeOf } from './country-code-cases.ts';

interface Shown {
  readonly flags: { id: string; ratio: number }[];
  readonly texts: string[];
}

function shown(frame: readonly FrameNode[]): Shown {
  const flags: Shown['flags'] = [];
  const texts: string[] = [];
  const walk = (nodes: readonly FrameNode[]): void => {
    for (const node of nodes) {
      if (node.type === 'group') walk(node.children);
      else if (node.type === 'text') texts.push(node.text);
      else if (node.type === 'image' && node.src?.source === 'flag') {
        flags.push({ id: node.src.id, ratio: node.width / node.height });
      }
    }
  };
  walk(frame);
  return { flags, texts };
}

/** The first state of `manifest` that has a country, with `code` as that country. */
function drawn(manifest: StylePackManifest, code: string): Shown {
  for (const { frame } of framesWith(manifest, themeOf(manifest), { countryAs: 'flag' }, code)) {
    const found = shown(frame());
    if (found.flags.length > 0 || writes(found, code)) return found;
  }
  return { flags: [], texts: [] };
}

const writes = (found: Shown, code: string): boolean =>
  found.texts.some((text) => new RegExp(`(^|[^A-Za-z])${code}($|[^A-Za-z])`, 'u').test(text));

describe.each(COUNTRY_STYLES.map((manifest) => [manifest.id, manifest] as const))(
  '%s with the country as its flag',
  (_id, manifest) => {
    it.each(['TW', 'JP', 'PL', 'CH', 'NP', 'SA'])(
      'draws the flag of %s in its own shape',
      (code) => {
        const found = drawn(manifest, code);
        expect(found.flags.length).toBeGreaterThan(0);
        for (const flag of found.flags) {
          expect(flag.id).toBe(code);
          expect(flag.ratio).toBeCloseTo(flagRatio(code), 6);
        }
        expect(writes(found, code)).toBe(false);
      },
    );

    it('writes a code that has no flag', () => {
      const found = drawn(manifest, 'XX');
      expect(found.flags).toEqual([]);
      expect(writes(found, 'XX')).toBe(true);
    });

    it('draws neither without a country', () => {
      for (const { frame } of framesWith(manifest, themeOf(manifest), { countryAs: 'flag' }, '')) {
        expect(shown(frame()).flags).toEqual([]);
      }
    });
  },
);
