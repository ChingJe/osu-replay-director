/// <reference types="vite/client" />
// A page that draws the shapes of a style pack three ways for the checks of their edges
// (`shape-edges.e2e.ts`, `mask-edges.e2e.ts`, `rect-edges.e2e.ts`) and costs (`shape-cost.e2e.ts`):
// as the renderer draws them now (smooth pictures, smooth rounded masks), as Pixi's `Graphics`
// drew them before
// (hard edges, for a look at what must stay the same), and through `StillPack`. It is built with
// Vite and opened in Electron; the test calls `window.__shapeEdges` and gets pixels back as base64.
import {
  Application,
  Container,
  DOMAdapter,
  Graphics,
  ImageSource,
  Matrix,
  NineSliceSprite,
  RenderTexture,
  Sprite,
  Texture,
  TexturePool,
  UniformGroup,
} from 'pixi.js';
import type { Filter, Renderer } from 'pixi.js';
import { CLASSIC_THEME } from '@ord/core';
import type { FrameNode, ImageRef, Radii, StylePackManifest } from '@ord/core';
import { useSoftwareTextCanvases } from '../../src/render/text-canvas.ts';
import { PackRenderer } from '../../src/render/pack/pack-renderer.ts';
import { PackView } from '../../src/render/pack/pack-view.ts';
import type { DrawablePicture } from '../../src/render/pack/pack-view.ts';
import {
  drawBorder,
  drawEllipse,
  drawMask,
  drawPolygon,
  drawRect,
} from '../../src/render/pack/pack-shapes.ts';
import { StillPack } from '../../src/render/pack/still-pack.ts';
import type { StillRequest } from '../../src/render/pack/still-pack.ts';
import { shapeTextures } from '../../src/render/pack/shape-textures.ts';
import { cutOf, liftSmoothCut } from '../cut-of.ts';

/** A pack to draw, a box of its picture to read back, and how many pixels the pack's pixel is. */
export interface EdgeShot {
  manifest: StylePackManifest;
  /** Output pixels per pixel of the pack: 1 is 1080p, 2 is 4K. */
  density: number;
  /** The part of the picture to read back, in the pack's pixels. */
  crop: { x: number; y: number; width: number; height: number };
  /** Whether `player.avatar` is a picture the page makes (a smooth run of colours, opaque). */
  picture?: boolean;
  /**
   * What `old` is: the shapes as Pixi's `Graphics` drew them (`shapes`, when left out), the frame
   * as the renderer draws it with every rounded mask a `Graphics` stencil as before (`masks`), or
   * with the border of every picture a `Graphics` as before (`borders`).
   */
  old?: 'shapes' | 'masks' | 'borders';
  /** Whether to make `EdgePictures.comparison`. */
  comparison?: boolean;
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
  /** The shapes (or the masks) as Pixi's `Graphics` draw them: hard edges. */
  old: Picture;
  /** `old` and `smooth` side by side, each enlarged 6 times with hard texels, as a PNG data URL; null when not asked for. */
  comparison: string | null;
}

/** What the filters of one drawing read, and the sizes of the pictures they drew into first. */
export interface FilterRun {
  inputs: string[];
  pictures: string[];
}

/** What a frame costs, ms, over `runs` frames. */
export interface Cost {
  readonly runs: number;
  /** The ms of the view's update alone, and of the update with the frame it is in drawn, sorted. */
  readonly update: number[];
  readonly frame: number[];
  /** How many times a shape was drawn anew. */
  readonly pictures: number;
  /** How many of those took a new canvas (and texture), and not one left by another. */
  readonly canvases: number;
}

declare global {
  interface Window {
    __shapeEdges?: {
      draw(shot: EdgeShot): Promise<EdgePictures>;
      /** The frame as the renderer draws it, once (`old` is not read). */
      paint(shot: EdgeShot): Promise<Picture>;
      /**
       * What the programs of the filters that draw the frame read (each uniform a program declares,
       * but its pictures), drawn twice: with the pictures the filters draw into first sized as the
       * pool sizes them for this page, then with a screen registered as another renderer's (as
       * another window has other screens) whose size is that of the first filter's area, so that
       * the pool hands every filter a picture of another size. With the sizes of those pictures.
       */
      filterInputs(shot: EdgeShot): Promise<{ first: FilterRun; second: FilterRun }>;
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
      /**
       * The ms one update takes of 50 pictures cut to rounded squares that move every frame (the
       * avatars of a leaderboard), and of a large group cut to a rounded box whose width changes
       * every frame; each also with square corners (the stencil), at `density`.
       */
      maskCost(
        density: number,
        runs: number,
      ): Promise<{
        avatars: Cost;
        squareAvatars: Cost;
        clip: Cost;
        squareClip: Cost;
        bytes: number;
      }>;
      /**
       * The ms one update takes of a board of 50 rows, each with a rule 1 pixel of the pack thick
       * under it, that scrolls by a part of a pixel every frame, with a plain bar with square
       * corners whose width changes every frame; and of the same board with every size a whole
       * number of device pixels (all Graphics), at `density`.
       */
      ruleCost(
        density: number,
        runs: number,
      ): Promise<{ rules: Cost; wholeRules: Cost; bytes: number }>;
    };
  }
}

useSoftwareTextCanvases();

/** How many canvases pixi has asked for. */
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

/** The side of the page's own picture, texels. */
const PICTURE_SIDE = 256;
let patternTexture: Texture | null = null;

/**
 * The page's own picture: a run of colours that changes by about one step from a texel to the
 * next (red across, green down), opaque, so that a picture moved or scaled by a part of a pixel
 * reads back different and no pixel inside it looks like an edge.
 */
function pattern(): DrawablePicture {
  if (patternTexture === null) {
    const canvas = document.createElement('canvas');
    canvas.width = PICTURE_SIDE;
    canvas.height = PICTURE_SIDE;
    const context = canvas.getContext('2d')!;
    const image = context.createImageData(PICTURE_SIDE, PICTURE_SIDE);
    for (let y = 0; y < PICTURE_SIDE; y++) {
      for (let x = 0; x < PICTURE_SIDE; x++) {
        const at = (y * PICTURE_SIDE + x) * 4;
        image.data[at] = x;
        image.data[at + 1] = y;
        image.data[at + 2] = 255 - ((x + y) >> 1);
        image.data[at + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
    patternTexture = new Texture({
      source: new ImageSource({
        resource: canvas,
        alphaMode: 'premultiply-alpha-on-upload',
        scaleMode: 'linear',
      }),
    });
  }
  return { texture: patternTexture, slice: null };
}

/** The picture the page's packs read as `player.avatar`. */
const AVATAR: ImageRef = { kind: 'image', source: 'avatar', id: 'avatar' };

/** The pictures of a pack: the page's own one for the avatar when `shown`, none otherwise. */
const picturesOf =
  (shown: boolean) =>
  (ref: ImageRef): DrawablePicture | null =>
    shown && ref.source === 'avatar' ? pattern() : null;

/** The values of a frame: the avatar when the page draws its picture, nothing else. */
const valuesOf = (shown: boolean) => new Map(shown ? [['player.avatar', AVATAR] as const] : []);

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

/** The uid a screen of another renderer is registered under with the pool (no renderer has it). */
const OTHER_SCREEN = -1;

/**
 * The values of the uniforms `filter`'s program declares (its pictures left out), from the
 * filter's own groups and the filter system's, as the program got them: in single floats.
 */
function readInputs(filter: Filter, system: Renderer['filter']): string {
  const program = filter.glProgram!;
  const names = [
    ...`${program.vertex}\n${program.fragment}`.matchAll(
      /uniform\s+(?:(?:lowp|mediump|highp)\s+)?(\w+)\s+(\w+)/g,
    ),
  ]
    .filter(([, type]) => !type!.startsWith('sampler'))
    .map(([, , name]) => name!);
  const groups: Record<string, unknown>[] = [
    (system as unknown as { _filterGlobalUniforms: UniformGroup })._filterGlobalUniforms.uniforms,
  ];
  // Pixi keeps a shader's resources as properties that are not enumerable.
  const resources = filter.resources as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(resources)) {
    const resource = resources[key];
    if (resource instanceof UniformGroup) groups.push(resource.uniforms);
  }
  const numbersOf = (value: unknown): number[] => {
    if (value instanceof Matrix) return [value.a, value.b, value.c, value.d, value.tx, value.ty];
    if (value instanceof Float32Array) return [...value];
    return [value as number];
  };
  const read = [...new Set(names)].sort().map((name) => {
    const group = groups.find((uniforms) => name in uniforms);
    const values = group === undefined ? ['?'] : numbersOf(group[name]).map(Math.fround);
    return `${name}=${values.join(',')}`;
  });
  // The program's name, as Pixi writes it into the source.
  const name = /#define SHADER_NAME (\S+)/.exec(program.vertex ?? '')?.[1] ?? 'filter';
  return `${name}: ${read.join(' ')}`;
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
async function packOf(
  manifest: StylePackManifest,
  density: number,
  picture = false,
): Promise<PackRenderer> {
  const pack = new PackRenderer({
    pack: { manifest, sha256: null } as never,
    options: {},
    theme: CLASSIC_THEME,
    pictures: picturesOf(picture),
    onReady: () => {},
  });
  await pack.ready;
  pack.layout(density);
  pack.frame((scope) => {
    scope.values = valuesOf(picture);
    scope.time = 0;
  }, 0);
  return pack;
}

/**
 * Cuts every node of a frame that is cut to a rounded box with the `Graphics` stencil it was cut
 * with before smooth masks, in place of what the renderer cuts it with: the frame as it was drawn
 * with hard-edged masks. The box is the node's own (`nodes`, the frame the renderer drew, whose
 * views are `displays` in the same order), so that the stencil does not depend on what the
 * renderer chose to cut with.
 */
function hardenMasks(nodes: readonly FrameNode[], displays: readonly Container[]): void {
  nodes.forEach((node, index) => {
    const display = displays[index]!;
    if (node.type === 'group') {
      if (node.clip) harden(display, display, node.width, node.height, node.radius);
      // The group's content is its display's first child (see `GroupView`).
      const content = display.children[0] as Container;
      hardenMasks(node.children, content.children as Container[]);
    } else if (node.type === 'image') {
      // The picture is the sprite that is not a shape's picture (see `ImageView`).
      const sprite = display.children.find(
        (child) =>
          (child instanceof Sprite || child instanceof NineSliceSprite) && child.label !== 'shape',
      );
      if (sprite && cutOf(sprite)) harden(sprite, display, node.width, node.height, node.radius);
    }
  });
}

/**
 * Draws the border of every picture of a frame with `drawBorder` into a `Graphics`, in place of
 * what the renderer draws it with: the frame as it was drawn with hard-edged borders. The border
 * is the node's own (`nodes`, the frame the renderer drew, whose views are `displays`).
 */
function hardenBorders(nodes: readonly FrameNode[], displays: readonly Container[]): void {
  nodes.forEach((node, index) => {
    const display = displays[index]!;
    if (node.type === 'group') {
      const content = display.children[0] as Container;
      hardenBorders(node.children, content.children as Container[]);
    } else if (node.type === 'image') {
      // The border is in a holder of its own, above the picture (see `ImageView`).
      const holder = display.children.find((child) => child.label === 'border');
      if (holder === undefined) return;
      holder.visible = false;
      const graphics = new Graphics();
      drawBorder(graphics, node.stroke, node.width, node.height, node.radius);
      display.addChild(graphics);
    }
  });
}

/** Cuts `target` to a box of `width`×`height` with `radius` by a stencil put in `parent`. */
function harden(
  target: Container,
  parent: Container,
  width: number,
  height: number,
  radius: Radii,
): void {
  const before = cutOf(target);
  liftSmoothCut(target);
  const stencil = new Graphics();
  drawMask(stencil, width, height, radius);
  parent.addChild(stencil);
  target.mask = stencil;
  if (before) before.visible = false;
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

/** What every node of the costs has: a place at the top left, no turn, no scale. */
const BASE = {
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

const WHITE = { kind: 'colour', r: 255, g: 255, b: 255, a: 1 } as const;

/**
 * What `runs` frames of the nodes `make` gives cost, drawn into `target` at `density`: the ms of
 * each update of the view, and of the update with the frame drawn, and the pictures drawn.
 */
function measureCost(
  gl: Renderer,
  target: RenderTexture,
  density: number,
  runs: number,
  make: (run: number) => FrameNode[],
): Cost {
  const view = new PackView();
  const holder = new Container();
  holder.scale.set(density);
  holder.addChild(view.display);
  const context = { measurer: {} as never, resolution: density, picture: () => pattern() };
  const updates: number[] = [];
  const frames: number[] = [];
  const picturesBefore = shapeTextures.drawn;
  const canvasesBefore = canvasesMade;
  for (let run = 0; run < runs; run++) {
    const start = performance.now();
    view.update(make(run), context);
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
    pictures: shapeTextures.drawn - picturesBefore,
    canvases: canvasesMade - canvasesBefore,
  };
}

window.__shapeEdges = {
  async draw(shot) {
    const box = shot.manifest.box;
    const pictureOf = async (pack: PackRenderer): Promise<HTMLCanvasElement> =>
      paint(pack.display, box, shot.density);
    const picture = shot.picture === true;
    const first = await packOf(shot.manifest, shot.density, picture);
    const smooth = encode(await pictureOf(first), shot.crop, shot.density);
    const again = encode(await pictureOf(first), shot.crop, shot.density);
    let old: Picture;
    if (shot.old === 'masks' || shot.old === 'borders') {
      // The same tree, its rounded masks swapped for stencils (or its borders for Graphics):
      // drawn last, as it is changed.
      const displays = (first.display.children[0] as Container).children as Container[];
      if (shot.old === 'masks') hardenMasks(first.nodes, displays);
      else hardenBorders(first.nodes, displays);
      old = encode(await pictureOf(first), shot.crop, shot.density);
    } else {
      old = encode(await paint(hardEdged(first.nodes), box, shot.density), shot.crop, shot.density);
    }
    first.destroy();
    // A different frame, then the first again, with every picture of a shape let go of between:
    // what a seek to the frame draws, from nothing.
    const other = await packOf(movedManifest(shot.manifest), shot.density, picture);
    await pictureOf(other);
    other.destroy();
    shapeTextures.clear();
    const third = await packOf(shot.manifest, shot.density, picture);
    const seek = encode(await pictureOf(third), shot.crop, shot.density);
    third.destroy();
    shapeTextures.clear();
    // Through StillPack, at the same scale.
    const request: StillRequest = {
      pack: { manifest: shot.manifest, sha256: null } as StillRequest['pack'],
      options: {},
      theme: CLASSIC_THEME,
      pictures: { identity: picture ? 'pattern' : 'none', of: picturesOf(picture) },
      fill: (scope) => {
        scope.values = valuesOf(picture);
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
    const comparison = shot.comparison === true ? sideBySide(old, smooth, 6) : null;
    return { smooth, again, seek, still, old, comparison };
  },

  async paint(shot) {
    const pack = await packOf(shot.manifest, shot.density, shot.picture === true);
    const picture = encode(
      await paint(pack.display, shot.manifest.box, shot.density),
      shot.crop,
      shot.density,
    );
    pack.destroy();
    shapeTextures.clear();
    return picture;
  },

  async filterInputs(shot) {
    const gl = await renderer();
    const pack = await packOf(shot.manifest, shot.density, shot.picture === true);
    const run = async (): Promise<FilterRun> => {
      const inputs: string[] = [];
      const pictures: string[] = [];
      const system = gl.filter;
      const original = system.applyFilter;
      system.applyFilter = function (filter, input, output, clear) {
        original.call(this, filter, input, output, clear);
        pictures.push(
          `${input.source.width}x${input.source.height}/${input.frame.width}x${input.frame.height}`,
        );
        inputs.push(readInputs(filter, system));
      };
      try {
        await paint(pack.display, shot.manifest.box, shot.density);
      } finally {
        system.applyFilter = original;
      }
      return { inputs, pictures };
    };
    const first = await run();
    const area = first.pictures[0]?.split('/')[1]?.split('x').map(Number);
    if (area === undefined) {
      pack.destroy();
      return { first, second: { inputs: [], pictures: [] } };
    }
    TexturePool.setScreenSize(OTHER_SCREEN, area[0]!, area[1]!, 1);
    try {
      return { first, second: await run() };
    } finally {
      TexturePool.removeScreen(OTHER_SCREEN);
      pack.destroy();
      shapeTextures.clear();
    }
  },

  async cost(density, runs) {
    const gl = await renderer();
    const target = RenderTexture.create({
      width: Math.round(1280 * density),
      height: Math.round(360 * density),
    });
    const gradient = {
      kind: 'gradient',
      angle: 90,
      stops: [
        { colour: WHITE, at: null },
        { colour: { ...WHITE, g: 0 }, at: null },
      ],
    } as const;
    const measure = (make: (run: number) => FrameNode): Cost =>
      measureCost(gl, target, density, runs, (run) => [make(run)]);
    const bar = (run: number): FrameNode => ({
      ...BASE,
      type: 'rect',
      width: 40 + ((run * 7.3) % 900),
      height: 24,
      radius: [12, 12, 12, 12],
      fill: WHITE,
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
      ...BASE,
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
        ...BASE,
        type: 'polygon',
        width: 1200,
        height: 200,
        points,
        closed: true,
        fill: WHITE,
        stroke: null,
      };
    });
    shapeTextures.clear();
    const ellipse = measure((run) => ({
      ...BASE,
      type: 'ellipse',
      width: 100 + (run % 50),
      height: 100,
      fill: WHITE,
      stroke: { width: 4, colour: WHITE },
    }));
    const bytes = shapeTextures.bytes;
    shapeTextures.clear();
    target.destroy(true);
    return { bar: sizes, gradient: grad, panel, polygon, ellipse, bytes };
  },

  async maskCost(density, runs) {
    const gl = await renderer();
    const target = RenderTexture.create({
      width: Math.round(1280 * density),
      height: Math.round(720 * density),
    });
    const measure = (make: (run: number) => FrameNode[]): Cost =>
      measureCost(gl, target, density, runs, make);
    // 50 avatars in two columns of rows that scroll by a part of a pixel each frame, each picture
    // covering its square (the cover fit, so that it is cut even with square corners).
    const avatars =
      (radius: number) =>
      (run: number): FrameNode[] =>
        Array.from({ length: 50 }, (_, at) => ({
          ...BASE,
          type: 'image',
          x: 40 + (at % 2) * 600,
          y: 10 + Math.floor(at / 2) * 27 + run * 0.37,
          width: 24,
          height: 24,
          src: AVATAR,
          fit: 'cover',
          tint: null,
          radius: [radius, radius, radius, radius],
          stroke: null,
        }));
    // A large panel cut to its box, whose width changes each frame, over a rectangle larger than it.
    const clip =
      (radius: number) =>
      (run: number): FrameNode[] => [
        {
          ...BASE,
          type: 'group',
          x: 20,
          y: 20,
          width: 900 + ((run * 7.3) % 300),
          height: 600,
          clip: true,
          radius: [radius, radius, radius, radius],
          children: [
            {
              ...BASE,
              type: 'rect',
              x: -20,
              y: -20,
              width: 1300,
              height: 700,
              radius: [0, 0, 0, 0],
              fill: { ...WHITE, g: 120 },
              stroke: null,
              shadow: null,
            },
          ],
        },
      ];
    // The first frames are not counted: the renderer compiles its programs in them.
    measure(avatars(12));
    measure(clip(28));
    shapeTextures.clear();
    const round = measure(avatars(12));
    shapeTextures.clear();
    const square = measure(avatars(0));
    shapeTextures.clear();
    const roundClip = measure(clip(28));
    const bytes = shapeTextures.bytes;
    shapeTextures.clear();
    const squareClip = measure(clip(0));
    target.destroy(true);
    return { avatars: round, squareAvatars: square, clip: roundClip, squareClip, bytes };
  },

  async ruleCost(density, runs) {
    const gl = await renderer();
    const target = RenderTexture.create({
      width: Math.round(1280 * density),
      height: Math.round(720 * density),
    });
    const measure = (make: (run: number) => FrameNode[]): Cost =>
      measureCost(gl, target, density, runs, make);
    const square = (x: number, y: number, width: number, height: number, g: number): FrameNode => ({
      ...BASE,
      type: 'rect',
      x,
      y,
      width,
      height,
      radius: [0, 0, 0, 0],
      fill: { ...WHITE, g },
      stroke: null,
      shadow: null,
    });
    // `size` makes a size of the pack's pixels the one drawn: as it is, or held to whole device
    // pixels (so that every box stays a Graphics).
    const board =
      (size: (pixels: number) => number) =>
      (run: number): FrameNode[] => [
        ...Array.from({ length: 50 }, (_, row) =>
          square(40, 10 + row * 13.5 + run * 0.37, size(1200), size(1), 200),
        ),
        square(40, 690, size(40 + ((run * 7.3) % 900)), size(16), 120),
      ];
    const whole = (pixels: number): number => Math.max(1, Math.round(pixels * density)) / density;
    // The first frames are not counted: the renderer compiles its programs in them.
    measure(board((pixels) => pixels));
    shapeTextures.clear();
    const rules = measure(board((pixels) => pixels));
    const bytes = shapeTextures.bytes;
    shapeTextures.clear();
    const wholeRules = measure(board(whole));
    shapeTextures.clear();
    target.destroy(true);
    return { rules, wholeRules, bytes };
  },
};
