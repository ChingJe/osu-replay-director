/// <reference types="vite/client" />
// A page that draws a style pack on a ground colour each way a picture of it is made, for
// `still-alpha.e2e.ts`; the test reads back the colour at given points.
import { Container, Graphics, RenderTexture } from 'pixi.js';
import { CLASSIC_THEME } from '@ord/core';
import type { StylePackManifest } from '@ord/core';
import { PackRenderer } from '../../src/render/pack/pack-renderer.ts';
import { StillPack } from '../../src/render/pack/still-pack.ts';
import type { StillRequest } from '../../src/render/pack/still-pack.ts';
import { straightCanvas } from '../../src/render/straight-canvas.ts';
import { useSoftwareTextCanvases } from '../../src/render/text-canvas.ts';
import { groundCanvas, picture, renderer } from '../../src/style-preview/look-draw.ts';

export interface AlphaShot {
  /** What the pack draws, over nothing. */
  manifest: StylePackManifest;
  ground: string;
  points: readonly { x: number; y: number }[];
}

/** RGBA at each point of the shot. */
type Colours = [number, number, number, number][];

export interface AlphaColours {
  /** The pack drawn by the renderer onto the ground, as a video draws it. */
  direct: Colours;
  /** Read back as the thumbnails read it, then put on the ground. */
  extracted: Colours;
  /** Through `StillPack`, onto a canvas of the ground. */
  still: Colours;
  /** Through the look checks' and the style preview's `picture` and `groundCanvas`. */
  look: Colours;
  /** Drawn over a ground the renderer draws too, as the style preview's whole picture. */
  whole: Colours;
}

/** The pixels that are opaque in the old read back, and how many of them came out otherwise. */
export interface OpaqueCount {
  opaque: number;
  /** In the picture read back as the renderer's pixels are now put in a canvas. */
  straight: number;
  /** In the picture `StillPack` made. */
  still: number;
}

declare global {
  interface Window {
    __stillAlpha?: {
      draw(shot: AlphaShot): Promise<AlphaColours>;
      opaque(manifest: StylePackManifest): Promise<OpaqueCount>;
    };
  }
}

useSoftwareTextCanvases();

async function packOf(manifest: StylePackManifest): Promise<PackRenderer> {
  const pack = new PackRenderer({
    pack: { manifest, sha256: null } as never,
    options: {},
    theme: CLASSIC_THEME,
    pictures: () => null,
    onReady: () => {},
  });
  await pack.ready;
  pack.layout(1);
  pack.frame((scope) => {
    scope.values = new Map();
    scope.time = 0;
  }, 0);
  return pack;
}

function requestOf(manifest: StylePackManifest, inputs: unknown): StillRequest {
  const { box } = manifest;
  return {
    pack: { manifest, sha256: null } as StillRequest['pack'],
    options: {},
    theme: CLASSIC_THEME,
    pictures: { identity: 'none', of: () => null },
    fill: (scope) => {
      scope.values = new Map();
      scope.time = 0;
    },
    inputs,
    size: { width: box.width, height: box.height },
  };
}

function pixelsOf(source: CanvasImageSource, box: StylePackManifest['box']): Uint8ClampedArray {
  const canvas = document.createElement('canvas');
  canvas.width = box.width;
  canvas.height = box.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(source, 0, 0);
  const { data } = context.getImageData(0, 0, box.width, box.height);
  canvas.width = 0;
  canvas.height = 0;
  return data;
}

function groundOf(box: StylePackManifest['box'], ground: string): Graphics {
  return new Graphics().rect(0, 0, box.width, box.height).fill(ground);
}

function read(
  source: CanvasImageSource,
  box: StylePackManifest['box'],
  shot: AlphaShot,
  ground: string | null,
): Colours {
  const canvas = document.createElement('canvas');
  canvas.width = box.width;
  canvas.height = box.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  if (ground !== null) {
    context.fillStyle = ground;
    context.fillRect(0, 0, box.width, box.height);
  }
  context.drawImage(source, 0, 0);
  const colours = shot.points.map(({ x, y }) => [...context.getImageData(x, y, 1, 1).data]);
  canvas.width = 0;
  canvas.height = 0;
  return colours as Colours;
}

async function rendered(
  display: Container,
  box: StylePackManifest['box'],
  take: (texture: RenderTexture) => Promise<CanvasImageSource>,
): Promise<CanvasImageSource> {
  const gl = await renderer();
  const texture = RenderTexture.create({ width: box.width, height: box.height });
  try {
    gl.render({ container: display, target: texture, clear: true });
    return await take(texture);
  } finally {
    texture.destroy(true);
  }
}

window.__stillAlpha = {
  async draw(shot) {
    const { box } = shot.manifest;
    const pack = await packOf(shot.manifest);
    const stage = new Container();
    const under = groundOf(box, shot.ground);
    stage.addChild(under, pack.display);
    const gl = await renderer();
    const texture = RenderTexture.create({ width: box.width, height: box.height });
    gl.render({ container: stage, target: texture, clear: true });
    const { pixels } = gl.extract.pixels({ target: texture });
    texture.destroy(true);
    const direct = shot.points.map(({ x, y }) => {
      const at = (y * box.width + x) * 4;
      return [...pixels.subarray(at, at + 4)];
    }) as Colours;
    const whole = read(
      groundCanvas(
        (await rendered(stage, box, async (texture) =>
          straightCanvas(gl, texture),
        )) as HTMLCanvasElement,
        '#000000',
      ),
      box,
      shot,
      null,
    );
    stage.removeChildren();
    under.destroy();
    stage.destroy();
    const extracted = read(
      await rendered(pack.display, box, async (texture) =>
        createImageBitmap(gl.extract.canvas({ target: texture }) as HTMLCanvasElement),
      ),
      box,
      shot,
      shot.ground,
    );
    const look = read(groundCanvas(await picture(pack.display, box), shot.ground), box, shot, null);
    pack.destroy();
    const request = requestOf(shot.manifest, { ground: shot.ground });
    const still = read((await new StillPack().picture(request))!, box, shot, shot.ground);
    return { direct, extracted, still, look, whole };
  },

  async opaque(manifest) {
    const { box } = manifest;
    const gl = await renderer();
    const pack = await packOf(manifest);
    const old = pixelsOf(
      await rendered(
        pack.display,
        box,
        async (texture) => gl.extract.canvas({ target: texture }) as HTMLCanvasElement,
      ),
      box,
    );
    const straight = pixelsOf(
      await rendered(pack.display, box, async (texture) => straightCanvas(gl, texture)),
      box,
    );
    pack.destroy();
    const still = pixelsOf((await new StillPack().picture(requestOf(manifest, {})))!, box);
    const count = { opaque: 0, straight: 0, still: 0 };
    const same = (a: Uint8ClampedArray, at: number): boolean =>
      [0, 1, 2, 3].every((channel) => a[at + channel] === old[at + channel]);
    for (let at = 0; at < old.length; at += 4) {
      if (old[at + 3] !== 255) continue;
      count.opaque += 1;
      if (!same(straight, at)) count.straight += 1;
      if (!same(still, at)) count.still += 1;
    }
    return count;
  },
};
