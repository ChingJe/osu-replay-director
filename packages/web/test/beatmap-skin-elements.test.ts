import { describe, expect, it } from 'vitest';
import { defaultSkinIni, parseSkinIni } from '@ord/core';
import type { BeatmapSetManifest, FileIndex, SkinManifest } from '@ord/core';
import { usesBeatmapSkin } from '../src/render/skin-textures.ts';
import { createSkinResolver } from '../src/skin/index.ts';

function index(paths: string[]): FileIndex {
  const files: FileIndex = {};
  for (const path of paths) files[path.normalize('NFC').toLowerCase()] = path;
  return files;
}

function skin(id: string, paths: string[], iniText?: string): SkinManifest {
  const ini = iniText === undefined ? defaultSkinIni() : parseSkinIni(iniText);
  return { id, files: index(paths), ini };
}

const SKIN = skin('imported:skin', ['hitcircle.png', 'cursor.png', 'default-0.png']);

/** Whether a beatmap set holding `paths` would have its skin elements drawn over `SKIN`. */
function drawn(paths: string[], selected = SKIN): boolean {
  const beatmap: BeatmapSetManifest = { id: 'imported:set', files: index(paths) };
  return usesBeatmapSkin(createSkinResolver(selected, null, beatmap));
}

describe("whether a beatmap's folder has skin elements the player draws", () => {
  it('is true for an image or an animation frame the renderer asks for', () => {
    expect(drawn(['HitCircleOverlay.png'])).toBe(true);
    expect(drawn(['cursor.png', 'audio.mp3'])).toBe(true);
    expect(drawn(['sliderb0.png'])).toBe(true);
    expect(drawn(['followpoint-0.png', 'followpoint-1.png'])).toBe(true);
  });

  it('is true for a font glyph of the skin’s prefix, and for the default font', () => {
    // The skin has the font, so a glyph of the beatmap's folder is drawn in front of its own.
    expect(drawn(['default-3.png'])).toBe(true);
    expect(drawn(['score-0.png'])).toBe(true);
  });

  it('is false for a folder of backgrounds, storyboard pictures, sounds and high-resolution files', () => {
    expect(drawn([])).toBe(false);
    expect(drawn(['bg.jpg', 'sb/picture.png', 'normal-hitnormal.wav', 'audio.mp3'])).toBe(false);
    // A beatmap's `@2x` file is never used, so it is no skin element.
    expect(drawn(['hitcircleoverlay@2x.png'])).toBe(false);
    // A frame the animation cannot reach (it starts at 0) and a name no element has.
    expect(drawn(['followpoint-3.png', 'hitcircleoverlay-extra.png'])).toBe(false);
  });
});
