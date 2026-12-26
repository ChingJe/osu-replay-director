/**
 * Every set of styles in `SETS` is whole: it has its theme, its layout preset and its
 * packs, and the checks of the sets (snapshots, boxes) include all of them. A set added to
 * `SETS` that lacks one of these fails here, so that no set goes unchecked.
 */
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { ARC_TOKENS } from '../src/style-packs/builtin/sets/arc.ts';
import type { SetTokens } from '../src/style-packs/builtin/sets/token-types.ts';
import { PRESET_ELEMENT_TYPES, SET_BOXES } from '../src/style-packs/builtin/sets/geometry.ts';
import { SETS, SET_MANIFESTS, setManifests } from '../src/style-packs/builtin/sets/index.ts';
import { CHECKED_SETS, checkedPacks } from './set-pack-states.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

describe('the sets of styles', () => {
  it('are all checked, each with its theme', () => {
    expect(SETS.length).toBeGreaterThan(0);
    expect(CHECKED_SETS.map(({ tokens }) => tokens.id)).toEqual(SETS.map((tokens) => tokens.id));
    for (const { tokens, theme } of CHECKED_SETS) {
      expect(theme, tokens.id).toBe(tokens.theme);
      expect(theme.baseId, tokens.id).toBe(themeIdOfLook(tokens.id));
    }
  });

  it('have each their layout preset, with the packs of the set', () => {
    const types = Object.keys(SET_BOXES).sort();
    // The layout preset of a set places every element but the ones it leaves out for the user to add.
    const placedTypes = [...PRESET_ELEMENT_TYPES].sort();
    for (const tokens of SETS) {
      const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === `builtin:${tokens.id}`);
      expect(preset, tokens.id).toBeDefined();
      expect(preset!.name).toBe(tokens.name);
      for (const clip of savedElementClips(preset!.parts.tracks)) {
        expect(clip.theme, tokens.id).toEqual(tokens.theme);
      }
      const own = savedElementClips(preset!.parts.tracks).filter((element) =>
        element.styleId.endsWith(`.${tokens.id}`),
      );
      expect(own.map((element) => element.type).sort(), tokens.id).toEqual(placedTypes);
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

/** Whether a set writes `var(--ink)` (or says its track is the ink) in its tokens. */
function writesInk(tokens: SetTokens): boolean {
  return JSON.stringify(tokens).includes('var(--ink)') || tokens.palette.track === 'ink';
}

describe('the ink of the sets', () => {
  it('is something every set that writes in it has: the ink option exists for its packs to read', () => {
    for (const tokens of SETS) {
      if (writesInk(tokens)) expect(tokens.ink, tokens.id).not.toBeNull();
    }
    // The check does see a colour written in the ink by a set that has none.
    const stray = { ...ARC_TOKENS, palette: { ...ARC_TOKENS.palette, mark: 'var(--ink)' } };
    expect(ARC_TOKENS.ink).toBeNull();
    expect(writesInk(stray)).toBe(true);
    expect(writesInk({ ...ARC_TOKENS, palette: { ...ARC_TOKENS.palette, track: 'ink' } })).toBe(
      true,
    );
  });
});
