/**
 * Loads every skin image the gameplay renderer can draw and keeps the
 * textures until disposed. Nothing is loaded lazily: after `loadSkinTextures`
 * resolves, all lookups are synchronous and never touch the network.
 *
 * Whether a skin provides a font follows osu!lazer's
 * `LegacySkinExtensions.HasFont` (Copyright (c) ppy Pty Ltd, MIT Licence;
 * see THIRD_PARTY_NOTICES.md).
 */

import { ImageSource, Rectangle, Texture } from 'pixi.js';
import { IMAGE_LIMITS, SCALED_IMAGE_SIDE } from '@ord/core';
import { fetchImageBitmap } from '../fetch-image.ts';
import type { SkinImage, SkinResolver } from '../skin/types.ts';
import { frameDuration, sourceFrameDuration } from './animation.ts';
import { askedTextureSide } from './gpu-limits.ts';
import { glyphSuffix } from './font-layout.ts';

/** Single images, by element name. */
const IMAGE_NAMES = [
  'approachcircle',
  'hitcircle',
  'sliderstartcircle',
  'sliderendcircle',
  'reversearrow',
  'sliderscorepoint',
  'spinner-background',
  'spinner-circle',
  'spinner-metre',
  'spinner-approachcircle',
  'spinner-rpm',
  'spinner-clear',
  'spinner-spin',
  'spinner-glow',
  'spinner-bottom',
  'spinner-top',
  'spinner-middle',
  'spinner-middle2',
  'scorebar-bg',
  'scorebar-ki',
  'scorebar-kidanger',
  'scorebar-kidanger2',
  'cursor',
  'cursortrail',
  'cursormiddle',
  'scorebar-marker',
  'inputoverlay-background',
  'inputoverlay-key',
] as const;
type ImageName = (typeof IMAGE_NAMES)[number];

/** Elements that may be animated (`name-0`, `name-1`, ...). */
const ANIMATION_NAMES = [
  'hitcircleoverlay',
  'sliderstartcircleoverlay',
  'sliderendcircleoverlay',
  'sliderfollowcircle',
  'followpoint',
  'hit0',
  'hit50',
  'hit100',
  'hit300',
  'sliderendmiss',
  'slidertickmiss',
  'scorebar-colour',
  'play-skip',
] as const;
export type AnimationName = (typeof ANIMATION_NAMES)[number] | 'sliderb';

type FontName = 'hitCircle' | 'score' | 'combo' | 'scoreEntry';

const FONT_CHARS: Readonly<Record<FontName, string>> = {
  hitCircle: '0123456789',
  score: '0123456789,.%x',
  combo: '0123456789x',
  scoreEntry: '0123456789',
};

/** The prefix of each font when the skin sets none. */
const DEFAULT_FONT_PREFIX: Readonly<Record<FontName, string>> = {
  hitCircle: 'default',
  score: 'score',
  combo: 'score',
  scoreEntry: 'scoreentry',
};

function fontPrefix(skin: SkinResolver, font: FontName): string {
  const { fonts } = skin.ini;
  switch (font) {
    case 'hitCircle':
      return fonts.hitCirclePrefix;
    case 'score':
      return fonts.scorePrefix;
    case 'combo':
      return fonts.comboPrefix;
    case 'scoreEntry':
      // No `skin.ini` setting names it.
      return DEFAULT_FONT_PREFIX.scoreEntry;
  }
}

/**
 * The glyph images of a font, by character. A skin whose prefix finds no `0`
 * glyph does not have the font at all: the font then comes whole from the
 * fallback skin under its default prefix (`score-`, `default-`). This is how
 * osu!lazer reproduces stable (`HasFont` in its `LegacySkinExtensions`): a
 * skin without the font's `-0` image does not provide it, and the next skin
 * in line does, with its own prefix.
 */
export function fontGlyphImages(skin: SkinResolver, font: FontName): Map<string, SkinImage> {
  const prefix = fontPrefix(skin, font);
  const own = skin.image(`${prefix}-0`) !== null;
  const lookup = own
    ? (suffix: string) => skin.image(`${prefix}-${suffix}`)
    : (suffix: string) => skin.fallbackImage(`${DEFAULT_FONT_PREFIX[font]}-${suffix}`);
  const glyphs = new Map<string, SkinImage>();
  for (const char of FONT_CHARS[font]) {
    const image = lookup(glyphSuffix(char)!);
    if (image !== null) glyphs.set(char, image);
  }
  return glyphs;
}

/**
 * Whether `skin` draws at least one element from the beatmap's folder: an image, an animation
 * frame or a font glyph the renderer asks for that the folder has (the lookup's own rules: a
 * high-resolution file never counts, a storyboard image that is no skin element does not).
 */
export function usesBeatmapSkin(skin: SkinResolver): boolean {
  const fromBeatmap = (image: SkinImage | undefined | null): boolean => image?.source === 'beatmap';
  if (IMAGE_NAMES.some((name) => fromBeatmap(skin.image(name)))) return true;
  if (ANIMATION_NAMES.some((name) => fromBeatmap(skin.animation(name)[0]))) return true;
  if (fromBeatmap(skin.animation('sliderb', '')[0])) return true;
  return (Object.keys(FONT_CHARS) as FontName[]).some((font) =>
    [...fontGlyphImages(skin, font).values()].some(fromBeatmap),
  );
}

/** Glyph textures of one skin font, by character. */
export type GlyphMap = ReadonlyMap<string, Texture>;

export interface SkinTextures {
  /** Texture of a single image, or null when no skin has it. Sized in skin pixels. */
  image(name: ImageName): Texture | null;
  /** Frames of an element; empty when no skin has it. */
  animation(name: AnimationName): readonly Texture[];
  /**
   * Duration (ms) of one frame of an element's animation: by the selected skin's
   * `AnimationFramerate`, but for frames from the beatmap's folder (see
   * `sourceFrameDuration`).
   */
  frameDuration(name: AnimationName): number;
  font(name: FontName): GlyphMap;
  /** All texture sources, for uploading to the GPU ahead of time. */
  readonly sources: readonly ImageSource[];
  /** What the textures take decoded, bytes (4 for each pixel): counted against the studio's memory limit. */
  readonly bytes: number;
  /** Destroys every texture. */
  destroy(): void;
}

const EMPTY: readonly Texture[] = Object.freeze([]);
const NO_GLYPHS: GlyphMap = new Map();

/**
 * The size a picture of `width` x `height` is scaled down to so that no side is over `maxSide`;
 * null when it fits as it is.
 */
export function fitWithin(
  width: number,
  height: number,
  maxSide: number,
): { width: number; height: number } | null {
  const longer = Math.max(width, height);
  if (longer <= maxSide) return null;
  const factor = maxSide / longer;
  return {
    width: Math.max(1, Math.min(maxSide, Math.round(width * factor))),
    height: Math.max(1, Math.min(maxSide, Math.round(height * factor))),
  };
}

/** A picture decoded by {@link loadFittedBitmap}, and the size of the file's own picture. */
interface FittedBitmap {
  readonly bitmap: ImageBitmap;
  readonly width: number;
  readonly height: number;
}

/**
 * Fetches and decodes the picture of a skin or a beatmap at `url`. One with a side over `maxSide`
 * (the GPU's, or `IMAGE_LIMITS.side` when the GPU cannot be asked) is scaled down to it. Rejects
 * when the picture cannot be loaded.
 */
export async function loadFittedBitmap(
  url: string,
  maxSide: number = askedTextureSide() ?? IMAGE_LIMITS.side,
): Promise<FittedBitmap> {
  const full = await fetchImageBitmap(url, SCALED_IMAGE_SIDE);
  const { width, height } = full;
  const fitted = fitWithin(width, height, maxSide);
  if (fitted === null) return { bitmap: full, width, height };
  try {
    const bitmap = await createImageBitmap(full, {
      resizeWidth: fitted.width,
      resizeHeight: fitted.height,
      resizeQuality: 'high',
    });
    return { bitmap, width, height };
  } finally {
    full.close();
  }
}

/**
 * Loads one image ({@link loadFittedBitmap}) into a texture whose size is in skin pixels (an
 * `@2x` image gets resolution 2), also when it was scaled down.
 */
export async function loadImageTexture(
  url: string,
  scale: number,
  maxSide?: number,
): Promise<Texture> {
  const { bitmap, width, height } = await loadFittedBitmap(url, maxSide);
  // Not by a lower resolution: a short side rounded to whole pixels would be drawn too large.
  const drawn =
    bitmap.width === width && bitmap.height === height
      ? undefined
      : new Rectangle(0, 0, width / scale, height / scale);
  const source = new ImageSource({
    resource: bitmap,
    resolution: scale,
    alphaMode: 'premultiply-alpha-on-upload',
    scaleMode: 'linear',
    // Keep it on the GPU for the whole play: re-uploading mid-game would cause a hitch.
    autoGarbageCollect: false,
  });
  return new Texture(drawn === undefined ? { source } : { source, orig: drawn });
}

/** Destroys a texture made by {@link loadImageTexture} together with its bitmap. */
export function destroyImageTexture(texture: Texture): void {
  const resource: unknown = texture.source.resource;
  texture.destroy(true);
  if (resource instanceof ImageBitmap) resource.close();
}

/** Which of a skin's elements to load: the whole playfield's (the default), or only some. */
interface TextureSelection {
  readonly images: readonly ImageName[];
  readonly animations: readonly AnimationName[];
  readonly fonts: readonly FontName[];
}

const ALL_TEXTURES: TextureSelection = {
  images: IMAGE_NAMES,
  animations: [...ANIMATION_NAMES, 'sliderb'],
  fonts: Object.keys(FONT_CHARS) as FontName[],
};

/**
 * What the HUD's parts draw from a skin: the health bar, the input overlay, the skip button and
 * the score, combo and accuracy fonts. What `ElementLayers` makes parts from, so that a skin only
 * skin elements use is loaded with these and not with the playfield's own pictures.
 */
const HUD_TEXTURES: TextureSelection = {
  images: [
    'scorebar-bg',
    'scorebar-ki',
    'scorebar-kidanger',
    'scorebar-kidanger2',
    'scorebar-marker',
    'inputoverlay-background',
    'inputoverlay-key',
  ],
  animations: ['scorebar-colour', 'play-skip'],
  fonts: ['score', 'combo', 'scoreEntry'],
};

/**
 * Loads all gameplay textures of a skin. A file that fails to load is treated
 * like a missing element (logged, not fatal), so one broken image does not
 * prevent playing.
 */
export function loadSkinTextures(skin: SkinResolver): Promise<SkinTextures> {
  return loadSelectedTextures(skin, ALL_TEXTURES);
}

/**
 * Loads only the textures the HUD's parts draw (`HUD_TEXTURES`); every other element answers as
 * missing. For a skin that only skin elements use.
 */
export function loadHudSkinTextures(skin: SkinResolver): Promise<SkinTextures> {
  return loadSelectedTextures(skin, HUD_TEXTURES);
}

async function loadSelectedTextures(
  skin: SkinResolver,
  selection: TextureSelection,
): Promise<SkinTextures> {
  const byUrl = new Map<string, Promise<Texture | null>>();
  const load = (image: SkinImage): Promise<Texture | null> => {
    let pending = byUrl.get(image.url);
    if (!pending) {
      pending = loadImageTexture(image.url, image.scale).catch((error: unknown) => {
        console.warn(`Skin image failed to load: ${image.url}`, error);
        return null;
      });
      byUrl.set(image.url, pending);
    }
    return pending;
  };

  const images = new Map<string, Texture | null>();
  const animations = new Map<string, readonly Texture[]>();
  const durations = new Map<string, number>();
  const fonts = new Map<FontName, Map<string, Texture>>();
  const jobs: Promise<void>[] = [];

  for (const name of selection.images) {
    const image = skin.image(name);
    if (image === null) continue;
    jobs.push(load(image).then((texture) => void images.set(name, texture)));
  }

  const loadAnimation = (name: string, separator: '-' | ''): void => {
    const frames = skin.animation(name, separator);
    jobs.push(
      Promise.all(frames.map(load)).then((textures) => {
        // A frame that failed to load ends the animation there, like a missing file.
        const usable: Texture[] = [];
        for (const texture of textures) {
          if (texture === null) break;
          usable.push(texture);
        }
        animations.set(name, usable);
        const { animationFramerate } = skin.ini.general;
        durations.set(
          name,
          sourceFrameDuration(usable.length, animationFramerate, frames[0]?.source),
        );
      }),
    );
  };
  for (const name of selection.animations) loadAnimation(name, name === 'sliderb' ? '' : '-');

  for (const fontName of selection.fonts) {
    const glyphs = new Map<string, Texture>();
    fonts.set(fontName, glyphs);
    for (const [char, image] of fontGlyphImages(skin, fontName)) {
      jobs.push(
        load(image).then((texture) => {
          if (texture !== null) glyphs.set(char, texture);
        }),
      );
    }
  }

  await Promise.all(jobs);

  const textures: Texture[] = [];
  for (const pending of byUrl.values()) {
    const texture = await pending;
    if (texture !== null) textures.push(texture);
  }

  return {
    image: (name) => images.get(name) ?? null,
    animation: (name) => animations.get(name) ?? EMPTY,
    frameDuration: (name) =>
      durations.get(name) ?? frameDuration(0, skin.ini.general.animationFramerate),
    font: (name) => fonts.get(name) ?? NO_GLYPHS,
    sources: textures.map((texture) => texture.source as ImageSource),
    bytes: textures.reduce(
      (sum, texture) => sum + texture.source.pixelWidth * texture.source.pixelHeight * 4,
      0,
    ),
    destroy() {
      for (const texture of textures) destroyImageTexture(texture);
      textures.length = 0;
    },
  };
}
