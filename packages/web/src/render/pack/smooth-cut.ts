/**
 * The filter that cuts what a rounded box holds by the smooth white picture of the box (see
 * `MaskLayer`), and the effect that puts it on what it cuts.
 *
 * Pixi has an alpha mask of its own for a sprite (`setMask`, its `MaskFilter`), which cuts the
 * same way, but the coordinates it reads the mask's picture at go through the size of the picture
 * the filter draws into first, which Pixi takes from a pool shared by every renderer of the window
 * and sizes to the screens that window has. The preview and the export draw in different windows,
 * with different screens (and a different scaling of them on some systems), so the same frame
 * could read the mask at coordinates that differ in their last bits; a graphics card that samples
 * between texels at a coarse fixed step then gives an edge pixel that differs by one or two.
 *
 * This filter takes nothing from the size of that picture. The coordinates of the mask are a
 * matrix worked out here from the box's place and the filter's area alone, applied to the pixel's
 * place in that area; the pixel of what is cut is read at that place, by its index. So the same
 * frame gives the filter the same inputs in any window, whatever the pool hands it.
 */

import {
  Filter,
  FilterEffect,
  GlProgram,
  Matrix,
  Texture,
  TextureMatrix,
  UniformGroup,
  addMaskBounds,
  addMaskLocalBounds,
} from 'pixi.js';
import type { Bounds, Container, FilterSystem, RenderSurface, Sprite } from 'pixi.js';

// GLSL ES 3.00 (Pixi's own filters are written for 1.00): the pixel of what is cut is read by its
// index (`texelFetch`), with no coordinates in between.
const vertex = `#version 300 es
in vec2 aPosition;

out vec2 vPlace;
out vec2 vMaskCoord;

uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
uniform mat3 uMaskMatrix;

void main(void)
{
    // The place in the filter's area, in its own units: the size of the area, never of the
    // picture it was drawn into.
    vec2 place = aPosition * uOutputFrame.zw;
    vec2 position = place + uOutputFrame.xy;
    position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
    position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
    gl_Position = vec4(position, 0.0, 1.0);
    vPlace = place;
    vMaskCoord = (uMaskMatrix * vec3(place, 1.0)).xy;
}
`;

const fragment = `#version 300 es
// In full floats: a place in the area runs to thousands of pixels (Pixi's own default is mediump).
in highp vec2 vPlace;
in highp vec2 vMaskCoord;

uniform sampler2D uTexture;
uniform sampler2D uMaskTexture;
uniform highp vec4 uMaskClamp;
uniform highp vec4 uOutputFrame;
uniform highp float uResolution;

out vec4 finalColor;

void main(void)
{
    // Nothing outside the mask's picture is let through.
    float inside = step(3.5,
        step(uMaskClamp.x, vMaskCoord.x) +
        step(uMaskClamp.y, vMaskCoord.y) +
        step(vMaskCoord.x, uMaskClamp.z) +
        step(vMaskCoord.y, uMaskClamp.w));
    // The pixel of what is cut, by its index: the picture it was drawn into starts at the
    // area's corner, a texel to a pixel at its resolution.
    // Kept inside the area, where an enclosing filter's padding puts a place on a texel's edge.
    ivec2 last = ivec2(ceil(uOutputFrame.zw * uResolution)) - 1;
    ivec2 index = clamp(ivec2(floor(vPlace * uResolution)), ivec2(0), last);
    vec4 original = texelFetch(uTexture, index, 0);
    // The coverage is the picture's alpha: its colour is premultiplied (white times the coverage).
    float coverage = texture(uMaskTexture, vMaskCoord).a * inside;
    finalColor = original * coverage;
}
`;

/** What the filter's program reads, besides what Pixi gives every filter: for tests to compare. */
export interface SmoothCutInputs {
  readonly maskMatrix: readonly number[];
  readonly maskClamp: readonly number[];
  readonly resolution: number;
}

export class SmoothCutFilter extends Filter {
  /** The sprite of the mask's picture: its place and its picture are read on each use. */
  sprite: Sprite;
  private readonly textureMatrix: TextureMatrix;
  private readonly cutValues: {
    uMaskMatrix: Matrix;
    uMaskClamp: Float32Array;
    uResolution: number;
  };

  constructor(sprite: Sprite) {
    // No margin inside the picture's edge, as Pixi's alpha mask has (its filter is made for an
    // empty picture): the picture has a clear texel around the box (see `planShape`).
    const textureMatrix = new TextureMatrix(sprite.texture, 0);
    const cutUniforms = new UniformGroup({
      uMaskMatrix: { value: new Matrix(), type: 'mat3x3<f32>' },
      uMaskClamp: { value: textureMatrix.uClampFrame, type: 'vec4<f32>' },
      uResolution: { value: 1, type: 'f32' },
    });
    super({
      glProgram: GlProgram.from({ vertex, fragment, name: 'smooth-cut' }),
      // As Pixi's alpha mask: the area is the bounds of what is cut, not cut to the viewport, and
      // at the resolution of what it is drawn into.
      clipToViewport: false,
      resolution: 'inherit',
      antialias: 'inherit',
      resources: { cutUniforms, uMaskTexture: sprite.texture.source },
    });
    this.sprite = sprite;
    this.textureMatrix = textureMatrix;
    this.cutValues = cutUniforms.uniforms as SmoothCutFilter['cutValues'];
  }

  override apply(
    filterManager: FilterSystem,
    input: Texture,
    output: RenderSurface,
    clearMode: boolean,
  ): void {
    // Brings `mapCoord` and `uClampFrame` (the array of the uniform) to the picture.
    this.follow();
    const data = (filterManager as unknown as { _activeFilterData?: ActiveFilterData })
      ._activeFilterData;
    if (!data) throw new Error('The filter system no longer tells a filter its area');
    maskMatrix(this.cutValues.uMaskMatrix, this.sprite, data.bounds, this.textureMatrix.mapCoord);
    this.cutValues.uResolution = input.source.resolution;
    filterManager.applyFilter(this, input, output, clearMode);
  }

  /**
   * Reads the sprite's picture from now on, before the next use: so that a picture the sprite no
   * longer shows is held by nothing here, and may be destroyed.
   */
  follow(): void {
    // A picture destroyed while it still cuts (which the layer never lets happen) cuts all away
    // instead of failing the frame, as Pixi's mask does.
    const texture = this.sprite.texture.destroyed ? Texture.EMPTY : this.sprite.texture;
    this.textureMatrix.texture = texture;
    this.resources.uMaskTexture = texture.source;
  }

  /** The inputs of the program as of the last use (see `SmoothCutInputs`). */
  inputs(): SmoothCutInputs {
    const m = this.cutValues.uMaskMatrix;
    return {
      maskMatrix: [m.a, m.b, m.c, m.d, m.tx, m.ty].map(Math.fround),
      maskClamp: Array.from(this.cutValues.uMaskClamp),
      resolution: Math.fround(this.cutValues.uResolution),
    };
  }

  override destroy(destroyPrograms = false): void {
    this.textureMatrix.destroy();
    super.destroy(destroyPrograms);
  }
}

/** A matrix to work in, so that no frame makes one. */
const scratch = new Matrix();

/** The part of Pixi's filter state the matrix needs: the area of the filter, in its space. */
interface ActiveFilterData {
  bounds: { minX: number; minY: number };
}

/**
 * Sets `out` to the map from a place in the filter's area (its corner at `bounds`' minimum) to the
 * coordinates of the mask's picture: back through the sprite's world transform to its own pixels,
 * to the picture's normalised coordinates, and through `mapCoord` to those of its source. Every
 * step is in doubles, from values that are the same for the same frame in any window.
 */
export function maskMatrix(
  out: Matrix,
  sprite: Sprite,
  bounds: { minX: number; minY: number },
  mapCoord: Matrix,
): Matrix {
  out.set(1, 0, 0, 1, bounds.minX, bounds.minY);
  const world = sprite.worldTransform.copyTo(scratch);
  const group = sprite.renderGroup ?? sprite.parentRenderGroup;
  const toLocal = (group as unknown as { cacheToLocalTransform?: Matrix } | null)
    ?.cacheToLocalTransform;
  if (toLocal) world.prepend(toLocal);
  world.invert();
  out.prepend(world);
  out.scale(1 / sprite.texture.orig.width, 1 / sprite.texture.orig.height);
  out.translate(sprite.anchor.x, sprite.anchor.y);
  out.prepend(mapCoord);
  return out;
}

/**
 * The effect that cuts what it is put on with a `SmoothCutFilter`: outside the filters of the
 * object itself (a blurred picture is blurred, then cut), as Pixi's own masks are. Its bounds are
 * those of the mask, as a mask's are: the area of the filter (and of filters in it) is what is
 * cut, not all that overflows the box. WebGL 2 only (the program is GLSL ES 3.00), as the
 * renderers of the app are.
 */
export class SmoothCutEffect extends FilterEffect {
  readonly filter: SmoothCutFilter;

  constructor(sprite: Sprite) {
    super();
    this.priority = 0;
    this.filter = new SmoothCutFilter(sprite);
    this.filters = [this.filter];
  }

  addBounds(bounds: Bounds, skipUpdateTransform?: boolean): void {
    addMaskBounds(this.filter.sprite, bounds, skipUpdateTransform ?? false);
  }

  addLocalBounds(bounds: Bounds, localRoot: Container): void {
    addMaskLocalBounds(this.filter.sprite, bounds, localRoot);
  }
}
