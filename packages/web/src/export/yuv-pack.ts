/**
 * Packs the finished frame into YUV 4:2:0 on the GPU, in BT.709 limited range, and reads that
 * back: 3/8 of the bytes of `rgba`, and no conversion for ffmpeg to make. The frame is copied,
 * upside down, to a texture (`FlipTarget`); one pass of a fragment shader then writes the bytes
 * of the planar (`yuv420p`) or semi-planar (`nv12`) frame into a texture of `width / 4` texels
 * a row (four bytes each) and `height × 3 / 2` rows, which `readPixels` reads as the frame.
 *
 * The conversion is the one described at `CHROMA_TAPS` in `@ord/core` (its constants are put
 * into the shader's source here).
 */

import {
  BT709_LUMA,
  CB_SCALE,
  CHROMA_LEVELS,
  CHROMA_OFFSET,
  CHROMA_TAPS,
  CR_SCALE,
  LUMA_LEVELS,
  LUMA_OFFSET,
  canPackYuv,
} from '@ord/core';
import type { YuvLayout } from '@ord/core';
import { createFlipTarget } from './gl-frame-reader.ts';
import type { FrameReader } from './gl-frame-reader.ts';
import { READ_AHEAD, createReadbackRing } from './gl-readback-ring.ts';
import { createReaderGuard, drainGlErrors } from './gl-state.ts';
import type { ReaderGuard } from './gl-state.ts';

const float = (value: number): string => value.toFixed(8);

const VERTEX = `#version 300 es
// One triangle that covers the target, without any buffer.
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

/** The fragment shader: the four bytes of each texel of the packed frame. */
function fragmentSource(layout: YuvLayout): string {
  const { r, g, b } = BT709_LUMA;
  return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uFrame;
uniform ivec2 uSize;
out vec4 outColor;
const vec3 LUMA = vec3(${float(r)}, ${float(g)}, ${float(b)});
const float TAPS[8] = float[8](${CHROMA_TAPS.map(float).join(', ')});
${layout === 'nv12' ? '#define NV12' : ''}

vec3 pixel(int x, int y) {
  return texelFetch(uFrame, ivec2(x, y), 0).rgb;
}

float lumaByte(int x, int y) {
  return (${float(LUMA_OFFSET)} + ${float(LUMA_LEVELS)} * dot(LUMA, pixel(x, y))) / 255.0;
}

// U and V of the chroma pixel (cx, cy): the pair of pixels averaged along the row, then the
// rows filtered vertically.
vec2 chroma(int cx, int cy) {
  vec3 sum = vec3(0.0);
  for (int k = 0; k < 8; k++) {
    int y = clamp(2 * cy - 3 + k, 0, uSize.y - 1);
    sum += TAPS[k] * 0.5 * (pixel(2 * cx, y) + pixel(2 * cx + 1, y));
  }
  float luma = dot(LUMA, sum);
  return vec2(
    ${float(CHROMA_OFFSET)} + ${float(CHROMA_LEVELS)} * (sum.b - luma) / ${float(CB_SCALE)},
    ${float(CHROMA_OFFSET)} + ${float(CHROMA_LEVELS)} * (sum.r - luma) / ${float(CR_SCALE)}
  ) / 255.0;
}

void main() {
  ivec2 texel = ivec2(gl_FragCoord.xy);
  int width = uSize.x;
  int height = uSize.y;
  vec4 bytes;
  if (texel.y < height) {
    for (int i = 0; i < 4; i++) bytes[i] = lumaByte(4 * texel.x + i, texel.y);
  } else {
    int row = texel.y - height;
    for (int i = 0; i < 4; i++) {
      int at = 4 * texel.x + i;
#ifdef NV12
      // One row of this part is the interleaved U and V of one chroma row.
      vec2 uv = chroma(at / 2, row);
      bytes[i] = (at % 2 == 0) ? uv.x : uv.y;
#else
      // The U plane (height / 4 rows of width bytes: two chroma rows each), then the V plane.
      int plane = row / (height / 4);
      int inPlane = row - plane * (height / 4);
      int halfWidth = width / 2;
      int cy = 2 * inPlane + (at >= halfWidth ? 1 : 0);
      int cx = at - (at >= halfWidth ? halfWidth : 0);
      vec2 uv = chroma(cx, cy);
      bytes[i] = plane == 0 ? uv.x : uv.y;
#endif
    }
  }
  outColor = bytes;
}`;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  console.warn('The YUV packing shader did not compile:', gl.getShaderInfoLog(shader));
  gl.deleteShader(shader);
  return null;
}

function link(gl: WebGL2RenderingContext, layout: YuvLayout): WebGLProgram | null {
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource(layout));
  const program = gl.createProgram();
  if (vertex && fragment && program) {
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
  }
  if (vertex) gl.deleteShader(vertex);
  if (fragment) gl.deleteShader(fragment);
  if (program && gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  if (program) console.warn('The YUV packing program did not link:', gl.getProgramInfoLog(program));
  if (program) gl.deleteProgram(program);
  return null;
}

/**
 * A reader of frames packed as `layout`, or null when the frame's size does not suit it or the
 * GPU cannot make the pass (the caller then reads `rgba`). It tries one pass before it answers.
 */
export function createYuvReader(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  layout: YuvLayout,
  done: () => void,
): FrameReader | null {
  if (!canPackYuv(width, height)) return null;
  const guard: ReaderGuard = createReaderGuard(gl);
  const packedWidth = width / 4;
  const packedHeight = (height * 3) / 2;
  const flip = createFlipTarget(gl, width, height);
  const program = link(gl, layout);
  const texture = gl.createTexture();
  const framebuffer = gl.createFramebuffer();
  const vao = gl.createVertexArray();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, packedWidth, packedHeight);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const complete = gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  const release = (): void => {
    guard.dispose();
    flip?.dispose();
    if (program) gl.deleteProgram(program);
    gl.deleteTexture(texture);
    gl.deleteFramebuffer(framebuffer);
    gl.deleteVertexArray(vao);
  };
  if (!flip || !program || !complete) {
    release();
    done();
    return null;
  }
  const frame = gl.getUniformLocation(program, 'uFrame');
  const size = gl.getUniformLocation(program, 'uSize');
  const frameBytes = (width * height * 3) / 2;

  /** Copies the canvas, packs it, and leaves the packed frame as the framebuffer to read from. */
  const pack = (): void =>
    guard.plain(() => {
      flip.capture();
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
      gl.viewport(0, 0, packedWidth, packedHeight);
      // What the renderer may have left on: the pass writes every texel as it is.
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.STENCIL_TEST);
      gl.disable(gl.CULL_FACE);
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, flip.texture);
      gl.uniform1i(frame, 0);
      gl.uniform2i(size, width, height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindVertexArray(null);
      gl.useProgram(null);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
    });

  // One pass before the first frame, read at once, so that a GPU that cannot do it is found out
  // here. The errors of earlier work (not ours) are read away first.
  drainGlErrors(gl);
  pack();
  gl.readPixels(
    0,
    0,
    packedWidth,
    packedHeight,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array(frameBytes),
  );
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  done();
  if (drainGlErrors(gl) !== gl.NO_ERROR) {
    release();
    return null;
  }
  const ring = createReadbackRing(gl, frameBytes);
  done();
  const begin = (force: boolean): void => {
    try {
      guard.run(() => {
        pack();
        ring.start(() =>
          gl.readPixels(0, 0, packedWidth, packedHeight, gl.RGBA, gl.UNSIGNED_BYTE, 0),
        );
      }, force);
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      done();
    }
  };
  const finish = async (into: Uint8Array, signal?: AbortSignal): Promise<void> => {
    try {
      await ring.finish(into, signal);
    } catch (error) {
      // A lost context is the likelier reason for a read that does not finish: say so.
      guard.checkContext();
      throw error;
    }
    done();
  };
  return {
    format: layout,
    frameBytes,
    readAhead: READ_AHEAD,
    start: () => begin(false),
    finish,
    async verify(signal) {
      begin(true);
      await finish(new Uint8Array(frameBytes), signal);
    },
    dispose() {
      ring.dispose();
      release();
    },
  };
}
