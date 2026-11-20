/**
 * Every set of styles in `SETS` is whole: it has its theme, its layout preset and its twelve
 * packs, and the checks of the sets (snapshots, boxes) include all of them. A set added to
 * `SETS` that lacks one of these fails here, so that no set goes unchecked.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-preset/builtin-layout-presets.ts';
import { SET_BOXES } from '../src/style-pack/builtin/sets/geometry.ts';
import { SETS, SET_MANIFESTS, setManifests } from '../src/style-pack/builtin/sets/index.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { CHECKED_SETS, checkedPacks } from './set-pack-states.ts';

describe('the sets of styles', () => {
  it('are all checked, each with its theme', () => {
    expect(SETS.length).toBeGreaterThan(0);
    expect(CHECKED_SETS.map(({ tokens }) => tokens.id)).toEqual(SETS.map((tokens) => tokens.id));
    for (const { tokens, theme } of CHECKED_SETS) {
      expect(theme, tokens.id).toBe(BUILTIN_THEMES[tokens.id]);
      expect(theme, tokens.id).toBeDefined();
    }
  });

  it('have each their layout preset, with the twelve packs of the set', () => {
    const types = Object.keys(SET_BOXES).sort();
    for (const tokens of SETS) {
      const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === `builtin:${tokens.id}`);
      expect(preset, tokens.id).toBeDefined();
      expect(preset!.name).toBe(tokens.name);
      expect(preset!.theme).toBe(BUILTIN_THEMES[tokens.id]);
      const own = preset!.layout.elements.filter((element) =>
        element.styleId.endsWith(`.${tokens.id}`),
      );
      expect(own.map((element) => element.type).sort(), tokens.id).toEqual(types);
      expect(
        setManifests(tokens)
          .map((manifest) => manifest.type)
          .sort(),
        tokens.id,
      ).toEqual(types);
    }
  });

  it('have every pack in the checks of the packs', () => {
    const checked = new Set(checkedPacks().map(({ manifest }) => manifest.id));
    for (const manifest of SET_MANIFESTS) expect(checked.has(manifest.id), manifest.id).toBe(true);
    expect(SET_MANIFESTS).toHaveLength(SETS.length * Object.keys(SET_BOXES).length);
  });
});
