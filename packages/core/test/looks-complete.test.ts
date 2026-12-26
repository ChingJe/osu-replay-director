import { describe, expect, it } from 'vitest';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { SCENE_KINDS } from '../src/scene-kinds.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { CARD_LOOKS } from '../src/style-packs/builtin/cards/tokens.ts';
import { SET_ELEMENT_TYPES } from '../src/style-packs/builtin/sets/geometry.ts';
import { SETS } from '../src/style-packs/builtin/sets/index.ts';
import { THUMBNAIL_BY_LOOK } from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import { LOOK_IDS, themeIdOfLook } from '../src/theme/looks.ts';
import { BUILTIN_THEMES, BUILTIN_THEME_IDS, BUILTIN_THEME_NAMES } from '../src/theme/theme.ts';

/** The built-in layout presets that are a look: those named by a look id. */
const LOOK_PRESETS = BUILTIN_LAYOUT_PRESETS.filter((preset) =>
  (LOOK_IDS as readonly string[]).includes(preset.id.slice('builtin:'.length)),
);

const NAMES = LOOK_IDS.map((id) => BUILTIN_THEME_NAMES[themeIdOfLook(id)]);

describe('every list of the built-in looks has the same looks, in the same order', () => {
  it('has looks to check', () => {
    expect(LOOK_IDS.length).toBeGreaterThan(0);
  });

  it('SETS', () => {
    expect(SETS.map((tokens) => tokens.id)).toEqual([...LOOK_IDS]);
    expect(SETS.map((tokens) => tokens.name)).toEqual(NAMES);
  });

  it('CARD_LOOKS', () => {
    expect(CARD_LOOKS.map((tokens) => tokens.id)).toEqual([...LOOK_IDS]);
    expect(CARD_LOOKS.map((tokens) => tokens.name)).toEqual(NAMES);
  });

  it('THUMBNAIL_BY_LOOK', () => {
    expect(Object.keys(THUMBNAIL_BY_LOOK)).toEqual([...LOOK_IDS]);
    expect(LOOK_IDS.map((id) => THUMBNAIL_BY_LOOK[id].id)).toEqual(
      LOOK_IDS.map((id) => `builtin:thumbnail.${id}`),
    );
    expect(LOOK_IDS.map((id) => THUMBNAIL_BY_LOOK[id].name)).toEqual(NAMES);
  });

  it('the built-in themes', () => {
    expect(BUILTIN_THEME_IDS).toEqual([
      'classic',
      'director',
      'arc',
      'block',
      'hairline',
      'arcade',
      'riso-2',
      'riso',
      'visor',
      'facet',
    ]);
    expect(Object.keys(BUILTIN_THEMES)).toEqual([...BUILTIN_THEME_IDS]);
    expect(Object.keys(BUILTIN_THEME_NAMES)).toEqual([...BUILTIN_THEME_IDS]);
    expect(LOOK_IDS.map((id) => BUILTIN_THEMES[themeIdOfLook(id)].baseId)).toEqual(
      LOOK_IDS.map(themeIdOfLook),
    );
  });

  it('BUILTIN_LAYOUT_PRESETS', () => {
    expect(LOOK_PRESETS.map((preset) => preset.id)).toEqual(LOOK_IDS.map((id) => `builtin:${id}`));
    expect(LOOK_PRESETS.map((preset) => preset.name)).toEqual(NAMES);
  });

  it('each look preset has the look’s element styles, cards, thumbnail and theme', () => {
    for (const [index, id] of LOOK_IDS.entries()) {
      const { parts } = LOOK_PRESETS[index]!;
      const styles = savedElementClips(parts.tracks!).map((clip) => clip.styleId);
      for (const type of SET_ELEMENT_TYPES.filter((entry) => entry !== 'mods')) {
        expect(styles, id).toContain(`builtin:${type}.${id}`);
      }
      expect(
        SCENE_KINDS.map((kind) => parts.scenes![kind]?.[0]?.styleId),
        id,
      ).toEqual(SCENE_KINDS.map((kind) => `builtin:${kind}.${id}`));
      expect(parts.thumb!.styleId, id).toBe(`builtin:thumbnail.${id}`);
      expect(parts.thumb!.theme.baseId, id).toBe(themeIdOfLook(id));
    }
  });

  it('each look has 13 element styles, 3 cards and 1 thumbnail among the built-in packs', () => {
    const ids = BUILTIN_PACKS.map((pack) => pack.manifest.id);
    for (const id of LOOK_IDS) {
      const ofLook = ids.filter(
        (packId) => packId.endsWith(`.${id}`) && !packId.startsWith('builtin:comparison.'),
      );
      expect(
        ofLook.filter((packId) =>
          SET_ELEMENT_TYPES.some((type) => packId === `builtin:${type}.${id}`),
        ),
        id,
      ).toHaveLength(SET_ELEMENT_TYPES.length);
      expect(SET_ELEMENT_TYPES).toHaveLength(13);
      expect(
        SCENE_KINDS.map(
          (kind) => ids.filter((packId) => packId === `builtin:${kind}.${id}`).length,
        ),
        id,
      ).toEqual([1, 1, 1]);
      expect(
        ofLook.filter((packId) => packId === `builtin:thumbnail.${id}`),
        id,
      ).toHaveLength(1);
      expect(ofLook, id).toHaveLength(13 + 3 + 1);
    }
  });
});
