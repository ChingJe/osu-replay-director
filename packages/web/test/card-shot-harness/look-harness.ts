/// <reference types="vite/client" />
// The page side of the look checks (`look-checks.e2e.ts`): draws one built-in look (a card at its
// moments, a HUD element in a state of the play, a thumbnail style) with the real `PackRenderer`
// and the fonts of the page, runs the text box checker on the nodes the renderer measured, and,
// when asked, returns the picture and collects it into a sheet. `window.__lookChecks.run` takes
// a request (see `test-support/look-request.ts`); the test lays out the same states the unit
// tests do.
import { Application, RenderTexture, Texture } from 'pixi.js';
import type { Container } from 'pixi.js';
import {
  BUILTIN_PACKS,
  PackPlayData,
  PlaceTimeline,
  REFERENCE_FRAME,
  sceneClock,
  sceneTimingOf,
  sceneValues,
} from '@ord/core';
import type { FrameScope, ImageRef, StylePackManifest, Value } from '@ord/core';
import { checkTextBoxes } from '../../../../test-support/frame-text-boxes.ts';
import type { TextReport } from '../../../../test-support/frame-text-boxes.ts';
import type { LookRequest } from '../../../../test-support/look-request.ts';
import { loadHudFont } from '../../src/render/hud/font.ts';
import { PackRenderer } from '../../src/render/pack/pack-renderer.ts';
import type { DrawablePicture } from '../../src/render/pack/pack-view.ts';
import { sceneFill } from '../../src/scenes/scene-pack-view.ts';
import { useSoftwareTextCanvases } from '../../src/render/text-canvas.ts';

/** What the page tells of one moment of a case. */
export interface LookMoment {
  readonly name: string;
  /** The checker's report on the nodes the renderer drew. */
  readonly report: TextReport;
  /** The frame as a PNG data URL, when it was asked for. */
  readonly png?: string;
}

/** What a request asks besides the check. */
export interface LookOptions {
  /** Whether to return the pictures, and keep them for the sheet of `sheet`. */
  readonly pictures: boolean;
  /** The sheet the cells go to, and the label of each moment's cell (`label` gets the moment). */
  readonly sheet?: string;
  readonly label?: string;
}

declare global {
  interface Window {
    __lookChecks?: {
      run(request: LookRequest, options: LookOptions): Promise<LookMoment[]>;
      /** The pages of the sheet `name` as PNG data URLs, and forgets its cells. */
      sheet(name: string): Promise<string[]>;
    };
  }
}

useSoftwareTextCanvases();

/** What shows under a card, a HUD element and a thumbnail where they draw nothing. */
const GROUND = { card: '#0c1220', hud: '#1b1d23', thumbnail: '#000000' } as const;
/** The width a sheet is laid out in, the most it grows to and the room between the cells, pixels. */
const SHEET_WIDTH = 1920;
const SHEET_MAX_HEIGHT = 2600;
const GAP = 8;
const LABEL_HEIGHT = 22;
/** How wide a card's or thumbnail's cell is at most: the picture is cut to what is drawn and shrunk to this. */
const CELL_WIDTH = 940;

const sceneryCache = new Map<number, Texture>();

/** A made-up picture: a sky over two hills, in the tone of `hue`. */
function scenery(hue: number): Texture {
  let texture = sceneryCache.get(hue);
  if (texture === undefined) {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const context = canvas.getContext('2d')!;
    context.fillStyle = `hsl(${hue},45%,22%)`;
    context.fillRect(0, 0, 640, 360);
    context.fillStyle = `hsl(${(hue + 40) % 360},70%,68%)`;
    context.beginPath();
    context.arc(416, 208, 60, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = `hsl(${hue},40%,14%)`;
    context.beginPath();
    context.moveTo(0, 256);
    context.lineTo(208, 240);
    context.lineTo(440, 248);
    context.lineTo(640, 236);
    context.lineTo(640, 360);
    context.lineTo(0, 360);
    context.fill();
    texture = Texture.from(canvas);
    sceneryCache.set(hue, texture);
  }
  return texture;
}

/** The picture a request's image reference stands for: the same made-up pictures every time. */
function pictureOf(ref: ImageRef): DrawablePicture | null {
  let hue = 160;
  if (ref.source === 'avatar') hue = 40;
  else if (ref.source === 'beatmap') hue = 300;
  else if (ref.source === 'picture')
    hue = ref.id.startsWith('c') ? 205 : 20 + (ref.id.charCodeAt(0) % 12) * 30;
  return { texture: scenery(hue), slice: null };
}

function manifestOf(id: string): StylePackManifest {
  const found = BUILTIN_PACKS.find((entry) => entry.manifest.id === id);
  if (found === undefined) throw new Error(`${id} is not a built-in pack`);
  return found.manifest;
}

/** What fills the scope of a frame of `request` at `moment`. */
function fillOf(
  request: LookRequest,
  manifest: StylePackManifest,
  moment: string,
): [fill: (scope: FrameScope) => void, time: number] {
  if (request.surface === 'card') {
    const timing = sceneTimingOf(
      manifest as StylePackManifest & { scene: NonNullable<StylePackManifest['scene']> },
    );
    const time = request.times[moment]!;
    return [sceneFill(sceneValues(request.data), sceneClock(timing, time, request.length)), time];
  }
  if (request.surface === 'hud') {
    const timeline =
      request.places === null
        ? null
        : new PlaceTimeline(request.places.map(([time, place, known]) => ({ time, place, known })));
    return [
      (scope) => {
        scope.values = new Map(Object.entries(request.values));
        scope.time = request.time;
        scope.play = new PackPlayData(
          1,
          new Map(Object.entries(request.events)),
          new Map(Object.entries(request.tracks)),
          null,
          new Map(),
          new Map(),
          timeline === null ? null : () => timeline,
        );
      },
      request.time,
    ];
  }
  return [
    (scope) => {
      scope.values = new Map<string, Value>(Object.entries(request.values));
      scope.time = 0;
    },
    0,
  ];
}

/** The moments a request is drawn at, by name. */
function momentsOf(request: LookRequest): string[] {
  return request.surface === 'card' ? Object.keys(request.times) : ['still'];
}

let app: Application | null = null;

/** The one WebGL renderer the pictures are drawn with, made when first needed. */
async function renderer(): Promise<Application['renderer']> {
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

/** The part of a picture that has something drawn on it, and the picture cut to it. */
interface Cell {
  readonly label: string;
  readonly ground: string;
  /** The cut piece, and where it was in the whole picture. */
  readonly piece: HTMLCanvasElement;
  readonly x: number;
  readonly y: number;
  /** The size of the whole picture. */
  readonly width: number;
  readonly height: number;
  /** How much of the picture's size a cell shows at most, in sheets of this kind. */
  readonly surface: LookRequest['surface'];
}

const sheets = new Map<string, Cell[]>();

/** The box of the pixels of `canvas` that are not transparent (the whole of it when it is all clear). */
function drawnBox(canvas: HTMLCanvasElement): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const { width, height } = canvas;
  const { data } = canvas
    .getContext('2d', { willReadFrequently: true })!
    .getImageData(0, 0, width, height);
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3]! === 0) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  if (right < 0) return { x: 0, y: 0, width, height };
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** Draws `renderer`'s display, on a clear ground, to a canvas of the pack's box. */
async function picture(
  display: Container,
  box: { width: number; height: number },
): Promise<HTMLCanvasElement> {
  const gl = await renderer();
  const texture = RenderTexture.create({ width: box.width, height: box.height });
  try {
    gl.render({ container: display, target: texture, clear: true });
    return gl.extract.canvas({ target: texture }) as HTMLCanvasElement;
  } finally {
    texture.destroy(true);
  }
}

/** `canvas` over `ground`, as a PNG data URL. */
function onGround(canvas: HTMLCanvasElement, ground: string): string {
  const whole = document.createElement('canvas');
  whole.width = canvas.width;
  whole.height = canvas.height;
  const context = whole.getContext('2d')!;
  context.fillStyle = ground;
  context.fillRect(0, 0, whole.width, whole.height);
  context.drawImage(canvas, 0, 0);
  return whole.toDataURL('image/png');
}

function keep(sheet: string, cell: Cell): void {
  const cells = sheets.get(sheet) ?? [];
  cells.push(cell);
  sheets.set(sheet, cells);
}

/** The cells of `cells` cut to what any of them draws, laid out in pages of up to {@link SHEET_MAX_HEIGHT}. */
function layOut(cells: readonly Cell[]): HTMLCanvasElement[] {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const cell of cells) {
    left = Math.min(left, cell.x);
    top = Math.min(top, cell.y);
    right = Math.max(right, cell.x + cell.piece.width);
    bottom = Math.max(bottom, cell.y + cell.piece.height);
  }
  const whole = { width: right - left, height: bottom - top };
  // A HUD element is shown as it is drawn; a card and a thumbnail shrink to a cell's width.
  const scale = cells[0]!.surface === 'hud' ? 1 : Math.min(1, CELL_WIDTH / whole.width);
  const cellWidth = Math.ceil(whole.width * scale);
  const cellHeight = Math.ceil(whole.height * scale) + LABEL_HEIGHT;
  const columns = Math.max(1, Math.floor((SHEET_WIDTH + GAP) / (cellWidth + GAP)));
  const rows = Math.max(1, Math.floor((SHEET_MAX_HEIGHT + GAP) / (cellHeight + GAP)));
  const pages: HTMLCanvasElement[] = [];
  for (let first = 0; first < cells.length; first += columns * rows) {
    const here = cells.slice(first, first + columns * rows);
    const page = document.createElement('canvas');
    const usedColumns = Math.min(columns, here.length);
    page.width = usedColumns * (cellWidth + GAP) - GAP;
    page.height = Math.ceil(here.length / columns) * (cellHeight + GAP) - GAP;
    const context = page.getContext('2d')!;
    context.fillStyle = '#6b6f78';
    context.fillRect(0, 0, page.width, page.height);
    here.forEach((cell, at) => {
      const x = (at % columns) * (cellWidth + GAP);
      const y = Math.floor(at / columns) * (cellHeight + GAP);
      context.fillStyle = cell.ground;
      context.fillRect(x, y + LABEL_HEIGHT, cellWidth, cellHeight - LABEL_HEIGHT);
      context.drawImage(
        cell.piece,
        x + (cell.x - left) * scale,
        y + LABEL_HEIGHT + (cell.y - top) * scale,
        cell.piece.width * scale,
        cell.piece.height * scale,
      );
      context.fillStyle = '#e9ebf0';
      context.font = '13px sans-serif';
      context.textBaseline = 'middle';
      context.fillText(cell.label, x + 4, y + LABEL_HEIGHT / 2, cellWidth - 8);
    });
    pages.push(page);
  }
  return pages;
}

window.__lookChecks = {
  async run(request, options) {
    await loadHudFont();
    const manifest = manifestOf(request.pack);
    const warnings: string[] = [];
    const warn = console.warn;
    console.warn = (...args: unknown[]) => {
      const text = args.map(String).join(' ');
      // The renderer leaves a pack it cannot draw out of the frame and says so once.
      if (text.includes('could not be drawn')) warnings.push(text);
      warn(...args);
    };
    const draw = new PackRenderer({
      pack: { manifest, sha256: null },
      options: request.options,
      theme: request.theme,
      pictures: pictureOf,
      onReady: () => {},
    });
    const results: LookMoment[] = [];
    try {
      await draw.ready;
      draw.layout({ height: REFERENCE_FRAME.height }, 1);
      for (const name of momentsOf(request)) {
        const [fill, pictureTime] = fillOf(request, manifest, name);
        draw.frame(fill, pictureTime);
        if (warnings.length > 0) throw new Error(warnings.join('\n'));
        const report = checkTextBoxes(draw.nodes, manifest.box);
        const texts = report.texts.map(({ id, text, x0, y0, x1, y1, shrink }) => ({
          id,
          text,
          x0,
          y0,
          x1,
          y1,
          shrink,
        }));
        if (!options.pictures) {
          results.push({ name, report: { ...report, texts } });
          continue;
        }
        const canvas = await picture(draw.display, manifest.box);
        const ground = GROUND[request.surface];
        results.push({ name, report: { ...report, texts }, png: onGround(canvas, ground) });
        if (options.sheet !== undefined) {
          const found = drawnBox(canvas);
          const piece = document.createElement('canvas');
          piece.width = found.width;
          piece.height = found.height;
          piece
            .getContext('2d')!
            .drawImage(
              canvas,
              found.x,
              found.y,
              found.width,
              found.height,
              0,
              0,
              found.width,
              found.height,
            );
          keep(options.sheet, {
            label: `${options.label ?? ''} | ${name === 'still' ? '' : name}`.replace(/ \| $/, ''),
            ground,
            piece,
            x: found.x,
            y: found.y,
            width: canvas.width,
            height: canvas.height,
            surface: request.surface,
          });
        }
      }
    } finally {
      console.warn = warn;
      draw.destroy();
    }
    return results;
  },

  async sheet(name) {
    const cells = sheets.get(name) ?? [];
    sheets.delete(name);
    if (cells.length === 0) return [];
    return layOut(cells).map((page) => page.toDataURL('image/png'));
  },
};
