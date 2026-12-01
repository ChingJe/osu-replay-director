/// <reference types="vite/client" />
// A page that draws the shapes of a style pack three ways for the checks of their edges
// (`shape-edges.e2e.ts`) and costs (`shape-cost.e2e.ts`): as the renderer draws them now (smooth
// pictures), as Pixi's `Graphics` drew them before (hard edges, for a look at what must stay the
// same), and through `StillPack`. It is built with Vite and opened in Electron; the test calls
// `window.__shapeEdges` and gets pixels back as base64.
import { Application, Container, DOMAdapter, Graphics, RenderTexture } from 'pixi.js';
import type { Renderer } from 'pixi.js';
import { CLASSIC_THEME, REFERENCE_FRAME } from '@ord/core';
import type { FrameNode, StylePackManifest } from '@ord/core';
import { useSoftwareTextCanvases } from '../../src/render/text-canvas.ts';
import { PackRenderer } from '../../src/render/pack/pack-renderer.ts';
import { PackView } from '../../src/render/pack/pack-view.ts';
import { drawEllipse, drawPolygon, drawRect } from '../../src/render/pack/pack-shapes.ts';
import { StillPack } from '../../src/render/pack/still-pack.ts';
import type { StillRequest } from '../../src/render/pack/still-pack.ts';
import { shapeTextures } from '../../src/render/pack/shape-textures.ts';

/** A pack to draw, a box of its picture to read back, and how many pixels the pack's pixel is. */
export interface EdgeShot {
  manifest: StylePackManifest;
  /** Output pixels per pixel of the pack: 1 is 1080p, 2 is 4K. */
  density: number;
  /** The part of the picture to read back, in the pack's pixels. */
  crop: { x: number; y: number; width: number; height: number };
}

/** RGBA pixels, straight (not premultiplied) as a canvas reads them, as base64. */
export interface Picture {
  width: number;
  height: number;
  data: string;
}

export interface EdgePictures {
  /** The shape as the renderer draws it. */
  smooth: Picture;
  /** The same frame drawn again by the same renderer. */
  again: Picture;
  /** The frame drawn after a different one (the shape moved and resized) and the pictures let go of. */
  seek: Picture;
  /** The frame drawn by `StillPack`. */
  still: Picture;
  /** The shapes as Pixi's `Graphics` draw them: hard edges. */
  old: Picture;
  /** `old` and `smooth` side by side, each enlarged 6 times with hard texels, as a PNG data URL. */
  comparison: string;
}

/** What a frame costs, ms, over `runs` frames. */
export interface Cost {
  readonly runs: number;
  /** The ms of the view's update alone, and of the update with the frame it is in drawn, sorted. */
  readonly update: number[];
  readonly frame: number[];
  /** How many canvases were made over the run: one for each time a shape was drawn anew. */
  readonly canvases: number;
}

declare global {
  interface Window {
    __shapeEdges?: {
      draw(shot: EdgeShot): Promise<EdgePictures>;
      /**
       * The ms one update of a plain rounded bar takes while its width changes every frame
       * (`widths` runs), of a gradient-filled one (drawn again each frame), and of a polygon whose
       * points change each frame, of a large rounded panel whose gradient turns every frame, at
       * `density`; and the bytes the pictures take after.
       */
      cost(
        density: number,
        runs: number,
      ): Promise<{
        bar: Cost;
        gradient: Cost;
        panel: Cost;
        polygon: Cost;
        ellipse: Cost;
        bytes: number;
      }>;
    };
  }
}

useSoftwareTextCanvases();

/** How many canvases pixi has asked for (a shape drawn as a picture takes one). */
let canvasesMade = 0;
{
  const adapter = DOMAdapter.get();
  DOMAdapter.set({
    ...adapter,
    createCanvas: (width, height) => {
      canvasesMade++;
      return adapter.createCanvas(width, height);
    },
  });
}

let app: Application | null = null;

async function renderer(): Promise<Renderer> {
  if (app === null) {
    const made = new Application();
    await made.init({
      width: 16,
      height: 16,
      preference: 'webgl',
      // As the renderer of the preview and the export.
      antialias: false,
      autoStart: false,
      backgroundAlpha: 0,
    });
    app = made;
  }
  return app.renderer;
}

function encode(canvas: HTMLCanvasElement, crop: EdgeShot['crop'], density: number): Picture {
  const x = Math.round(crop.x * density);
  const y = Math.round(crop.y * density);
  const width = Math.round(crop.width * density);
  const height = Math.round(crop.height * density);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  const { data } = context.getImageData(x, y, width, height);
  // Given back at once: the browser caps the memory of canvases and then draws nothing in any
  // new one, which a long run of 4K frames would reach.
  canvas.width = 0;
  canvas.height = 0;
  let text = '';
  for (let at = 0; at < data.length; at += 0x8000) {
    text += String.fromCharCode(...data.subarray(at, at + 0x8000));
  }
  return { width, height, data: btoa(text) };
}

/** `display` (in the pack's pixels) drawn to a canvas `density` times as large. */
async function paint(
  display: Container,
  box: { width: number; height: number },
  density: number,
): Promise<HTMLCanvasElement> {
  const gl = await renderer();
  const holder = new Container();
  holder.scale.set(density);
  holder.addChild(display);
  const texture = RenderTexture.create({
    width: Math.round(box.width * density),
    height: Math.round(box.height * density),
  });
  try {
    gl.render({ container: holder, target: texture, clear: true });
    const canvas = gl.extract.canvas({ target: texture }) as HTMLCanvasElement;
    // Copied: the extracted canvas is the renderer's to reuse.
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    copy.getContext('2d', { willReadFrequently: true })!.drawImage(canvas, 0, 0);
    return copy;
  } finally {
    holder.removeChild(display);
    holder.destroy();
    texture.destroy(true);
  }
}

/** A renderer of the pack, laid out for `density`, with the frame at time 0 drawn. */
async function packOf(manifest: StylePackManifest, density: number): Promise<PackRenderer> {
  const pack = new PackRenderer({
    pack: { manifest, sha256: null } as never,
    options: {},
    theme: CLASSIC_THEME,
    pictures: () => null,
    onReady: () => {},
  });
  await pack.ready;
  pack.layout({ height: REFERENCE_FRAME.height * density }, 1);
  pack.frame((scope) => {
    scope.values = new Map();
    scope.time = 0;
  }, 0);
  return pack;
}

/**
 * The nodes of a frame as Pixi's `Graphics` draw them: every shape a hard-edged Graphics, in the
 * groups (their place, turn and scale) the frame has them in.
 */
function hardEdged(nodes: readonly FrameNode[]): Container {
  const holder = new Container();
  for (const node of nodes) {
    let shown: Container;
    if (node.type === 'group') {
      shown = hardEdged(node.children);
    } else if (node.type === 'rect' || node.type === 'ellipse' || node.type === 'polygon') {
      const graphics = new Graphics();
      if (node.type === 'rect') drawRect(graphics, node);
      else if (node.type === 'ellipse') drawEllipse(graphics, node);
      else drawPolygon(graphics, node);
      shown = graphics;
    } else {
      continue;
    }
    // The place of a node, as the views put it.
    const [moveX, moveY] = node.translate ?? [0, 0];
    shown.position.set(node.x + node.originX + moveX, node.y + node.originY + moveY);
    shown.pivot.set(node.originX, node.originY);
    shown.rotation = (node.rotation * Math.PI) / 180;
    shown.scale.set(node.scaleX, node.scaleY);
    shown.alpha = node.opacity;
    holder.addChild(shown);
  }
  return holder;
}

/** A frame whose shapes are `node` moved and resized, to draw between two draws of a frame. */
function movedManifest(manifest: StylePackManifest): StylePackManifest {
  const moved = structuredClone(manifest) as unknown as { root: Record<string, unknown>[] };
  for (const node of moved.root) {
    if (typeof node.x === 'number') node.x += 37;
    if (typeof node.width === 'number') node.width = node.width + 23;
  }
  return moved as unknown as StylePackManifest;
}

/** Two pictures side by side, enlarged with hard texels, on a mid grey, as a PNG data URL. */
function sideBySide(left: Picture, right: Picture, zoom: number): string {
  const canvas = document.createElement('canvas');
  const gap = 4;
  canvas.width = (left.width + right.width) * zoom + gap;
  canvas.height = left.height * zoom;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#808080';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = false;
  [left, right].forEach((picture, at) => {
    const small = document.createElement('canvas');
    small.width = picture.width;
    small.height = picture.height;
    const bytes = Uint8ClampedArray.from(atob(picture.data), (char) => char.charCodeAt(0));
    // The renderer's pixels are premultiplied (colour already times alpha): over the grey, a pixel
    // is its colour plus what the grey lets through.
    for (let at = 0; at < bytes.length; at += 4) {
      const through = 1 - bytes[at + 3]! / 255;
      for (let channel = 0; channel < 3; channel++) {
        bytes[at + channel] = bytes[at + channel]! + 128 * through;
      }
      bytes[at + 3] = 255;
    }
    small.getContext('2d')!.putImageData(new ImageData(bytes, picture.width, picture.height), 0, 0);
    context.drawImage(
      small,
      at * (left.width * zoom + gap),
      0,
      picture.width * zoom,
      picture.height * zoom,
    );
    small.width = 0;
    small.height = 0;
  });
  const url = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  return url;
}

window.__shapeEdges = {
  async draw(shot) {
    const box = shot.manifest.box;
    const pictureOf = async (pack: PackRenderer): Promise<HTMLCanvasElement> =>
      paint(pack.display, box, shot.density);
    const first = await packOf(shot.manifest, shot.density);
    const smooth = encode(await pictureOf(first), shot.crop, shot.density);
    const again = encode(await pictureOf(first), shot.crop, shot.density);
    const old = encode(
      await paint(hardEdged(first.nodes), box, shot.density),
      shot.crop,
      shot.density,
    );
    first.destroy();
    // A different frame, then the first again, with every picture of a shape let go of between:
    // what a seek to the frame draws, from nothing.
    const other = await packOf(movedManifest(shot.manifest), shot.density);
    await pictureOf(other);
    other.destroy();
    shapeTextures.clear();
    const third = await packOf(shot.manifest, shot.density);
    const seek = encode(await pictureOf(third), shot.crop, shot.density);
    third.destroy();
    shapeTextures.clear();
    // Through StillPack, at the same scale.
    const request: StillRequest = {
      pack: { manifest: shot.manifest, sha256: null } as StillRequest['pack'],
      options: {},
      theme: CLASSIC_THEME,
      pictures: { identity: 'none', of: () => null },
      fill: (scope) => {
        scope.values = new Map();
        scope.time = 0;
      },
      inputs: {},
      size: { width: box.width * shot.density, height: box.height * shot.density },
    };
    const canvas = document.createElement('canvas');
    canvas.width = box.width * shot.density;
    canvas.height = box.height * shot.density;
    await new StillPack().paint(request, canvas.getContext('2d', { willReadFrequently: true })!);
    const still = encode(canvas, shot.crop, shot.density);
    return { smooth, again, seek, still, old, comparison: sideBySide(old, smooth, 6) };
  },

  async cost(density, runs) {
    const gl = await renderer();
    const target = RenderTexture.create({
      width: Math.round(1280 * density),
      height: Math.round(360 * density),
    });
    const context = (resolution: number) => ({
      measurer: {} as never,
      resolution,
      picture: () => null,
    });
    const base = {
      id: null,
      x: 0,
      y: 0,
      originX: 0,
      originY: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      blend: 'normal',
    } as const;
    const white = { kind: 'colour', r: 255, g: 255, b: 255, a: 1 } as const;
    const gradient = {
      kind: 'gradient',
      angle: 90,
      stops: [
        { colour: white, at: null },
        { colour: { ...white, g: 0 }, at: null },
      ],
    } as const;
    const measure = (make: (run: number) => FrameNode): Cost => {
      const view = new PackView();
      const holder = new Container();
      holder.scale.set(density);
      holder.addChild(view.display);
      const updates: number[] = [];
      const frames: number[] = [];
      const canvasesBefore = canvasesMade;
      for (let run = 0; run < runs; run++) {
        const start = performance.now();
        view.update([make(run)], context(density));
        const updated = performance.now();
        gl.render({ container: holder, target, clear: true });
        // A frame's own cost: the picture is on the GPU when the renderer has finished.
        (gl as unknown as { gl: WebGL2RenderingContext }).gl.finish();
        const rendered = performance.now();
        updates.push(updated - start);
        frames.push(rendered - start);
      }
      holder.removeChild(view.display);
      holder.destroy();
      view.destroy();
      return {
        runs,
        update: updates.sort((a, b) => a - b),
        frame: frames.sort((a, b) => a - b),
        canvases: canvasesMade - canvasesBefore,
      };
    };
    const bar = (run: number): FrameNode => ({
      ...base,
      type: 'rect',
      width: 40 + ((run * 7.3) % 900),
      height: 24,
      radius: [12, 12, 12, 12],
      fill: white,
      stroke: null,
      shadow: null,
    });
    // The first frames are not counted: the renderer compiles its programs in them.
    measure(bar);
    shapeTextures.clear();
    const sizes = measure(bar);
    shapeTextures.clear();
    const grad = measure((run) => ({ ...bar(run), fill: gradient }) as FrameNode);
    shapeTextures.clear();
    // A large panel (not a bar, and not cut into nine as a plain fill is) whose gradient turns.
    const panel = measure((run) => ({
      ...base,
      type: 'rect',
      width: 1200,
      height: 340,
      radius: [28, 28, 28, 28],
      fill: { ...gradient, angle: run * 1.7 },
      stroke: null,
      shadow: null,
    }));
    shapeTextures.clear();
    const polygon = measure((run) => {
      const points: number[] = [];
      for (let at = 0; at <= 120; at++) points.push(at * 10, 100 + 60 * Math.sin((at + run) / 7));
      points.push(1200, 200, 0, 200);
      return {
        ...base,
        type: 'polygon',
        width: 1200,
        height: 200,
        points,
        closed: true,
        fill: white,
        stroke: null,
      };
    });
    shapeTextures.clear();
    const ellipse = measure((run) => ({
      ...base,
      type: 'ellipse',
      width: 100 + (run % 50),
      height: 100,
      fill: white,
      stroke: { width: 4, colour: white },
    }));
    const bytes = shapeTextures.bytes;
    shapeTextures.clear();
    target.destroy(true);
    return { bar: sizes, gradient: grad, panel, polygon, ellipse, bytes };
  },
};
