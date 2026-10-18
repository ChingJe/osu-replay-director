/**
 * GPU side of slider bodies.
 *
 * Each slider is drawn in two steps:
 *
 * 1. Once, when the slider comes alive: the nearness mesh
 *    ({@link buildSliderBodyGeometry}) is rendered with MAX blending into an
 *    offscreen texture of the slider's own size. The texture then holds, per
 *    pixel, how close the pixel is to the path (1 on it, 0 outside the body).
 * 2. Every frame: one quad samples that texture and maps the nearness through
 *    the border/track gradient, multiplied by the body's alpha.
 *
 * Because step 2 colours each pixel exactly once, a path that crosses itself
 * is not blended twice and fading the body is a single multiplication.
 */

import { Container, Geometry, Mesh, RenderTexture, Shader } from 'pixi.js';
import type { Texture, WebGLRenderer } from 'pixi.js';
import type { Rgb, Slider } from '@ord/core';
import {
  BODY_SHADOW_ALPHA,
  BODY_SHADOW_PORTION,
  BODY_TRACK_ALPHA,
  BODY_TRACK_START,
  buildSliderBodyGeometry,
  trackInnerColour,
  trackOuterColour,
} from './slider-geometry.ts';

const NEARNESS_VERTEX = `#version 300 es
in vec2 aPosition;
in float aNearness;
out float vNearness;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vNearness = aNearness;
}
`;

const NEARNESS_FRAGMENT = `#version 300 es
precision highp float;
in float vNearness;
out vec4 finalColor;
void main() {
  finalColor = vec4(vNearness);
}
`;

const BODY_VERTEX = `#version 300 es
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
}
`;

const BODY_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec3 uBorderColour;
uniform vec3 uTrackOuter;
uniform vec3 uTrackInner;
uniform float uAlpha;
/* Width of one screen pixel in nearness units, for anti-aliasing the colour steps. */
uniform float uPixel;

const float SHADOW_END = ${BODY_SHADOW_PORTION.toFixed(6)};
const float TRACK_START = ${BODY_TRACK_START.toFixed(6)};
const float SHADOW_ALPHA = ${BODY_SHADOW_ALPHA.toFixed(6)};
const float TRACK_ALPHA = ${BODY_TRACK_ALPHA.toFixed(6)};

void main() {
  float t = texture(uTexture, vUV).r;
  vec4 shadow = vec4(0.0, 0.0, 0.0, SHADOW_ALPHA * clamp(t / SHADOW_END, 0.0, 1.0));
  vec4 border = vec4(uBorderColour, 1.0);
  float g = clamp((t - TRACK_START) / (1.0 - TRACK_START), 0.0, 1.0);
  vec4 track = vec4(mix(uTrackOuter, uTrackInner, g), TRACK_ALPHA);

  /* Premultiplied from here on so that mixing across an alpha step does not darken. */
  shadow.rgb *= shadow.a;
  track.rgb *= track.a;
  vec4 colour = mix(shadow, border, clamp((t - SHADOW_END) / uPixel + 0.5, 0.0, 1.0));
  colour = mix(colour, track, clamp((t - TRACK_START) / uPixel + 0.5, 0.0, 1.0));
  finalColor = colour * uAlpha;
}
`;

/** Padding around the body inside its texture, in texture pixels, so that filtering never clips. */
const TEXTURE_PADDING = 2;

/** Largest side of a body texture in device pixels; bigger bodies are rendered at reduced resolution. */
const MAX_TEXTURE_SIZE = 4096;

export interface SliderBodyColours {
  border: Rgb;
  /** Accent colour of the track: `SliderTrackOverride`, else the combo colour. */
  track: Rgb;
}

/** A slider body ready to be shown: the quad plus its offscreen texture. */
export class SliderBody {
  /** Add to the scene; positioned in osu! pixels. */
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly texture: Texture;
  private readonly uniforms: { uAlpha: number };

  constructor(mesh: Mesh<Geometry, Shader>, texture: Texture) {
    this.mesh = mesh;
    this.texture = texture;
    this.uniforms = mesh.shader!.resources.bodyUniforms.uniforms as { uAlpha: number };
  }

  setAlpha(alpha: number): void {
    this.mesh.visible = alpha > 0;
    this.uniforms.uAlpha = alpha;
  }

  /** Releases the offscreen texture. The shared quad geometry is kept. */
  destroy(): void {
    this.mesh.removeFromParent();
    const shader = this.mesh.shader;
    this.mesh.destroy();
    shader?.destroy();
    this.texture.destroy(true);
  }
}

function rgb01(colour: Rgb): { r: number; g: number; b: number } {
  return { r: colour.r / 255, g: colour.g / 255, b: colour.b / 255 };
}

/** Creates slider bodies for one renderer. */
export class SliderBodyFactory {
  private readonly renderer: WebGLRenderer;
  private readonly nearnessShader: Shader;
  private readonly quad: Geometry;

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer;
    this.nearnessShader = Shader.from({
      gl: { vertex: NEARNESS_VERTEX, fragment: NEARNESS_FRAGMENT },
    });
    this.quad = new Geometry({
      attributes: {
        aPosition: { buffer: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), format: 'float32x2' },
        aUV: { buffer: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), format: 'float32x2' },
      },
      indexBuffer: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
  }

  /**
   * Renders the body of `slider` into a new texture and returns its quad.
   *
   * @param radius Body radius in osu! pixels (the circle radius).
   * @param pixelsPerUnit Screen (CSS) pixels per osu! pixel: the resolution the texture is made for.
   */
  create(
    slider: Slider,
    radius: number,
    pixelsPerUnit: number,
    colours: SliderBodyColours,
  ): SliderBody {
    const geometry = buildSliderBodyGeometry(slider.path.points, radius);
    const resolution = this.renderer.resolution;

    // Texture size in CSS pixels; shrink the scale when the device-pixel size would be too large.
    let scale = pixelsPerUnit;
    const longest = Math.max(geometry.maxX - geometry.minX, geometry.maxY - geometry.minY);
    const limit = (MAX_TEXTURE_SIZE - 2 * TEXTURE_PADDING) / resolution;
    if (longest * scale > limit) scale = limit / longest;
    const padding = TEXTURE_PADDING / resolution;
    const width = Math.ceil((geometry.maxX - geometry.minX) * scale + 2 * padding);
    const height = Math.ceil((geometry.maxY - geometry.minY) * scale + 2 * padding);

    // Nearness is a single value per pixel: one 8-bit channel is enough.
    const texture = RenderTexture.create({
      width,
      height,
      resolution,
      antialias: false,
      format: 'r8unorm',
    });

    const meshGeometry = new Geometry({
      attributes: {
        aPosition: { buffer: geometry.positions, format: 'float32x2' },
        aNearness: { buffer: geometry.nearness, format: 'float32' },
      },
      indexBuffer: geometry.indices,
    });
    const nearnessMesh = new Mesh({ geometry: meshGeometry, shader: this.nearnessShader });
    nearnessMesh.blendMode = 'max';
    nearnessMesh.scale.set(scale);
    nearnessMesh.position.set(padding - geometry.minX * scale, padding - geometry.minY * scale);
    // Rendered through a parent: the blend mode and transform of the root of a
    // render call are not applied to the root itself.
    const root = new Container();
    root.addChild(nearnessMesh);
    this.renderer.render({
      container: root,
      target: texture,
      clear: true,
      clearColor: [0, 0, 0, 0],
    });
    root.destroy({ children: true });
    meshGeometry.destroy(true);

    const accent = rgb01(colours.track);
    const outer = trackOuterColour(accent);
    const inner = trackInnerColour(accent);
    const border = rgb01(colours.border);
    const shader = Shader.from({
      gl: { vertex: BODY_VERTEX, fragment: BODY_FRAGMENT },
      resources: {
        uTexture: texture.source,
        bodyUniforms: {
          uBorderColour: {
            value: new Float32Array([border.r, border.g, border.b]),
            type: 'vec3<f32>',
          },
          uTrackOuter: { value: new Float32Array([outer.r, outer.g, outer.b]), type: 'vec3<f32>' },
          uTrackInner: { value: new Float32Array([inner.r, inner.g, inner.b]), type: 'vec3<f32>' },
          uAlpha: { value: 1, type: 'f32' },
          uPixel: { value: 1 / Math.max(1, radius * scale * resolution), type: 'f32' },
        },
      },
    });
    const mesh = new Mesh({ geometry: this.quad, shader });
    // The quad is the unit square: scale it to the texture's extent in osu! pixels.
    mesh.scale.set(width / scale, height / scale);
    mesh.position.set(
      slider.stackedPosition.x + geometry.minX - padding / scale,
      slider.stackedPosition.y + geometry.minY - padding / scale,
    );
    return new SliderBody(mesh, texture);
  }

  destroy(): void {
    this.nearnessShader.destroy();
    this.quad.destroy(true);
  }
}
