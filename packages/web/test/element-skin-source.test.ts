/**
 * Which loaded skin the parts of the HUD that draw the skin's pictures are made with: the skin of
 * their clip's environment where the look has it loaded (`VideoLook.skinOf`), the renderer's own
 * where it does not, and a part is made again when the skin it is made with changes.
 */
import { describe, expect, it } from 'vitest';
import { defaultSkinIni } from '@ord/core';
import { BUILTIN_STYLES, defaultOptions } from '@ord/core';
import type { SkinEnvironment } from '@ord/core/edit';
import { ElementLayers } from '../src/render/hud/element-layers.ts';
import { Hud } from '../src/render/hud/hud.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { PartLook, SkinSource, StackedLook, VideoLook } from '../src/render/types.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { CLASSIC_THEME } from '@ord/core';

fakeTextMeasuring();

const WINDOWS = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };

/** Skin textures that say which of them a part read a font from. */
function textures(name: string, reads: string[]): SkinTextures {
  return {
    image: () => null,
    animation: () => [],
    frameDuration: () => 1000,
    font: () => {
      reads.push(name);
      return new Map();
    },
    bytes: 0,
    sources: [],
  } as unknown as SkinTextures;
}

const FLAT: SkinEnvironment = {
  skinId: 'builtin:flat',
  ignoreBeatmapSkin: false,
  ignoreBeatmapColours: false,
};

function scoreLook(key: string, environment?: SkinEnvironment): PartLook {
  const style = BUILTIN_STYLES.get('builtin:score.skin')!;
  return {
    key,
    shape: 'horizontal',
    type: 'score',
    styleId: 'builtin:score.skin',
    options: defaultOptions(style.options),
    theme: CLASSIC_THEME,
    ...(environment === undefined ? {} : { environment }),
  };
}

function source(token: string, reads: string[]): SkinSource {
  return { token, textures: textures(token, reads), ini: defaultSkinIni() };
}

describe('the export’s parts of the skin elements', () => {
  it('are made with the skin of their environment, the renderer’s own for a part without one', () => {
    const reads: string[] = [];
    const own = textures('own', reads);
    const other = source('flat', reads);
    const layers = new ElementLayers(own, defaultSkinIni(), WINDOWS, {
      looks: [scoreLook('plain'), scoreLook('flat', FLAT)],
      skinOf: (environment) => (environment.skinId === 'builtin:flat' ? other : null),
    });
    expect(new Set(reads)).toEqual(new Set(['own', 'flat']));
    // Each part read one skin: the plain one the renderer's own, the other its environment's.
    expect(reads).toHaveLength(2);
    expect(reads).toEqual(['own', 'flat']);
    layers.destroy();
  });

  it('are made with the renderer’s own skin when its environment is not loaded', () => {
    const reads: string[] = [];
    const layers = new ElementLayers(textures('own', reads), defaultSkinIni(), WINDOWS, {
      looks: [scoreLook('flat', FLAT)],
      skinOf: () => null,
    });
    expect(reads).toEqual(['own']);
    layers.destroy();
  });
});

describe('the player’s HUD parts of the skin elements', () => {
  const stacked = (look: PartLook): StackedLook => ({
    ...look,
    look: look.key,
    track: 0,
  });

  it('are made with the skin of their environment too', () => {
    const reads: string[] = [];
    const other = source('flat', reads);
    const video: VideoLook = {
      looks: [stacked(scoreLook('plain')), stacked(scoreLook('flat', FLAT))],
      skinOf: (environment) => (environment.skinId === 'builtin:flat' ? other : null),
    };
    const hud = new Hud(textures('own', reads), defaultSkinIni(), WINDOWS, video);
    expect(reads).toEqual(['own', 'flat']);
    hud.destroy();
  });

  it('are kept while the same skin serves, and made again when another is loaded for them', () => {
    const reads: string[] = [];
    const first = source('flat-1', reads);
    const looks = [stacked(scoreLook('flat', FLAT))];
    const hud = new Hud(textures('own', reads), defaultSkinIni(), WINDOWS, {
      looks,
      skinOf: () => first,
    });
    expect(hud.retarget({ looks, skinOf: () => first })).toBe(true);
    // Another loaded skin for the environment (the first was let go of): the parts are made anew.
    expect(hud.retarget({ looks, skinOf: () => source('flat-2', reads) })).toBe(false);
    // Not loaded any more: the renderer's own skin serves, which is another structure again.
    expect(hud.retarget({ looks, skinOf: () => null })).toBe(false);
    hud.destroy();
  });
});
