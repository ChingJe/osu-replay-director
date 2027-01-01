/**
 * Canvases that draw nothing and write down what they were asked to: for the tests that look at
 * how a style pack's rounded and slanted shapes are drawn (`shape-raster.ts`), which unit tests
 * have no real canvas for. A canvas has the calls of its path and the state it filled or stroked
 * with; the pixels are the end-to-end test's to check.
 */
import { DOMAdapter, Sprite } from 'pixi.js';
import type { Container } from 'pixi.js';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { shapeTextures } from '../src/render/pack/shape-textures.ts';

export interface Op {
  readonly method: string;
  readonly args: readonly number[];
}

/** A gradient as it was made. */
export interface GradientCall {
  readonly kind: 'linear' | 'radial';
  readonly args: readonly number[];
  readonly stops: [offset: number, colour: string][];
}

/** One fill or stroke: the path at the time and the state it was drawn with. */
export interface Painted {
  readonly action: 'fill' | 'stroke';
  readonly style: string | GradientCall;
  readonly lineWidth: number;
  readonly lineCap: string;
  readonly lineJoin: string;
  readonly miterLimit: number;
  readonly path: readonly Op[];
  /** The path the drawing was cut to, or null. */
  readonly clip: readonly Op[] | null;
  /** Texels per pixel of the shape, and the texel its top left is at. */
  readonly transform: readonly number[];
}

export class RecordedCanvas {
  readonly painted: Painted[] = [];
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
}

/** `value`, with a negative zero (what `-0` of an offset of none is) as zero. */
const plain = (value: number): number => value + 0;

class Recorder {
  fillStyle: string | GradientCall = '';
  strokeStyle: string | GradientCall = '';
  lineWidth = 1;
  lineCap = 'butt';
  lineJoin = 'miter';
  miterLimit = 10;
  private path: Op[] = [];
  private clipped: Op[] | null = null;
  private transform: number[] = [1, 0, 0, 1, 0, 0];
  private readonly saved: { clip: Op[] | null }[] = [];

  private readonly canvas: RecordedCanvas;

  constructor(canvas: RecordedCanvas) {
    this.canvas = canvas;
  }

  reset(): void {
    this.canvas.painted.length = 0;
    Object.assign(this, new Recorder(this.canvas));
  }
  setTransform(...args: number[]): void {
    this.transform = args;
  }
  beginPath(): void {
    this.path = [];
  }
  closePath(): void {
    this.path.push({ method: 'closePath', args: [] });
  }
  moveTo(...args: number[]): void {
    this.path.push({ method: 'moveTo', args: args.map(plain) });
  }
  lineTo(...args: number[]): void {
    this.path.push({ method: 'lineTo', args: args.map(plain) });
  }
  roundRect(x: number, y: number, width: number, height: number, radii: number[]): void {
    this.path.push({ method: 'roundRect', args: [x, y, width, height, ...radii].map(plain) });
  }
  ellipse(...args: number[]): void {
    this.path.push({ method: 'ellipse', args: args.map(plain) });
  }
  save(): void {
    this.saved.push({ clip: this.clipped });
  }
  restore(): void {
    this.clipped = this.saved.pop()!.clip;
  }
  clip(): void {
    this.clipped = [...this.path];
  }
  fill(): void {
    this.#paint('fill', this.fillStyle);
  }
  fillRect(x: number, y: number, width: number, height: number): void {
    const path = this.path;
    this.path = [{ method: 'roundRect', args: [x, y, width, height, 0, 0, 0, 0].map(plain) }];
    this.fill();
    this.path = path;
  }
  stroke(): void {
    this.#paint('stroke', this.strokeStyle);
  }
  createLinearGradient(...args: number[]): unknown {
    return this.#gradient('linear', args);
  }
  createRadialGradient(...args: number[]): unknown {
    return this.#gradient('radial', args);
  }
  #gradient(kind: GradientCall['kind'], args: number[]): GradientCall {
    const call: GradientCall = { kind, args, stops: [] };
    return Object.assign(call, {
      addColorStop: (offset: number, colour: string) => {
        // What a real canvas does with a stop outside 0–1 (or none): it throws.
        if (!(offset >= 0 && offset <= 1)) throw new RangeError(`stop at ${offset}`);
        call.stops.push([offset, colour]);
      },
    });
  }
  #paint(action: 'fill' | 'stroke', style: string | GradientCall): void {
    this.canvas.painted.push({
      action,
      style,
      lineWidth: this.lineWidth,
      lineCap: this.lineCap,
      lineJoin: this.lineJoin,
      miterLimit: this.miterLimit,
      path: [...this.path],
      clip: this.clipped,
      transform: this.transform,
    });
  }
}

export interface RecordingCanvases {
  /** The canvases made since the test began, in order. */
  readonly made: RecordedCanvas[];
}

/**
 * Makes every canvas pixi asks for a recording one, for the tests of the file this is called in;
 * the pictures of the shapes that earlier tests left are let go of before each test, so that every
 * shape drawn is drawn anew.
 */
export function useRecordingCanvases(): RecordingCanvases {
  const made: RecordedCanvas[] = [];
  const adapter = DOMAdapter.get();
  beforeAll(() => {
    DOMAdapter.set({
      ...adapter,
      createCanvas: (width = 10, height = 10) => {
        const canvas = new RecordedCanvas(width, height);
        const recorder = new Recorder(canvas);
        made.push(canvas);
        return Object.assign(canvas, {
          getContext: () => recorder,
        }) as unknown as HTMLCanvasElement;
      },
    });
  });
  afterAll(() => {
    DOMAdapter.set(adapter);
  });
  beforeEach(() => {
    made.length = 0;
    shapeTextures.clear();
  });
  return { made };
}

/** The canvas the smooth picture of a view's shape was drawn on (its sprite is `index` in `parent`). */
export function canvasOf(parent: Container, index = 1): RecordedCanvas {
  const sprite = parent.children[index];
  if (!(sprite instanceof Sprite) && !('texture' in (sprite ?? {}))) {
    throw new Error('There is no picture of a shape here.');
  }
  return (sprite as Sprite).texture.source.resource as unknown as RecordedCanvas;
}

/** The box a path covers: left, top, right, bottom (the points of a polygon, the rim of a curve). */
function pathBox(path: readonly Op[]): [number, number, number, number] {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const { method, args } of path) {
    if (method === 'moveTo' || method === 'lineTo') {
      xs.push(args[0]!);
      ys.push(args[1]!);
    } else if (method === 'roundRect') {
      xs.push(args[0]!, args[0]! + args[2]!);
      ys.push(args[1]!, args[1]! + args[3]!);
    } else if (method === 'ellipse') {
      xs.push(args[0]! - args[2]!, args[0]! + args[2]!);
      ys.push(args[1]! - args[3]!, args[1]! + args[3]!);
    }
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * The box (left, top, width, height, in the shape's own pixels) a canvas's painting covers: a
 * fill's path, a stroke's path with half the line on each side (cut to the clip, when it has one).
 */
export function covered(canvas: RecordedCanvas): number[] {
  let box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const paint of canvas.painted) {
    let [x0, y0, x1, y1] = pathBox(paint.path);
    if (paint.action === 'stroke') {
      const half = paint.lineWidth / 2;
      [x0, y0, x1, y1] = [x0 - half, y0 - half, x1 + half, y1 + half];
    }
    if (paint.clip !== null) {
      const [a, b, c, d] = pathBox(paint.clip);
      [x0, y0, x1, y1] = [Math.max(x0, a), Math.max(y0, b), Math.min(x1, c), Math.min(y1, d)];
    }
    box = [
      Math.min(box[0]!, x0),
      Math.min(box[1]!, y0),
      Math.max(box[2]!, x1),
      Math.max(box[3]!, y1),
    ];
  }
  const round = (value: number): number => Math.round(value * 1e6) / 1e6;
  return [box[0]!, box[1]!, box[2]! - box[0]!, box[3]! - box[1]!].map(round);
}

/** The points of the first path of `canvas`'s `action` (moveTo and lineTo, flattened). */
export function pointsOf(canvas: RecordedCanvas, action: 'fill' | 'stroke'): number[] {
  const paint = canvas.painted.find((entry) => entry.action === action);
  if (paint === undefined) return [];
  return paint.path.flatMap((op) => (op.method === 'closePath' ? [] : [...op.args]));
}

/** Whether the path of the first `action` of `canvas` is closed. */
export function isClosed(canvas: RecordedCanvas, action: 'fill' | 'stroke'): boolean {
  return (
    canvas.painted
      .find((entry) => entry.action === action)
      ?.path.some((op) => op.method === 'closePath') ?? false
  );
}
